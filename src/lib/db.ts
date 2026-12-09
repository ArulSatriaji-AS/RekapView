import { createClient, type Client } from '@libsql/client';
import type { EnvStatus } from './rekap-utils';

let cachedClient: Client | null = null;
let cachedUrl: string | undefined;
let initPromise: Promise<void> | null = null;

export function getEnvStatus(): EnvStatus {
  return {
    tursoConfigured: Boolean(process.env.TURSO_DATABASE_URL?.trim()),
    youtubeConfigured: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
  };
}

export function getDbClient(): Client {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();
  const targetUrl = tursoUrl || 'file:/tmp/rekapview-local.db';

  if (cachedClient && cachedUrl === targetUrl) {
    return cachedClient;
  }

  cachedUrl = targetUrl;
  cachedClient = createClient({
    url: targetUrl,
    authToken: tursoUrl ? tursoToken : undefined,
  });
  initPromise = null;
  return cachedClient;
}

export async function initDb(): Promise<Client> {
  const client = getDbClient();

  if (!initPromise) {
    initPromise = (async () => {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          platform TEXT NOT NULL,
          username TEXT NOT NULL,
          verification_code TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      await client.execute(`
        CREATE TABLE IF NOT EXISTS reported_videos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          video_id TEXT UNIQUE NOT NULL,
          platform TEXT NOT NULL,
          url TEXT NOT NULL,
          talent TEXT,
          views INTEGER NOT NULL DEFAULT 0,
          caption TEXT,
          status TEXT,
          exported_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
    })().catch((error) => {
      initPromise = null;
      throw error;
    });
  }

  await initPromise;
  return client;
}
