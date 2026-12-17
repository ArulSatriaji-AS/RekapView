import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import { MAX_TIKTOK_VIDEO_RESULTS, VideoItem, isValidPlatform } from '@/lib/rekap-utils';
import { applyDuplicateLocks } from '@/lib/reported-locks';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isTrustedMutationRequest(req)) {
    return NextResponse.json(
      { videos: [], error: 'Permintaan tidak valid.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      videos?: VideoItem[];
      guestLockedIds?: string[];
    };

    const rawVideos = Array.isArray(body.videos)
      ? body.videos.slice(0, MAX_TIKTOK_VIDEO_RESULTS)
      : [];

    const validVideos: VideoItem[] = rawVideos.filter(
      (item): item is VideoItem =>
        Boolean(item) &&
        typeof item.video_id === 'string' &&
        item.video_id.trim().length > 0 &&
        isValidPlatform(item.platform) &&
        typeof item.url === 'string'
    );

    if (validVideos.length === 0) {
      return NextResponse.json({ videos: [] });
    }

    const session = getSessionFromRequest(req);
    const userId = session ? session.id : null;
    const guestLockedSet = new Set(
      Array.isArray(body.guestLockedIds)
        ? body.guestLockedIds.filter((id): id is string => typeof id === 'string')
        : []
    );

    const lockedVideos = await applyDuplicateLocks(
      validVideos,
      userId,
      guestLockedSet
    );
    return NextResponse.json({ videos: lockedVideos });
  } catch {
    return NextResponse.json(
      { videos: [], error: 'Gagal memeriksa status kunci video.' },
      { status: 500 }
    );
  }
}
