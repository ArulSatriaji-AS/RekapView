import { NextRequest, NextResponse } from 'next/server';
import { initDb } from '@/lib/db';
import { getSessionFromRequest, isTrustedMutationRequest } from '@/lib/auth';
import {
  attachGuestQuotaCookie,
  consumeDailyQuota,
  evaluateQuotaRequest,
  getQuotaStatusForRequest,
} from '@/lib/quota';
import {
  MAX_TIKTOK_VIDEO_RESULTS,
  Platform,
  getPerSearchFetchCap,
  isQuotaLimitedPlatform,
  isValidPlatform,
  parseBulkVideoUrls,
} from '@/lib/rekap-utils';
import { applyDuplicateLocks } from '@/lib/reported-locks';
import {
  fetchBulkVideosByUrls,
  fetchSingleVideoByUrl,
  searchAccountVideos,
} from '@/lib/social-fetcher';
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

    const { quota, identity } = await getQuotaStatusForRequest(req);
    const withCookie = (res: NextResponse) => {
      attachGuestQuotaCookie(res, identity);
      return res;
    };

    const keyword = (body.keyword ?? '').trim();
    const tagAccount = (body.tagAccount ?? '').trim();

    // Mode 1: Bulk or Single Direct Video Link lookup (up to 100 URLs for TikTok, 50 for others)
    const rawBulkList = Array.isArray(body.directUrls)
      ? body.directUrls
          .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
          .slice(0, MAX_TIKTOK_VIDEO_RESULTS)
      : typeof body.directUrlsText === 'string' && body.directUrlsText.trim().length > 0
      ? parseBulkVideoUrls(body.directUrlsText, MAX_TIKTOK_VIDEO_RESULTS)
      : typeof body.directUrl === 'string' && body.directUrl.trim().length > 0
      ? parseBulkVideoUrls(body.directUrl, MAX_TIKTOK_VIDEO_RESULTS)
      : [];

    if (
      rawBulkList.length > 0 ||
      (typeof body.directUrlsText === 'string' && body.directUrlsText.trim().length > 0)
    ) {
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

      const limitedUrls: string[] = [];
      const unlimitedUrls: string[] = [];
      for (const link of rawBulkList) {
        const detected = detectPlatformFromUrl(link);
        if (!detected) continue;
        if (isQuotaLimitedPlatform(detected)) {
          limitedUrls.push(link);
        } else {
          unlimitedUrls.push(link);
        }
      }

      if (limitedUrls.length === 0 && unlimitedUrls.length === 0) {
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

      let allowedLimitedCount = limitedUrls.length;
      let remainingTtIg = quota.remaining;

      if (limitedUrls.length > 0) {
        const evaluation = evaluateQuotaRequest({
          currentPlatform: quota.platform,
          videosUsed: quota.videosUsed,
          requestedPlatform: 'TikTok',
          requestedCount: limitedUrls.length,
        });

        if (!evaluation.allowed && unlimitedUrls.length === 0) {
          return withCookie(
            NextResponse.json(
              { videos: [], quota, error: evaluation.error },
              { status: evaluation.status }
            )
          );
        }

        remainingTtIg = evaluation.allowed ? evaluation.remaining : 0;
        allowedLimitedCount = evaluation.allowed ? evaluation.limitToFetch : 0;
      }

      const urlsToFetch = [
        ...unlimitedUrls,
        ...limitedUrls.slice(0, allowedLimitedCount),
      ].slice(0, MAX_TIKTOK_VIDEO_RESULTS);
      const wasTrimmedByQuota = limitedUrls.length > allowedLimitedCount;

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
        const updatedQuota = isQuotaLimitedPlatform(video.platform)
          ? await consumeDailyQuota(identity, video.platform, 1)
          : quota;
        const lockedVideos = await applyDuplicateLocks([video], userId, guestLockedSet);
        return withCookie(
          NextResponse.json({
            videos: lockedVideos,
            note,
            quota: updatedQuota,
          })
        );
      }

      const {
        videos,
        limitedFetchedCount,
        lastLimitedPlatform,
        invalidCount,
        filteredOutCount,
        note,
      } = await fetchBulkVideosByUrls(
        urlsToFetch,
        keyword,
        tagAccount,
        urlsToFetch.length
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

      const deductedCount = Math.min(remainingTtIg, limitedFetchedCount);
      const updatedQuota =
        deductedCount > 0 && lastLimitedPlatform
          ? await consumeDailyQuota(identity, lastLimitedPlatform, deductedCount)
          : quota;

      const finalNote = wasTrimmedByQuota
        ? [
            note,
            remainingTtIg > 0
              ? `Link TikTok/Instagram diproses sesuai sisa kuota harian (${remainingTtIg} video).`
              : 'Link TikTok/Instagram dilewati karena kuota harian TT & IG (100 video) telah tercapai.',
          ]
            .filter(Boolean)
            .join(' ')
        : note;

      const lockedVideos = await applyDuplicateLocks(
        videos.slice(0, MAX_TIKTOK_VIDEO_RESULTS),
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
            return withCookie(
              NextResponse.json(
                { videos: [], quota, error: 'Akun belum terverifikasi. Cek bio terlebih dahulu.' },
                { status: 400 }
              )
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
      return withCookie(
        NextResponse.json(
          { videos: [], quota, error: 'Pilih akun terhubung terlebih dahulu.' },
          { status: 400 }
        )
      );
    }

    // Check TT & IG 100/day quota BEFORE invoking Apify; YouTube & Facebook are unlimited daily
    const evaluation = evaluateQuotaRequest({
      currentPlatform: quota.platform,
      videosUsed: quota.videosUsed,
      requestedPlatform: platform,
      requestedCount: getPerSearchFetchCap(platform),
    });

    if (!evaluation.allowed) {
      return withCookie(
        NextResponse.json(
          { videos: [], quota, error: evaluation.error },
          { status: evaluation.status }
        )
      );
    }

    const { videos, unfilteredVideos, note, needsManualLinks, message } =
      await searchAccountVideos(
        platform,
        username,
        keyword,
        tagAccount,
        evaluation.limitToFetch
      );

    const apiReturnedCount = Math.min(
      evaluation.remaining,
      Math.max(videos.length, unfilteredVideos?.length ?? 0)
    );

    const updatedQuota =
      isQuotaLimitedPlatform(platform) && apiReturnedCount > 0
        ? await consumeDailyQuota(identity, platform, apiReturnedCount)
        : quota;

    const checkedVideos = await applyDuplicateLocks(
      videos.slice(0, evaluation.limitToFetch),
      userId,
      guestLockedSet
    );
    const checkedUnfiltered =
      Array.isArray(unfilteredVideos) && unfilteredVideos.length > 0
        ? await applyDuplicateLocks(
            unfilteredVideos.slice(0, evaluation.limitToFetch),
            userId,
            guestLockedSet
          )
        : undefined;

    return withCookie(
      NextResponse.json({
        videos: checkedVideos.slice(0, evaluation.limitToFetch),
        unfilteredVideos: checkedUnfiltered,
        note,
        needsManualLinks: Boolean(needsManualLinks),
        message,
        quota: updatedQuota,
      })
    );
  } catch {
    return NextResponse.json(
      { videos: [], error: 'Gagal mencari video. Silakan coba kembali.' },
      { status: 500 }
    );
  }
}
