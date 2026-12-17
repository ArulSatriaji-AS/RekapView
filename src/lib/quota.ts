import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from './auth';
import { initDb } from './db';
import {
  MAX_TT_IG_DAILY_QUOTA,
  Platform,
  QuotaStatus,
  getPerSearchFetchCap,
  isQuotaLimitedPlatform,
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
  const perSearchCap = getPerSearchFetchCap(params.requestedPlatform);
  const desired =
    typeof params.requestedCount === 'number' && params.requestedCount > 0
      ? Math.round(params.requestedCount)
      : perSearchCap;

  // YouTube & Facebook tidak dibatasi kuota 100/hari dan bebas pindah akun kapan saja
  if (params.requestedPlatform && !isQuotaLimitedPlatform(params.requestedPlatform)) {
    const fetchCap = Math.min(perSearchCap, desired);
    return {
      allowed: true,
      status: 200,
      remaining: fetchCap,
      limitToFetch: fetchCap,
    };
  }

  // TikTok & Instagram berbagi kuota harian 100 video/hari untuk menghemat kuota gratis
  const limit = params.dailyLimit ?? MAX_TT_IG_DAILY_QUOTA;
  const safeUsed = Number.isFinite(params.videosUsed)
    ? Math.max(0, Math.min(limit, Math.round(params.videosUsed)))
    : 0;
  const remaining = Math.max(0, limit - safeUsed);

  if (remaining <= 0) {
    return {
      allowed: false,
      status: 429,
      error: `Batas ${limit} video TikTok & Instagram hari ini tercapai. YouTube tetap dapat digunakan tanpa batas, dan kuota TT & IG akan direset pukul ${QUOTA_RESET_TIME_LABEL}.`,
      remaining: 0,
      limitToFetch: 0,
    };
  }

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

  let activeLimitedPlatform: Platform | null = null;
  let maxUsed = 0;

  for (const row of res.rows) {
    const rec = row as Record<string, unknown>;
    const rowPlatform = isValidPlatform(rec.platform) ? rec.platform : null;
    if (!isQuotaLimitedPlatform(rowPlatform)) {
      continue;
    }

    const rowUsed = Math.max(
      0,
      Math.min(MAX_TT_IG_DAILY_QUOTA, Number(rec.videos_used) || 0)
    );

    if (!activeLimitedPlatform && rowPlatform) {
      activeLimitedPlatform = rowPlatform;
    }
    if (rowUsed > maxUsed) {
      maxUsed = rowUsed;
      if (rowPlatform) {
        activeLimitedPlatform = rowPlatform;
      }
    }
  }

  const clampedUsed = Math.max(0, Math.min(MAX_TT_IG_DAILY_QUOTA, maxUsed));

  return {
    date: usageDate,
    platform: activeLimitedPlatform,
    videosUsed: clampedUsed,
    limit: MAX_TT_IG_DAILY_QUOTA,
    remaining: Math.max(0, MAX_TT_IG_DAILY_QUOTA - clampedUsed),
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
  const current = await readDailyQuotaStatus(identity, usageDate);
  const safeAdded = Number.isFinite(addedCount) ? Math.max(0, Math.round(addedCount)) : 0;

  if (safeAdded <= 0 || !isQuotaLimitedPlatform(platform)) {
    return current;
  }

  const nextTotal = Math.min(MAX_TT_IG_DAILY_QUOTA, current.videosUsed + safeAdded);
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
      args: [userKey, usageDate, platform, nextTotal, nowIso, MAX_TT_IG_DAILY_QUOTA],
    });
  }

  return {
    date: usageDate,
    platform,
    videosUsed: nextTotal,
    limit: MAX_TT_IG_DAILY_QUOTA,
    remaining: Math.max(0, MAX_TT_IG_DAILY_QUOTA - nextTotal),
    resetTimeLabel: QUOTA_RESET_TIME_LABEL,
  };
}
