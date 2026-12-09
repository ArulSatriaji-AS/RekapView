import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function DELETE(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json(
      { success: false, error: 'Permintaan tidak valid.' },
      { status: 403 }
    );
  }

  try {
    const session = getSessionFromRequest(req);
    const db = await initDb();

    if (session) {
      await db.execute({
        sql: `DELETE FROM reported_videos WHERE user_id = ? OR user_id IS NULL`,
        args: [session.id],
      });
    } else {
      await db.execute(`DELETE FROM reported_videos WHERE user_id IS NULL`);
    }

    return NextResponse.json({
      success: true,
      message: 'Data testing berhasil direset. Semua video kini dapat dicentang kembali.',
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Gagal mereset data testing di database.' },
      { status: 500 }
    );
  }
}
