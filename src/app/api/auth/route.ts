import { NextRequest, NextResponse } from 'next/server';
import type { Client } from '@libsql/client';
import { initDb } from '@/lib/db';
import {
  SessionUser,
  attachSessionCookie,
  clearSessionCookie,
  getSessionFromRequest,
  hashPassword,
  isTrustedMutationRequest,
  validateUsernameAndPassword,
  verifyPassword,
} from '@/lib/auth';
import {
  AccountRecord,
  ExportVideoPayload,
  isSafeHttpUrl,
  isValidPlatform,
  normalizeUsername,
} from '@/lib/rekap-utils';

export const dynamic = 'force-dynamic';

async function syncGuestAccountsToUser(
  db: Client,
  userId: number,
  guestAccounts: unknown
): Promise<number> {
  if (!Array.isArray(guestAccounts) || guestAccounts.length === 0) return 0;

  let synced = 0;
  for (const item of guestAccounts) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<AccountRecord>;
    if (!isValidPlatform(raw.platform) || typeof raw.username !== 'string') continue;
    if (raw.status !== 'connected') continue;

    const cleanUser = normalizeUsername(raw.platform, raw.username);
    if (!cleanUser) continue;

    const code =
      typeof raw.verification_code === 'string' && /^RV-\d{4}$/.test(raw.verification_code)
        ? raw.verification_code
        : 'RV-0000';

    const existing = await db.execute({
      sql: `SELECT id, status FROM accounts
            WHERE user_id = ? AND platform = ? AND lower(username) = lower(?) LIMIT 1`,
      args: [userId, raw.platform, cleanUser],
    });

    if (existing.rows.length > 0) {
      const existingRow = existing.rows[0] as Record<string, unknown>;
      if (existingRow.status !== 'connected') {
        await db.execute({
          sql: `UPDATE accounts SET status = 'connected', verification_code = ? WHERE id = ? AND user_id = ?`,
          args: [code, Number(existingRow.id), userId],
        });
        synced += 1;
      }
    } else {
      await db.execute({
        sql: `INSERT INTO accounts (user_id, platform, username, verification_code, status)
              VALUES (?, ?, ?, ?, 'connected')`,
        args: [userId, raw.platform, cleanUser, code],
      });
      synced += 1;
    }
  }

  return synced;
}

async function loadUserConnectedAccounts(
  db: Client,
  userId: number
): Promise<AccountRecord[]> {
  const res = await db.execute({
    sql: `SELECT id, platform, username, verification_code, status, created_at
          FROM accounts
          WHERE user_id = ? AND status = 'connected'
          ORDER BY id DESC`,
    args: [userId],
  });

  return res.rows.map((row) => {
    const rec = row as Record<string, unknown>;
    return {
      id: Number(rec.id),
      platform: String(rec.platform) as AccountRecord['platform'],
      username: String(rec.username),
      verification_code: String(rec.verification_code),
      status: 'connected' as const,
      created_at: String(rec.created_at ?? ''),
    };
  });
}

async function syncGuestReportedToUser(
  db: Client,
  userId: number,
  guestReported: unknown
): Promise<void> {
  if (!Array.isArray(guestReported) || guestReported.length === 0) return;

  for (const item of guestReported) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Partial<ExportVideoPayload>;
    if (
      typeof v.video_id !== 'string' ||
      !v.video_id.trim() ||
      !isValidPlatform(v.platform) ||
      !isSafeHttpUrl(v.url ?? '')
    ) {
      continue;
    }

    const existing = await db.execute({
      sql: `SELECT id FROM reported_videos WHERE user_id = ? AND video_id = ? LIMIT 1`,
      args: [userId, v.video_id.trim()],
    });
    if (existing.rows.length > 0) continue;

    try {
      await db.execute({
        sql: `INSERT INTO reported_videos (user_id, video_id, platform, url, talent, views, caption, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          userId,
          v.video_id.trim(),
          v.platform,
          (v.url ?? '').trim(),
          typeof v.talent === 'string' ? v.talent.trim() : '',
          Number.isFinite(Number(v.views)) ? Math.max(0, Math.round(Number(v.views))) : 0,
          typeof v.caption === 'string' ? v.caption.trim() : '',
          v.status === 'Selesai' ? 'Selesai' : 'Tayang',
        ],
      });
    } catch {
      // Ignore legacy UNIQUE(video_id) conflict cleanly
    }
  }
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ authenticated: false, user: null });
  }

  return NextResponse.json({
    authenticated: true,
    user: session,
  });
}

export async function POST(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json(
      { error: 'Permintaan tidak valid.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      action?: 'register' | 'login' | 'logout' | 'sync';
      username?: string;
      password?: string;
      guestAccounts?: unknown;
      guestReported?: unknown;
    };

    if (body.action === 'logout') {
      const res = NextResponse.json({ authenticated: false, user: null });
      clearSessionCookie(res);
      return res;
    }

    if (body.action === 'sync') {
      const session = getSessionFromRequest(req);
      if (!session) {
        return NextResponse.json(
          { error: 'Sesi login tidak ditemukan.' },
          { status: 401 }
        );
      }
      const db = await initDb();
      const syncedCount = await syncGuestAccountsToUser(db, session.id, body.guestAccounts);
      await syncGuestReportedToUser(db, session.id, body.guestReported);
      const accounts = await loadUserConnectedAccounts(db, session.id);
      return NextResponse.json({ success: true, syncedCount, accounts });
    }

    const validation = validateUsernameAndPassword(body.username, body.password);
    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.error },
        { status: 400 }
      );
    }

    const db = await initDb();

    if (body.action === 'register') {
      const existing = await db.execute({
        sql: `SELECT id FROM users WHERE lower(username) = lower(?) LIMIT 1`,
        args: [validation.username],
      });

      if (existing.rows.length > 0) {
        return NextResponse.json(
          { error: 'Nama / Username sudah terdaftar. Silakan masuk atau gunakan nama lain.' },
          { status: 409 }
        );
      }

      const passwordHash = hashPassword(validation.password);
      const inserted = await db.execute({
        sql: `INSERT INTO users (username, password_hash) VALUES (?, ?)`,
        args: [validation.username, passwordHash],
      });

      const userId = Number(inserted.lastInsertRowid ?? 0);
      if (!Number.isInteger(userId) || userId <= 0) {
        return NextResponse.json(
          { error: 'Gagal membuat akun baru.' },
          { status: 500 }
        );
      }

      const syncedCount = await syncGuestAccountsToUser(db, userId, body.guestAccounts);
      await syncGuestReportedToUser(db, userId, body.guestReported);
      const accounts = await loadUserConnectedAccounts(db, userId);

      const user: SessionUser = { id: userId, username: validation.username };
      const res = NextResponse.json({
        authenticated: true,
        user,
        syncedCount,
        accounts,
      });
      attachSessionCookie(res, user);
      return res;
    }

    if (body.action === 'login') {
      const found = await db.execute({
        sql: `SELECT id, username, password_hash FROM users WHERE lower(username) = lower(?) LIMIT 1`,
        args: [validation.username],
      });

      if (found.rows.length === 0) {
        return NextResponse.json(
          { error: 'Nama / Username atau password salah.' },
          { status: 401 }
        );
      }

      const row = found.rows[0] as Record<string, unknown>;
      const storedHash = String(row.password_hash ?? '');
      if (!verifyPassword(validation.password, storedHash)) {
        return NextResponse.json(
          { error: 'Nama / Username atau password salah.' },
          { status: 401 }
        );
      }

      const user: SessionUser = {
        id: Number(row.id),
        username: String(row.username),
      };

      const syncedCount = await syncGuestAccountsToUser(db, user.id, body.guestAccounts);
      await syncGuestReportedToUser(db, user.id, body.guestReported);
      const accounts = await loadUserConnectedAccounts(db, user.id);

      const res = NextResponse.json({
        authenticated: true,
        user,
        syncedCount,
        accounts,
      });
      attachSessionCookie(res, user);
      return res;
    }

    return NextResponse.json(
      { error: 'Aksi autentikasi tidak dikenal.' },
      { status: 400 }
    );
  } catch {
    return NextResponse.json(
      { error: 'Terjadi gangguan pada server autentikasi.' },
      { status: 500 }
    );
  }
}
