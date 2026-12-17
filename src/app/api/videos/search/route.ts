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
  getDailyLimit,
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

    // Check daily 1-platform + dynamic platform quota (100 TikTok, 50 YT/IG/FB) BEFORE invoking Apify / YouTube API
    const evaluation = evaluateQuotaRequest({
      currentPlatform: quota.platform,
      videosUsed: quota.videosUsed,
      requestedPlatform: platform,
      requestedCount: getDailyLimit(platform),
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
      apiReturnedCount > 0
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
