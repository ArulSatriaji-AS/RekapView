import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import {
  ExportVideoPayload,
  isSafeHttpUrl,
  isValidPlatform,
} from '@/lib/rekap-utils';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json(
      { success: false, error: 'Permintaan tidak valid.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      videos?: ExportVideoPayload[];
    };

    const rawVideos = Array.isArray(body.videos) ? body.videos : [];
    if (rawVideos.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Pilih minimal satu video untuk ditandai.' },
        { status: 400 }
      );
    }

    const sanitizedVideos: ExportVideoPayload[] = [];
    for (const item of rawVideos) {
      if (
        !item ||
        typeof item.video_id !== 'string' ||
        !item.video_id.trim() ||
        !isValidPlatform(item.platform) ||
        !isSafeHttpUrl(item.url)
      ) {
        return NextResponse.json(
          { success: false, error: 'Terdapat data video yang tidak valid pada daftar pilihan.' },
          { status: 400 }
        );
      }

      sanitizedVideos.push({
        video_id: item.video_id.trim(),
        platform: item.platform,
        date:
          typeof item.date === 'string' && item.date.trim()
            ? item.date.trim()
            : new Date().toISOString().slice(0, 10),
        url: item.url.trim(),
        talent: typeof item.talent === 'string' ? item.talent.trim() : '',
        views: Number.isFinite(Number(item.views))
          ? Math.max(0, Math.round(Number(item.views)))
          : 0,
        caption: typeof item.caption === 'string' ? item.caption.trim() : '',
        status: item.status === 'Selesai' ? 'Selesai' : 'Tayang',
      });
    }

    const session = getSessionFromRequest(req);
    if (session) {
      const db = await initDb();
      for (const v of sanitizedVideos) {
        const existing = await db.execute({
          sql: `SELECT id FROM reported_videos WHERE user_id = ? AND video_id = ? LIMIT 1`,
          args: [session.id, v.video_id],
        });
        if (existing.rows.length > 0) continue;

        try {
          await db.execute({
            sql: `INSERT INTO reported_videos (user_id, video_id, platform, url, talent, views, caption, status)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              session.id,
              v.video_id,
              v.platform,
              v.url,
              v.talent,
              v.views,
              v.caption,
              v.status,
            ],
          });
        } catch {
          // Handle legacy UNIQUE(video_id) gracefully without aborting batch
        }
      }
    }

    const lockedVideoIds = sanitizedVideos.map((v) => v.video_id);
    return NextResponse.json({
      success: true,
      lockedVideoIds,
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Gagal menandai video sebagai Sudah Diinput.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json(
      { success: false, error: 'Permintaan tidak valid.' },
      { status: 403 }
    );
  }

  try {
    let videoId = req.nextUrl.searchParams.get('videoId')?.trim() ?? '';
    if (!videoId) {
      const body = (await req.json().catch(() => ({}))) as { videoId?: string };
      videoId = typeof body.videoId === 'string' ? body.videoId.trim() : '';
    }

    if (!videoId) {
      return NextResponse.json(
        { success: false, error: 'ID video wajib diisi untuk membuka kunci.' },
        { status: 400 }
      );
    }

    const session = getSessionFromRequest(req);
    const db = await initDb();

    if (session) {
      await db.execute({
        sql: `DELETE FROM reported_videos WHERE user_id = ? AND video_id = ?`,
        args: [session.id, videoId],
      });
    } else {
      await db.execute({
        sql: `DELETE FROM reported_videos WHERE user_id IS NULL AND video_id = ?`,
        args: [videoId],
      });
    }

    return NextResponse.json({
      success: true,
      videoId,
      message: 'Kunci video berhasil dibuka.',
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Gagal membuka kunci video di database.' },
      { status: 500 }
    );
  }
}
