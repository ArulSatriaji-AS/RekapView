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

async function ensureColumnExists(
  client: Client,
  tableName: 'accounts' | 'reported_videos',
  columnName: string,
  columnDef: string
): Promise<void> {
  const info = await client.execute(`PRAGMA table_info(${tableName})`);
  const hasCol = info.rows.some(
    (row) => String((row as Record<string, unknown>).name) === columnName
  );
  if (!hasCol) {
    await client.execute(
      `ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`
    );
  }
}

export async function initDb(): Promise<Client> {
  const client = getDbClient();

  if (!initPromise) {
    initPromise = (async () => {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      await client.execute(`
        CREATE TABLE IF NOT EXISTS accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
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
          user_id INTEGER,
          video_id TEXT NOT NULL,
          platform TEXT NOT NULL,
          url TEXT NOT NULL,
          talent TEXT,
          views INTEGER NOT NULL DEFAULT 0,
          caption TEXT,
          status TEXT,
          exported_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      await client.execute(`
        CREATE TABLE IF NOT EXISTS daily_usage (
          user_key TEXT NOT NULL,
          usage_date TEXT NOT NULL,
          platform TEXT NOT NULL,
          videos_used INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_key, usage_date)
        )
      `);

      // Safe migration for pre-existing tables created before user_id support
      await ensureColumnExists(client, 'accounts', 'user_id', 'INTEGER');
      await ensureColumnExists(client, 'reported_videos', 'user_id', 'INTEGER');

      await client.execute(`
        CREATE INDEX IF NOT EXISTS idx_accounts_user_id ON accounts(user_id)
      `);
      await client.execute(`
        CREATE INDEX IF NOT EXISTS idx_reported_videos_user_video ON reported_videos(user_id, video_id)
      `);
    })().catch((error) => {
      initPromise = null;
      throw error;
    });
  }

  await initPromise;
  return client;
}
