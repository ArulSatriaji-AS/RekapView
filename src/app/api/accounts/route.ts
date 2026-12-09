import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import {
  AccountRecord,
  generateVerificationCode,
  isValidPlatform,
  normalizeUsername,
} from '@/lib/rekap-utils';
import { verifyProfileBioCode } from '@/lib/social-fetcher';

export const dynamic = 'force-dynamic';

function mapAccountRow(row: Record<string, unknown>): AccountRecord {
  return {
    id: Number(row.id),
    platform: String(row.platform) as AccountRecord['platform'],
    username: String(row.username),
    verification_code: String(row.verification_code),
    status: row.status === 'connected' ? 'connected' : 'pending',
    created_at: String(row.created_at ?? ''),
  };
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ accounts: [], guest: true });
  }

  try {
    const db = await initDb();
    const result = await db.execute({
      sql: `SELECT id, platform, username, verification_code, status, created_at
            FROM accounts
            WHERE user_id = ?
            ORDER BY id DESC`,
      args: [session.id],
    });

    const accounts = result.rows.map((r) => mapAccountRow(r as Record<string, unknown>));
    return NextResponse.json({ accounts, guest: false });
  } catch {
    return NextResponse.json(
      { accounts: [], error: 'Gagal memuat daftar akun dari database.' },
      { status: 200 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      action?: 'create' | 'verify';
      id?: number;
      platform?: string;
      username?: string;
      verification_code?: string;
    };

    const session = getSessionFromRequest(req);

    // Guest mode handles pending accounts in browser localStorage cleanly
    if (!session) {
      if (!isValidPlatform(body.platform)) {
        return NextResponse.json(
          { error: 'Pilih platform yang valid (YouTube, TikTok, Instagram, atau Facebook).' },
          { status: 400 }
        );
      }
      const normalizedUsername = normalizeUsername(body.platform, body.username ?? '');
      if (!normalizedUsername || normalizedUsername.length < 2) {
        return NextResponse.json(
          { error: 'Masukkan username akun yang valid.' },
          { status: 400 }
        );
      }
      const requestedCode =
        typeof body.verification_code === 'string' && /^RV-\d{4}$/.test(body.verification_code.trim())
          ? body.verification_code.trim()
          : generateVerificationCode();

      return NextResponse.json({
        guest: true,
        account: {
          id: Date.now(),
          platform: body.platform,
          username: normalizedUsername,
          verification_code: requestedCode,
          status: 'pending' as const,
          created_at: new Date().toISOString(),
        },
      });
    }

    const db = await initDb();

    if (body.action === 'verify') {
      const accountId = Number(body.id);
      if (!Number.isInteger(accountId) || accountId <= 0) {
        return NextResponse.json(
          { connected: false, error: 'ID akun tidak valid.' },
          { status: 400 }
        );
      }

      const found = await db.execute({
        sql: `SELECT id, platform, username, verification_code, status, created_at
              FROM accounts WHERE id = ? AND user_id = ?`,
        args: [accountId, session.id],
      });

      if (found.rows.length === 0) {
        return NextResponse.json(
          { connected: false, error: 'Data akun tidak ditemukan.' },
          { status: 404 }
        );
      }

      const account = mapAccountRow(found.rows[0] as Record<string, unknown>);
      const check = await verifyProfileBioCode(
        account.platform,
        account.username,
        account.verification_code
      );

      if (!check.verified) {
        return NextResponse.json({
          connected: false,
          account,
          message:
            check.reason ||
            `Kode ${account.verification_code} belum ditemukan di bio/deskripsi profil. Pastikan sudah disimpan lalu coba lagi.`,
        });
      }

      await db.execute({
        sql: `UPDATE accounts SET status = 'connected' WHERE id = ? AND user_id = ?`,
        args: [account.id, session.id],
      });

      const updated: AccountRecord = { ...account, status: 'connected' };
      return NextResponse.json({
        connected: true,
        account: updated,
        message: `Akun ${account.platform} (${account.username}) berhasil terhubung.`,
      });
    }

    // Default action: create pending verification code scoped to user_id
    if (!isValidPlatform(body.platform)) {
      return NextResponse.json(
        { error: 'Pilih platform yang valid (YouTube, TikTok, Instagram, atau Facebook).' },
        { status: 400 }
      );
    }

    const normalizedUsername = normalizeUsername(body.platform, body.username ?? '');
    if (!normalizedUsername || normalizedUsername.length < 2) {
      return NextResponse.json(
        { error: 'Masukkan username akun yang valid.' },
        { status: 400 }
      );
    }

    const existing = await db.execute({
      sql: `SELECT id, platform, username, verification_code, status, created_at
            FROM accounts WHERE user_id = ? AND platform = ? AND lower(username) = lower(?) LIMIT 1`,
      args: [session.id, body.platform, normalizedUsername],
    });

    const requestedCode =
      typeof body.verification_code === 'string' && /^RV-\d{4}$/.test(body.verification_code.trim())
        ? body.verification_code.trim()
        : '';
    const code = requestedCode || generateVerificationCode();

    if (existing.rows.length > 0) {
      const existingAcc = mapAccountRow(existing.rows[0] as Record<string, unknown>);
      if (existingAcc.status === 'connected') {
        return NextResponse.json({
          account: existingAcc,
          message: `Akun ${body.platform} (${normalizedUsername}) sudah terhubung.`,
        });
      }

      await db.execute({
        sql: `UPDATE accounts SET verification_code = ?, status = 'pending' WHERE id = ? AND user_id = ?`,
        args: [code, existingAcc.id, session.id],
      });

      return NextResponse.json({
        account: { ...existingAcc, verification_code: code, status: 'pending' },
      });
    }

    const insertResult = await db.execute({
      sql: `INSERT INTO accounts (user_id, platform, username, verification_code, status)
            VALUES (?, ?, ?, ?, 'pending')`,
      args: [session.id, body.platform, normalizedUsername, code],
    });

    const createdId = Number(insertResult.lastInsertRowid ?? 0);
    const createdRow = await db.execute({
      sql: `SELECT id, platform, username, verification_code, status, created_at
            FROM accounts WHERE id = ? AND user_id = ?`,
      args: [createdId, session.id],
    });

    const account =
      createdRow.rows.length > 0
        ? mapAccountRow(createdRow.rows[0] as Record<string, unknown>)
        : {
            id: createdId,
            platform: body.platform,
            username: normalizedUsername,
            verification_code: code,
            status: 'pending' as const,
            created_at: new Date().toISOString(),
          };

    return NextResponse.json({ account });
  } catch {
    return NextResponse.json(
      { error: 'Terjadi kesalahan saat memproses akun.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json({ error: 'Permintaan tidak valid.' }, { status: 403 });
  }

  try {
    const session = getSessionFromRequest(req);
    if (!session) {
      return NextResponse.json({ success: true, guest: true });
    }

    const idParam = req.nextUrl.searchParams.get('id');
    let id = idParam ? Number(idParam) : 0;

    if (!id) {
      try {
        const body = (await req.json()) as { id?: number };
        id = Number(body.id ?? 0);
      } catch {
        // ignore empty body
      }
    }

    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: 'ID akun tidak valid.' }, { status: 400 });
    }

    const db = await initDb();
    await db.execute({
      sql: `DELETE FROM accounts WHERE id = ? AND user_id = ?`,
      args: [id, session.id],
    });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Gagal menghapus akun.' }, { status: 500 });
  }
}
