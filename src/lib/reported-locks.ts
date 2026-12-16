import { initDb } from './db';
import { VideoItem, VideoStatus } from './rekap-utils';

function buildLockLookupVariants(videoId: string): string[] {
  const trimmed = videoId.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('tt_')) {
    return [trimmed, trimmed.slice(3)];
  }
  if (/^\d{8,25}$/.test(trimmed)) {
    return [trimmed, `tt_${trimmed}`];
  }
  return [trimmed];
}

export async function applyDuplicateLocks(
  videos: VideoItem[],
  userId: number | null,
  guestLockedIds: Set<string>
): Promise<VideoItem[]> {
  if (videos.length === 0) return [];

  if (!userId) {
    if (guestLockedIds.size === 0) return videos;
    return videos.map((video) => {
      const variants = buildLockLookupVariants(video.video_id);
      const isLocked = variants.some((v) => guestLockedIds.has(v));
      return isLocked ? { ...video, isLocked: true } : video;
    });
  }

  try {
    const db = await initDb();

    const ids = Array.from(
      new Set(videos.flatMap((v) => buildLockLookupVariants(v.video_id)))
    );
    if (ids.length === 0) return videos;

    const placeholders = ids.map(() => '?').join(', ');

    const reported = await db.execute({
      sql: `SELECT video_id, talent, status FROM reported_videos
            WHERE user_id = ? AND video_id IN (${placeholders})`,
      args: [userId, ...ids],
    });

    const lockedMap = new Map<string, { talent: string; status: VideoStatus }>();
    for (const row of reported.rows) {
      const r = row as Record<string, unknown>;
      const videoId = String(r.video_id);
      const savedStatus = r.status === 'Selesai' ? 'Selesai' : 'Tayang';
      const entry = {
        talent: String(r.talent ?? ''),
        status: savedStatus as VideoStatus,
      };
      for (const variant of buildLockLookupVariants(videoId)) {
        lockedMap.set(variant, entry);
      }
    }

    return videos.map((video) => {
      const variants = buildLockLookupVariants(video.video_id);
      const locked = variants.map((v) => lockedMap.get(v)).find(Boolean);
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
