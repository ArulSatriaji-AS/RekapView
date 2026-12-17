import crypto from 'node:crypto';
import fs from 'node:fs';
import { cookies } from 'next/headers';
import type { NextRequest, NextResponse } from 'next/server';

export const SESSION_COOKIE_NAME = 'rekapview_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionUser {
  id: number;
  username: string;
}

interface SessionPayload {
  uid: number;
  username: string;
  exp: number;
}

declare global {
  var __rekapViewAuthSecret: string | undefined;
}

function getSigningSecret(): string {
  const envSecret =
    process.env.AUTH_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }

  if (globalThis.__rekapViewAuthSecret) {
    return globalThis.__rekapViewAuthSecret;
  }

  const seed =
    process.env.TURSO_AUTH_TOKEN?.trim() ||
    process.env.TURSO_DATABASE_URL?.trim() ||
    process.env.YOUTUBE_API_KEY?.trim();

  if (seed) {
    globalThis.__rekapViewAuthSecret = crypto
      .createHmac('sha256', 'rekapview-session-signing-v1')
      .update(seed)
      .digest('hex');
    return globalThis.__rekapViewAuthSecret;
  }

  const localSecretPath = '/tmp/.rekapview-dev-session-secret';
  try {
    const existing = fs.readFileSync(localSecretPath, 'utf8').trim();
    if (existing.length >= 32) {
      globalThis.__rekapViewAuthSecret = existing;
      return existing;
    }
  } catch {
    // create below
  }

  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(localSecretPath, generated, { mode: 0o600 });
  } catch {
    // ignore read-only fs
  }
  globalThis.__rekapViewAuthSecret = generated;
  return generated;
}

export function validateUsernameAndPassword(
  rawUsername: unknown,
  rawPassword: unknown
): { ok: true; username: string; password: string } | { ok: false; error: string } {
  const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  if (username.length < 3 || username.length > 40) {
    return {
      ok: false,
      error: 'Nama / Username harus terdiri dari 3 hingga 40 karakter.',
    };
  }

  if (!/^[a-zA-Z0-9._\-\s]+$/.test(username)) {
    return {
      ok: false,
      error: 'Nama / Username hanya boleh berisi huruf, angka, spasi, titik, garis bawah, atau tanda hubung.',
    };
  }

  if (password.length < 6 || password.length > 128) {
    return {
      ok: false,
      error: 'Password minimal harus terdiri dari 6 karakter.',
    };
  }

  return { ok: true, username, password };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const keyBuffer = Buffer.from(keyHex, 'hex');
    const derivedBuffer = crypto.scryptSync(password, salt, 64);
    if (keyBuffer.length !== derivedBuffer.length) return false;
    return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
  } catch {
    return false;
  }
}

export function createSessionToken(user: SessionUser): string {
  const payload: SessionPayload = {
    uid: user.id,
    username: user.username,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const signature = token.slice(dotIdx + 1);
  if (!encodedPayload || !signature) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encodedPayload)
      .digest('base64url');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<SessionPayload>;

    if (
      typeof decoded.uid !== 'number' ||
      !Number.isInteger(decoded.uid) ||
      decoded.uid <= 0 ||
      typeof decoded.username !== 'string' ||
      !decoded.username ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return { id: decoded.uid, username: decoded.username };
  } catch {
    return null;
  }
}

export function getSessionFromRequest(req: NextRequest): SessionUser | null {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export async function getSessionFromCookies(): Promise<SessionUser | null> {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE_NAME)?.value;
    return verifySessionToken(token);
  } catch {
    return null;
  }
}

export function attachSessionCookie(res: NextResponse, user: SessionUser): void {
  const token = createSessionToken(user);
  res.headers.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; SameSite=None; Secure; Partitioned`
  );
}

export function clearSessionCookie(res: NextResponse): void {
  res.headers.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=None; Secure; Partitioned`
  );
}

export function isTrustedMutationRequest(req: NextRequest): boolean {
  const requestedWith = req.headers.get('x-requested-with');
  if (requestedWith === 'RekapView') {
    return true;
  }

  const origin = req.headers.get('origin');
  if (!origin) return true; // non-browser or same-origin curl without Origin

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
    const host = req.headers.get('host')?.trim().toLowerCase();
    return originHost === forwardedHost || originHost === host;
  } catch {
    return false;
  }
}
