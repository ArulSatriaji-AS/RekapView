import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from './auth';
import { initDb } from './db';
import {
  Platform,
  QuotaStatus,
  getDailyLimit,
  isValidPlatform,
} from './rekap-utils';

export const GUEST_QUOTA_COOKIE_NAME = 'rv_guest_id';
export const QUOTA_RESET_TIME_LABEL = '00:00 WITA';
const GUEST_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export interface QuotaIdentity {
  primaryKey: string;
  writeKeys: string[];
  checkKeys: string[];
  newGuestCookieValue: string | null;
}

export interface QuotaEvaluation {
  allowed: boolean;
  status: number;
  error?: string;
  remaining: number;
  limitToFetch: number;
}

export function getWitaDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function hashClientIp(rawIp: string): string {
  return crypto.createHash('sha256').update(rawIp.trim()).digest('hex').slice(0, 32);
}

export function extractClientIp(headers: Pick<Headers, 'get'>): string | null {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first && first.toLowerCase() !== 'unknown') {
      return first;
    }
  }

  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp && realIp.toLowerCase() !== 'unknown') {
    return realIp;
  }

  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp && cfIp.toLowerCase() !== 'unknown') {
    return cfIp;
  }

  return null;
}

export function buildQuotaIdentity(options: {
  userId?: number | null;
  guestCookieId?: string | null;
  clientIp?: string | null;
  generateUuid?: () => string;
}): QuotaIdentity {
  if (typeof options.userId === 'number' && Number.isInteger(options.userId) && options.userId > 0) {
    const key = `user:${options.userId}`;
    return {
      primaryKey: key,
      writeKeys: [key],
      checkKeys: [key],
      newGuestCookieValue: null,
    };
  }

  const rawCookie = (options.guestCookieId ?? '').trim();
  const hasValidCookie = /^[a-zA-Z0-9_-]{8,64}$/.test(rawCookie);
  const guestId = hasValidCookie
    ? rawCookie
    : (options.generateUuid ?? (() => crypto.randomUUID()))();

  const guestKey = `guest:${guestId}`;
  const writeKeys = [guestKey];
  const checkKeys = [guestKey];

  if (options.clientIp && options.clientIp.trim().length > 0) {
    const ipKey = `guest_ip:${hashClientIp(options.clientIp)}`;
    if (!writeKeys.includes(ipKey)) {
      writeKeys.push(ipKey);
      checkKeys.push(ipKey);
    }
  }

  return {
    primaryKey: guestKey,
    writeKeys,
    checkKeys,
    newGuestCookieValue: hasValidCookie ? null : guestId,
  };
}

export function resolveQuotaIdentity(req: NextRequest): QuotaIdentity {
  const session = getSessionFromRequest(req);
  if (session) {
    return buildQuotaIdentity({ userId: session.id });
  }

  const cookieVal = req.cookies.get(GUEST_QUOTA_COOKIE_NAME)?.value ?? null;
  const clientIp = extractClientIp(req.headers);
  return buildQuotaIdentity({
    guestCookieId: cookieVal,
    clientIp,
  });
}

export function attachGuestQuotaCookie(
  res: NextResponse,
  identity: QuotaIdentity
): void {
  if (!identity.newGuestCookieValue) return;
  res.headers.append(
    'Set-Cookie',
    `${GUEST_QUOTA_COOKIE_NAME}=${identity.newGuestCookieValue}; Path=/; Max-Age=${GUEST_COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=None; Secure; Partitioned`
  );
}

export function evaluateQuotaRequest(params: {
  currentPlatform: Platform | null;
  videosUsed: number;
  requestedPlatform: Platform | null;
  requestedCount?: number;
  dailyLimit?: number;
}): QuotaEvaluation {
  const effectivePlatform = params.requestedPlatform ?? params.currentPlatform;
  const limit = params.dailyLimit ?? getDailyLimit(effectivePlatform);
  const safeUsed = Number.isFinite(params.videosUsed)
    ? Math.max(0, Math.min(limit, Math.round(params.videosUsed)))
    : 0;
  const remaining = Math.max(0, limit - safeUsed);

  if (
    params.currentPlatform &&
    params.requestedPlatform &&
    params.currentPlatform !== params.requestedPlatform
  ) {
    const lockedLimit = getDailyLimit(params.currentPlatform);
    const lockedRemaining = Math.max(
      0,
      lockedLimit - Math.max(0, Math.min(lockedLimit, Math.round(params.videosUsed)))
    );
    return {
      allowed: false,
      status: 429,
      error: `Kuota hari ini sudah terkunci untuk platform ${params.currentPlatform}. Anda dapat memilih platform lain besok pukul ${QUOTA_RESET_TIME_LABEL}.`,
      remaining: lockedRemaining,
      limitToFetch: 0,
    };
  }

  if (remaining <= 0) {
    return {
      allowed: false,
      status: 429,
      error: `Batas ${limit} video hari ini tercapai. Kuota akan direset pukul ${QUOTA_RESET_TIME_LABEL}.`,
      remaining: 0,
      limitToFetch: 0,
    };
  }

  const desired =
    typeof params.requestedCount === 'number' && params.requestedCount > 0
      ? Math.round(params.requestedCount)
      : remaining;

  return {
    allowed: true,
    status: 200,
    remaining,
    limitToFetch: Math.min(remaining, desired),
  };
}

export async function readDailyQuotaStatus(
  identity: QuotaIdentity,
  usageDate: string = getWitaDateString()
): Promise<QuotaStatus> {
  const db = await initDb();
  const placeholders = identity.checkKeys.map(() => '?').join(', ');
  const res = await db.execute({
    sql: `SELECT platform, videos_used FROM daily_usage
          WHERE usage_date = ? AND user_key IN (${placeholders})`,
    args: [usageDate, ...identity.checkKeys],
  });

  let activePlatform: Platform | null = null;
  let maxUsed = 0;

  for (const row of res.rows) {
    const rec = row as Record<string, unknown>;
    const rowPlatform = isValidPlatform(rec.platform) ? rec.platform : null;
    const rowCap = getDailyLimit(rowPlatform ?? activePlatform);
    const rowUsed = Math.max(0, Math.min(rowCap, Number(rec.videos_used) || 0));

    if (!activePlatform && rowPlatform) {
      activePlatform = rowPlatform;
    }
    if (rowUsed > maxUsed) {
      maxUsed = rowUsed;
      if (rowPlatform) {
        activePlatform = rowPlatform;
      }
    }
  }

  const limit = getDailyLimit(activePlatform);
  const clampedUsed = Math.max(0, Math.min(limit, maxUsed));

  return {
    date: usageDate,
    platform: activePlatform,
    videosUsed: clampedUsed,
    limit,
    remaining: Math.max(0, limit - clampedUsed),
    resetTimeLabel: QUOTA_RESET_TIME_LABEL,
  };
}

export async function getQuotaStatusForRequest(req: NextRequest): Promise<{
  quota: QuotaStatus;
  identity: QuotaIdentity;
}> {
  const identity = resolveQuotaIdentity(req);
  const quota = await readDailyQuotaStatus(identity);
  return { quota, identity };
}

export async function consumeDailyQuota(
  identity: QuotaIdentity,
  platform: Platform,
  addedCount: number,
  usageDate: string = getWitaDateString()
): Promise<QuotaStatus> {
  const safeAdded = Number.isFinite(addedCount) ? Math.max(0, Math.round(addedCount)) : 0;
  const current = await readDailyQuotaStatus(identity, usageDate);

  if (safeAdded <= 0) {
    return current;
  }

  if (current.platform && current.platform !== platform) {
    return current;
  }

  const platformLimit = getDailyLimit(platform);
  const nextTotal = Math.min(platformLimit, current.videosUsed + safeAdded);
  const nowIso = new Date().toISOString();
  const db = await initDb();

  for (const userKey of identity.writeKeys) {
    await db.execute({
      sql: `INSERT INTO daily_usage (user_key, usage_date, platform, videos_used, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_key, usage_date) DO UPDATE SET
              platform = excluded.platform,
              videos_used = MIN(?, MAX(daily_usage.videos_used, excluded.videos_used)),
              updated_at = excluded.updated_at`,
      args: [userKey, usageDate, platform, nextTotal, nowIso, platformLimit],
    });
  }

  return {
    date: usageDate,
    platform,
    videosUsed: nextTotal,
    limit: platformLimit,
    remaining: Math.max(0, platformLimit - nextTotal),
    resetTimeLabel: QUOTA_RESET_TIME_LABEL,
  };
}
