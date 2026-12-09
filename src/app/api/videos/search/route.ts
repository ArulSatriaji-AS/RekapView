import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import { Platform, VideoItem, VideoStatus, isValidPlatform } from '@/lib/rekap-utils';
import { fetchSingleVideoByUrl, searchAccountVideos } from '@/lib/social-fetcher';

export const dynamic = 'force-dynamic';

async function applyDuplicateLocks(videos: VideoItem[]): Promise<VideoItem[]> {
  if (videos.length === 0) return [];
  try {
    const db = await initDb();

    const ids = Array.from(new Set(videos.map((v) => v.video_id)));
    const placeholders = ids.map(() => '?').join(', ');

    const reported = await db.execute({
      sql: `SELECT video_id, talent, status FROM reported_videos WHERE video_id IN (${placeholders})`,
      args: ids,
    });

    const lockedMap = new Map<string, { talent: string; status: VideoStatus }>();
    for (const row of reported.rows) {
      const r = row as Record<string, unknown>;
      const videoId = String(r.video_id);
      const savedStatus = r.status === 'Selesai' ? 'Selesai' : 'Tayang';
      lockedMap.set(videoId, {
        talent: String(r.talent ?? ''),
        status: savedStatus,
      });
    }

    return videos.map((video) => {
      const locked = lockedMap.get(video.video_id);
      if (!locked) return video;
      return {
        ...video,
        isLocked: true,
        talent: locked.talent || video.talent,
        status: locked.status,
      };
    });
  } catch {
    return videos;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      accountId?: number;
      platform?: string;
      username?: string;
      keyword?: string;
      directUrl?: string;
    };

    // Mode 1: Direct Video Link lookup
    if (body.directUrl && body.directUrl.trim().length > 0) {
      const { video, note } = await fetchSingleVideoByUrl(body.directUrl.trim());
      if (!video) {
        return NextResponse.json(
          { videos: [], error: note || 'Link video tidak valid.' },
          { status: 400 }
        );
      }
      const lockedVideos = await applyDuplicateLocks([video]);
      return NextResponse.json({ videos: lockedVideos, note });
    }

    // Mode 2: Connected Account search
    const accountId = Number(body.accountId);
    let platform: Platform | null = isValidPlatform(body.platform) ? body.platform : null;
    let username = typeof body.username === 'string' ? body.username.trim() : '';

    if (Number.isInteger(accountId) && accountId > 0) {
      try {
        const db = await initDb();
        const found = await db.execute({
          sql: `SELECT id, platform, username, status FROM accounts WHERE id = ? LIMIT 1`,
          args: [accountId],
        });

        if (found.rows.length > 0) {
          const acc = found.rows[0] as Record<string, unknown>;
          if (acc.status !== 'connected') {
            return NextResponse.json(
              { videos: [], error: 'Akun belum terverifikasi. Cek bio terlebih dahulu.' },
              { status: 400 }
            );
          }
          if (isValidPlatform(acc.platform)) platform = acc.platform;
          username = String(acc.username);
        }
      } catch {
        // Fallback to platform + username provided by client state/localStorage
      }
    }

    if (!platform || !username) {
      return NextResponse.json(
        { videos: [], error: 'Pilih akun terhubung terlebih dahulu.' },
        { status: 400 }
      );
    }

    const keyword = (body.keyword ?? '').trim();
    const { videos, note } = await searchAccountVideos(platform, username, keyword);
    const checkedVideos = await applyDuplicateLocks(videos);

    return NextResponse.json({ videos: checkedVideos, note });
  } catch {
    return NextResponse.json(
      { videos: [], error: 'Gagal mencari video. Silakan coba kembali.' },
      { status: 500 }
    );
  }
}
