import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import {
  AccountRecord,
  isValidPlatform,
  normalizeUsername,
} from '@/lib/rekap-utils';
import { verifyProfileBioCode } from '@/lib/social-fetcher';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      id?: number;
      platform?: string;
      username?: string;
      verification_code?: string;
    };

    let targetId = Number(body.id ?? 0);
    let platform = isValidPlatform(body.platform) ? body.platform : null;
    let username = typeof body.username === 'string' ? body.username.trim() : '';
    let verificationCode =
      typeof body.verification_code === 'string' ? body.verification_code.trim() : '';

    // Try loading authoritative record from DB if id is positive
    let db: Awaited<ReturnType<typeof initDb>> | null = null;
    try {
      db = await initDb();
      if (Number.isInteger(targetId) && targetId > 0) {
        const found = await db.execute({
          sql: `SELECT id, platform, username, verification_code, status, created_at FROM accounts WHERE id = ? LIMIT 1`,
          args: [targetId],
        });
        if (found.rows.length > 0) {
          const row = found.rows[0] as Record<string, unknown>;
          if (isValidPlatform(row.platform)) platform = row.platform;
          username = String(row.username);
          verificationCode = String(row.verification_code);
        }
      }
    } catch {
      // DB unavailable: continue verifying directly using submitted platform/username/code
      db = null;
    }

    if (!platform || !username || !verificationCode) {
      return NextResponse.json(
        {
          connected: false,
          message: 'Data akun atau kode verifikasi tidak lengkap.',
        },
        { status: 400 }
      );
    }

    const cleanUsername = normalizeUsername(platform, username);
    const check = await verifyProfileBioCode(platform, cleanUsername, verificationCode);

    if (!check.verified) {
      return NextResponse.json({
        connected: false,
        message:
          check.reason ||
          `Kode ${verificationCode} belum ditemukan di bio/deskripsi profil. Pastikan sudah disimpan lalu coba lagi.`,
      });
    }

    // Persist connected status to DB when available
    let finalId = targetId > 0 ? targetId : Date.now();
    if (db) {
      try {
        if (targetId > 0) {
          await db.execute({
            sql: `UPDATE accounts SET status = 'connected' WHERE id = ?`,
            args: [targetId],
          });
        } else {
          const existing = await db.execute({
            sql: `SELECT id FROM accounts WHERE platform = ? AND lower(username) = lower(?) LIMIT 1`,
            args: [platform, cleanUsername],
          });
          if (existing.rows.length > 0) {
            finalId = Number((existing.rows[0] as Record<string, unknown>).id);
            await db.execute({
              sql: `UPDATE accounts SET verification_code = ?, status = 'connected' WHERE id = ?`,
              args: [verificationCode, finalId],
            });
          } else {
            const inserted = await db.execute({
              sql: `INSERT INTO accounts (platform, username, verification_code, status) VALUES (?, ?, ?, 'connected')`,
              args: [platform, cleanUsername, verificationCode],
            });
            finalId = Number(inserted.lastInsertRowid ?? finalId);
          }
        }
      } catch {
        // Keep returning connected: true so localStorage fallback succeeds cleanly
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
