import { NextResponse } from 'next/server';
import { getEnvStatus, initDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const env = getEnvStatus();
  try {
    await initDb();
    return NextResponse.json({
      ...env,
      dbReady: true,
    });
  } catch {
    return NextResponse.json({
      ...env,
      dbReady: false,
    });
  }
}
