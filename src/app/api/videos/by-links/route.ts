import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import { MAX_VIDEO_RESULTS, parseBulkVideoUrls } from '@/lib/rekap-utils';
import { applyDuplicateLocks } from '@/lib/reported-locks';
import { fetchBulkVideosByUrls, fetchSingleVideoByUrl } from '@/lib/social-fetcher';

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
      keyword?: string;
      tagAccount?: string;
      directUrl?: string;
      directUrls?: string[];
      directUrlsText?: string;
      urls?: string[];
      links?: string[];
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

    const arrayUrls =
      Array.isArray(body.directUrls) && body.directUrls.length > 0
        ? body.directUrls
        : Array.isArray(body.urls) && body.urls.length > 0
        ? body.urls
        : Array.isArray(body.links) && body.links.length > 0
        ? body.links
        : null;

    const rawBulkList = arrayUrls
      ? arrayUrls
          .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
          .slice(0, MAX_VIDEO_RESULTS)
      : typeof body.directUrlsText === 'string' && body.directUrlsText.trim().length > 0
      ? parseBulkVideoUrls(body.directUrlsText, MAX_VIDEO_RESULTS)
      : typeof body.directUrl === 'string' && body.directUrl.trim().length > 0
      ? parseBulkVideoUrls(body.directUrl, MAX_VIDEO_RESULTS)
      : [];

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
  } catch {
    return NextResponse.json(
      { videos: [], error: 'Gagal menarik metadata dari link video.' },
      { status: 500 }
    );
  }
}
