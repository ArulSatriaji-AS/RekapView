import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import {
  AccountRecord,
  isValidPlatform,
  normalizeUsername,
} from '@/lib/rekap-utils';
import { verifyProfileBioCode, verifyTikTokViaOembed } from '@/lib/social-fetcher';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json({ connected: false, message: 'Permintaan tidak valid.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      id?: number;
      platform?: string;
      username?: string;
      verification_code?: string;
      videoUrl?: string;
    };

    const session = getSessionFromRequest(req);
    let targetId = Number(body.id ?? 0);
    let platform = isValidPlatform(body.platform) ? body.platform : null;
    let username = typeof body.username === 'string' ? body.username.trim() : '';
    let verificationCode =
      typeof body.verification_code === 'string' ? body.verification_code.trim() : '';
    const videoUrl = typeof body.videoUrl === 'string' ? body.videoUrl.trim() : '';

    let db: Awaited<ReturnType<typeof initDb>> | null = null;
    if (session) {
      try {
        db = await initDb();
        if (Number.isInteger(targetId) && targetId > 0) {
          const found = await db.execute({
            sql: `SELECT id, platform, username, verification_code, status, created_at
                  FROM accounts WHERE id = ? AND user_id = ? LIMIT 1`,
            args: [targetId, session.id],
          });
          if (found.rows.length > 0) {
            const row = found.rows[0] as Record<string, unknown>;
            if (isValidPlatform(row.platform)) platform = row.platform;
            username = String(row.username);
            verificationCode = String(row.verification_code);
          } else {
            targetId = 0;
          }
        }
      } catch {
        db = null;
      }
    }

    if (!platform || !username || (!verificationCode && !videoUrl)) {
      return NextResponse.json(
        {
          connected: false,
          message: 'Data akun atau kode verifikasi tidak lengkap.',
        },
        { status: 400 }
      );
    }

    const cleanUsername = normalizeUsername(platform, username);

    if (videoUrl) {
      if (platform !== 'TikTok') {
        return NextResponse.json(
          {
            connected: false,
            message: 'Verifikasi via link video hanya tersedia untuk akun TikTok.',
          },
          { status: 400 }
        );
      }

      const oembedCheck = await verifyTikTokViaOembed(cleanUsername, videoUrl);
      if (!oembedCheck.verified) {
        return NextResponse.json({
          connected: false,
          blocked: true,
          message:
            oembedCheck.reason ||
            'Link video TikTok belum cocok dengan akun yang didaftarkan.',
        });
      }
    } else {
      const check = await verifyProfileBioCode(platform, cleanUsername, verificationCode);

      if (!check.verified) {
        return NextResponse.json({
          connected: false,
          blocked: Boolean(check.blocked),
          message:
            check.reason ||
            `Kode ${verificationCode} belum ditemukan di bio/deskripsi profil. Pastikan sudah disimpan lalu coba lagi.`,
        });
      }
    }

    let finalId = targetId > 0 ? targetId : Date.now();
    if (session && db) {
      try {
        if (targetId > 0) {
          await db.execute({
            sql: `UPDATE accounts SET status = 'connected' WHERE id = ? AND user_id = ?`,
            args: [targetId, session.id],
          });
        } else {
          const existing = await db.execute({
            sql: `SELECT id FROM accounts WHERE user_id = ? AND platform = ? AND lower(username) = lower(?) LIMIT 1`,
            args: [session.id, platform, cleanUsername],
          });
          if (existing.rows.length > 0) {
            finalId = Number((existing.rows[0] as Record<string, unknown>).id);
            await db.execute({
              sql: `UPDATE accounts SET verification_code = ?, status = 'connected' WHERE id = ? AND user_id = ?`,
              args: [verificationCode, finalId, session.id],
            });
          } else {
            const inserted = await db.execute({
              sql: `INSERT INTO accounts (user_id, platform, username, verification_code, status)
                    VALUES (?, ?, ?, ?, 'connected')`,
              args: [session.id, platform, cleanUsername, verificationCode],
            });
            finalId = Number(inserted.lastInsertRowid ?? finalId);
          }
        }
      } catch {
        // Keep returning connected: true gracefully
      }
    }

    const connectedAccount: AccountRecord = {
      id: finalId,
      platform,
      username: cleanUsername,
      verification_code: verificationCode,
      status: 'connected',
      created_at: new Date().toISOString(),
    };

    return NextResponse.json({
      connected: true,
      account: connectedAccount,
      message: `Akun ${platform} (${cleanUsername}) berhasil terhubung.`,
    });
  } catch {
    return NextResponse.json(
      {
        connected: false,
        message: 'Terjadi gangguan saat memeriksa bio profil. Silakan coba lagi.',
      },
      { status: 200 }
    );
  }
}
