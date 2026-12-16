import { initDb } from './db';
import { VideoItem, VideoStatus } from './rekap-utils';

export async function applyDuplicateLocks(
  videos: VideoItem[],
  userId: number | null,
  guestLockedIds: Set<string>
): Promise<VideoItem[]> {
  if (videos.length === 0) return [];

  if (!userId) {
    if (guestLockedIds.size === 0) return videos;
    return videos.map((video) =>
      guestLockedIds.has(video.video_id) ? { ...video, isLocked: true } : video
    );
  }

  try {
    const db = await initDb();

    const ids = Array.from(new Set(videos.map((v) => v.video_id)));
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
