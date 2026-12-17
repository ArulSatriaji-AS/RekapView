import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import {
  attachGuestQuotaCookie,
  consumeDailyQuota,
  evaluateQuotaRequest,
  getQuotaStatusForRequest,
} from '@/lib/quota';
import { MAX_TIKTOK_VIDEO_RESULTS, Platform, parseBulkVideoUrls } from '@/lib/rekap-utils';
import { applyDuplicateLocks } from '@/lib/reported-locks';
import { fetchBulkVideosByUrls, fetchSingleVideoByUrl } from '@/lib/social-fetcher';
import { detectPlatformFromUrl } from '@/lib/social-parser';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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

    const { quota, identity } = await getQuotaStatusForRequest(req);
    const withCookie = (res: NextResponse) => {
      attachGuestQuotaCookie(res, identity);
      return res;
    };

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
          .slice(0, MAX_TIKTOK_VIDEO_RESULTS)
      : typeof body.directUrlsText === 'string' && body.directUrlsText.trim().length > 0
      ? parseBulkVideoUrls(body.directUrlsText, MAX_TIKTOK_VIDEO_RESULTS)
      : typeof body.directUrl === 'string' && body.directUrl.trim().length > 0
      ? parseBulkVideoUrls(body.directUrl, MAX_TIKTOK_VIDEO_RESULTS)
      : [];

    if (rawBulkList.length === 0) {
      return withCookie(
        NextResponse.json(
          {
            videos: [],
            quota,
            error:
              'Masukkan minimal satu link video yang valid (diawali http:// atau https://).',
          },
          { status: 400 }
        )
      );
    }

    const detectedPlatforms = Array.from(
      new Set(
        rawBulkList
          .map((link) => detectPlatformFromUrl(link))
          .filter((p): p is Platform => Boolean(p))
      )
    );

    if (detectedPlatforms.length === 0) {
      return withCookie(
        NextResponse.json(
          {
            videos: [],
            quota,
            error:
              'Tidak ada link video valid dari YouTube, TikTok, Instagram, atau Facebook.',
          },
          { status: 400 }
        )
      );
    }

    if (quota.platform) {
      const conflicting = detectedPlatforms.find((p) => p !== quota.platform);
      if (conflicting) {
        const evalConflict = evaluateQuotaRequest({
          currentPlatform: quota.platform,
          videosUsed: quota.videosUsed,
          requestedPlatform: conflicting,
        });
        return withCookie(
          NextResponse.json(
            { videos: [], quota, error: evalConflict.error },
            { status: 429 }
          )
        );
      }
    } else if (detectedPlatforms.length > 1) {
      return withCookie(
        NextResponse.json(
          {
            videos: [],
            quota,
            error:
              'Kuota harian hanya berlaku untuk 1 platform per hari. Pastikan seluruh link berasal dari platform yang sama.',
          },
          { status: 400 }
        )
      );
    }

    const targetPlatform = quota.platform ?? detectedPlatforms[0];
    const evaluation = evaluateQuotaRequest({
      currentPlatform: quota.platform,
      videosUsed: quota.videosUsed,
      requestedPlatform: targetPlatform,
      requestedCount: rawBulkList.length,
    });

    if (!evaluation.allowed) {
      return withCookie(
        NextResponse.json(
          { videos: [], quota, error: evaluation.error },
          { status: evaluation.status }
        )
      );
    }

    const urlsToFetch = rawBulkList.slice(0, evaluation.limitToFetch);
    const wasTrimmedByQuota = rawBulkList.length > urlsToFetch.length;

    if (urlsToFetch.length === 1 && !keyword && !tagAccount) {
      const { video, note } = await fetchSingleVideoByUrl(urlsToFetch[0]);
      if (!video) {
        return withCookie(
          NextResponse.json(
            { videos: [], quota, error: note || 'Link video tidak valid.' },
            { status: 400 }
          )
        );
      }
      const updatedQuota = await consumeDailyQuota(identity, targetPlatform, 1);
      const lockedVideos = await applyDuplicateLocks([video], userId, guestLockedSet);
      return withCookie(
        NextResponse.json({
          videos: lockedVideos,
          note,
          quota: updatedQuota,
        })
      );
    }

    const { videos, fetchedCount, invalidCount, filteredOutCount, note } =
      await fetchBulkVideosByUrls(
        urlsToFetch,
        keyword,
        tagAccount,
        evaluation.limitToFetch
      );

    if (videos.length === 0 && invalidCount > 0 && filteredOutCount === 0) {
      return withCookie(
        NextResponse.json(
          {
            videos: [],
            quota,
            error:
              note ||
              'Tidak ada link video valid dari YouTube, TikTok, Instagram, atau Facebook.',
          },
          { status: 400 }
        )
      );
    }

    const deductedCount = Math.min(evaluation.remaining, fetchedCount);
    const updatedQuota =
      deductedCount > 0
        ? await consumeDailyQuota(identity, targetPlatform, deductedCount)
        : quota;

    const finalNote = wasTrimmedByQuota
      ? [
          note,
          `Diproses ${urlsToFetch.length} link sesuai sisa kuota harian (${evaluation.remaining} video).`,
        ]
          .filter(Boolean)
          .join(' ')
      : note;

    const lockedVideos = await applyDuplicateLocks(
      videos.slice(0, evaluation.limitToFetch),
      userId,
      guestLockedSet
    );
    return withCookie(
      NextResponse.json({
        videos: lockedVideos,
        note: finalNote,
        quota: updatedQuota,
      })
    );
  } catch {
    return NextResponse.json(
      { videos: [], error: 'Gagal menarik metadata dari link video.' },
      { status: 500 }
    );
  }
}
