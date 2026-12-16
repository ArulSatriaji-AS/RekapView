import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import {
  MAX_VIDEO_RESULTS,
  Platform,
  isValidPlatform,
  parseBulkVideoUrls,
} from '@/lib/rekap-utils';
import { applyDuplicateLocks } from '@/lib/reported-locks';
import {
  fetchBulkVideosByUrls,
  fetchSingleVideoByUrl,
  searchAccountVideos,
} from '@/lib/social-fetcher';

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
      accountId?: number;
      platform?: string;
      username?: string;
      keyword?: string;
      tagAccount?: string;
      directUrl?: string;
      directUrls?: string[];
      directUrlsText?: string;
      guestLockedIds?: string[];
    };

    const session = getSessionFromRequest(req);
    const userId = session ? session.id : null;
    const guestLockedSet = new Set(
      Array.isArray(body.guestLockedIds)
        ? body.guestLockedIds.filter((id): id is string => typeof id === 'string')
        : []
    );

    const keyword = (body.keyword ?? '').trim();
    const tagAccount = (body.tagAccount ?? '').trim();

    // Mode 1: Bulk or Single Direct Video Link lookup (up to 50 URLs)
    const rawBulkList = Array.isArray(body.directUrls)
      ? body.directUrls
          .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
          .slice(0, MAX_VIDEO_RESULTS)
      : typeof body.directUrlsText === 'string' && body.directUrlsText.trim().length > 0
      ? parseBulkVideoUrls(body.directUrlsText, MAX_VIDEO_RESULTS)
      : typeof body.directUrl === 'string' && body.directUrl.trim().length > 0
      ? parseBulkVideoUrls(body.directUrl, MAX_VIDEO_RESULTS)
      : [];

    if (
      rawBulkList.length > 0 ||
      (typeof body.directUrlsText === 'string' && body.directUrlsText.trim().length > 0)
    ) {
      if (rawBulkList.length === 0) {
        return NextResponse.json(
          {
            videos: [],
            error:
              'Masukkan minimal satu link video yang valid (diawali http:// atau https://).',
          },
          { status: 400 }
        );
      }

      if (rawBulkList.length === 1 && !keyword && !tagAccount) {
        const { video, note } = await fetchSingleVideoByUrl(rawBulkList[0]);
        if (!video) {
          return NextResponse.json(
            { videos: [], error: note || 'Link video tidak valid.' },
            { status: 400 }
          );
        }
        const lockedVideos = await applyDuplicateLocks([video], userId, guestLockedSet);
        return NextResponse.json({ videos: lockedVideos, note });
      }

      const { videos, invalidCount, filteredOutCount, note } =
        await fetchBulkVideosByUrls(rawBulkList, keyword, tagAccount);

      if (videos.length === 0 && invalidCount > 0 && filteredOutCount === 0) {
        return NextResponse.json(
          {
            videos: [],
            error:
              note ||
              'Tidak ada link video valid dari YouTube, TikTok, Instagram, atau Facebook.',
          },
          { status: 400 }
        );
      }

      const lockedVideos = await applyDuplicateLocks(
        videos.slice(0, MAX_VIDEO_RESULTS),
        userId,
        guestLockedSet
      );
      return NextResponse.json({ videos: lockedVideos, note });
    }

    // Mode 2: Connected Account search
    const accountId = Number(body.accountId);
    let platform: Platform | null = isValidPlatform(body.platform) ? body.platform : null;
    let username = typeof body.username === 'string' ? body.username.trim() : '';

    if (userId && Number.isInteger(accountId) && accountId > 0) {
      try {
        const db = await initDb();
        const found = await db.execute({
          sql: `SELECT id, platform, username, status FROM accounts
                WHERE id = ? AND user_id = ? LIMIT 1`,
          args: [accountId, userId],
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

    const { videos, unfilteredVideos, note } = await searchAccountVideos(
      platform,
      username,
      keyword,
      tagAccount
    );
    const checkedVideos = await applyDuplicateLocks(
      videos.slice(0, MAX_VIDEO_RESULTS),
      userId,
      guestLockedSet
    );
    const checkedUnfiltered =
      Array.isArray(unfilteredVideos) && unfilteredVideos.length > 0
        ? await applyDuplicateLocks(
            unfilteredVideos.slice(0, MAX_VIDEO_RESULTS),
            userId,
            guestLockedSet
          )
        : undefined;

    return NextResponse.json({
      videos: checkedVideos.slice(0, MAX_VIDEO_RESULTS),
      unfilteredVideos: checkedUnfiltered,
      note,
    });
  } catch {
    return NextResponse.json(
      { videos: [], error: 'Gagal mencari video. Silakan coba kembali.' },
      { status: 500 }
    );
  }
}
