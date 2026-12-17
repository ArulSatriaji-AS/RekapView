import {
  MAX_TIKTOK_VIDEO_RESULTS,
  MAX_VIDEO_RESULTS,
  Platform,
  VideoItem,
  buildProfileUrl,
  formatDateYmd,
  getPerSearchFetchCap,
  isAllowedSocialUrl,
  isQuotaLimitedPlatform,
  matchesVideoFilters,
} from './rekap-utils';
import {
  ApifyInstagramDatasetItem,
  ApifyTikTokDatasetItem,
  ExtractedVideoCandidate,
  TikTokApiDlSingleContent,
  TikTokApiDlUserPostRecord,
  TikWmVideoRecord,
  checkBioContainsCode,
  decodeHtmlEntities,
  detectPlatformFromUrl,
  doesTikTokOembedMatchUsername,
  extractFacebookVideosFromHtml,
  extractInstagramVideosFromHtml,
  extractTikTokVideosFromHtml,
  extractVideoIdFromUrl,
  extractYouTubeVideosFromHtml,
  filterTikWmPostsByAuthor,
  isTikTokBlockedHtml,
  mapApifyInstagramItemsToVideos,
  mapApifyTikTokItemsToVideos,
  mapTikTokApiDlPostsToVideos,
  mapTikTokApiDlSingleToCandidate,
  mapTikWmPostsToVideos,
  mergeExtractedCandidates,
  parseFacebookVideoHtml,
  parseInstagramVideoHtml,
  parseTikTokVideoHtml,
  parseYouTubeWatchHtml,
} from './social-parser';

async function withTimeout<T>(promise: Promise<T>, timeoutMs = 8500): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('Request timeout')), timeoutMs)
    ),
  ]);
}

async function getTikTokApiDl() {
  const mod = (await import('@tobyg74/tiktok-api-dl')) as unknown as {
    default?: {
      Downloader?: (
        url: string,
        opts?: { version?: 'v1' | 'v2' | 'v3' }
      ) => Promise<{ status?: string; result?: TikTokApiDlSingleContent }>;
      GetUserPosts?: (
        username: string,
        opts?: { postLimit?: number }
      ) => Promise<{ status?: string; result?: TikTokApiDlUserPostRecord[] }>;
      StalkUser?: (
        username: string
      ) => Promise<{ status?: string; result?: { user?: { secUid?: string } } }>;
    };
    Downloader?: (
      url: string,
      opts?: { version?: 'v1' | 'v2' | 'v3' }
    ) => Promise<{ status?: string; result?: TikTokApiDlSingleContent }>;
    GetUserPosts?: (
      username: string,
      opts?: { postLimit?: number }
    ) => Promise<{ status?: string; result?: TikTokApiDlUserPostRecord[] }>;
    StalkUser?: (
      username: string
    ) => Promise<{ status?: string; result?: { user?: { secUid?: string } } }>;
  };
  return mod.default ?? mod;
}

async function getBtchDownloader() {
  const mod = (await import('btch-downloader')) as unknown as {
    default?: {
      ttdl?: (url: string) => Promise<{ status?: boolean; title?: string }>;
      igdl?: (
        url: string
      ) => Promise<{ status?: boolean; result?: Array<{ url?: string; thumbnail?: string }> }>;
      fbdown?: (
        url: string
      ) => Promise<{ status?: boolean; Normal_video?: string; HD?: string }>;
      youtube?: (
        url: string
      ) => Promise<{ status?: boolean; title?: string; author?: string }>;
    };
    ttdl?: (url: string) => Promise<{ status?: boolean; title?: string }>;
    igdl?: (
      url: string
    ) => Promise<{ status?: boolean; result?: Array<{ url?: string; thumbnail?: string }> }>;
    fbdown?: (
      url: string
    ) => Promise<{ status?: boolean; Normal_video?: string; HD?: string }>;
    youtube?: (
      url: string
    ) => Promise<{ status?: boolean; title?: string; author?: string }>;
  };
  return mod.default ?? mod;
}

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Upgrade-Insecure-Requests': '1',
};

async function safeFetchWithRedirectCheck(
  initialUrl: string,
  method: 'GET' | 'HEAD' = 'GET',
  timeoutMs = 9000
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  const maxRedirects = 5;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!isAllowedSocialUrl(currentUrl)) {
      throw new Error('URL tujuan tidak termasuk domain media sosial yang diizinkan.');
    }

    const response = await fetch(currentUrl, {
      method,
      headers: BROWSER_HEADERS,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: currentUrl };
      }
      const nextUrl = new URL(location, currentUrl).toString();
      if (!isAllowedSocialUrl(nextUrl)) {
        throw new Error('Pengalihan URL mengarah ke domain yang tidak diizinkan.');
      }
      currentUrl = nextUrl;
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error('Terlalu banyak pengalihan URL.');
}

async function safeFetchText(
  url: string
): Promise<{ ok: boolean; status: number; text: string; finalUrl: string }> {
  const { response, finalUrl } = await safeFetchWithRedirectCheck(url, 'GET', 9000);
  const text = await response.text();
  return { ok: response.ok, status: response.status, text, finalUrl };
}

async function safeResolveSocialUrl(url: string): Promise<string> {
  try {
    const { finalUrl } = await safeFetchWithRedirectCheck(url, 'HEAD', 6000);
    return finalUrl;
  } catch {
    try {
      const { finalUrl } = await safeFetchWithRedirectCheck(url, 'GET', 7000);
      return finalUrl;
    } catch {
      return url;
    }
  }
}

export async function verifyProfileBioCode(
  platform: Platform,
  username: string,
  verificationCode: string
): Promise<{ verified: boolean; blocked?: boolean; reason?: string }> {
  const baseProfileUrl = buildProfileUrl(platform, username);
  const profileUrl =
    platform === 'TikTok'
      ? `${baseProfileUrl}?lang=id-ID&t=${Date.now()}`
      : baseProfileUrl;

  // If YouTube API Key is configured, check channel snippet description via forHandle and search fallback
  if (platform === 'YouTube' && process.env.YOUTUBE_API_KEY?.trim()) {
    try {
      const handle = username.replace(/^@+/, '');
      const apiKey = encodeURIComponent(process.env.YOUTUBE_API_KEY.trim());
      const apiUrl = `https://www.googleapis.com/youtube/v3/channels?part=snippet&forHandle=${encodeURIComponent(
        handle
      )}&key=${apiKey}`;
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{ snippet?: { description?: string; title?: string } }>;
        };
        const desc = data.items?.[0]?.snippet?.description ?? '';
        if (checkBioContainsCode(desc, verificationCode)) {
          return { verified: true };
        }

        // Fallback: search channel by query if forHandle returned no items
        if (!data.items || data.items.length === 0) {
          const searchRes = await fetch(
            `https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&q=${encodeURIComponent(
              handle
            )}&maxResults=1&key=${apiKey}`,
            { signal: AbortSignal.timeout(8000) }
          );
          if (searchRes.ok) {
            const searchData = (await searchRes.json()) as {
              items?: Array<{ snippet?: { channelId?: string } }>;
            };
            const channelId = searchData.items?.[0]?.snippet?.channelId;
            if (channelId) {
              const chRes = await fetch(
                `https://www.googleapis.com/youtube/v3/channels?part=snippet&id=${encodeURIComponent(
                  channelId
                )}&key=${apiKey}`,
                { signal: AbortSignal.timeout(8000) }
              );
              if (chRes.ok) {
                const chData = (await chRes.json()) as {
                  items?: Array<{ snippet?: { description?: string } }>;
                };
                const chDesc = chData.items?.[0]?.snippet?.description ?? '';
                if (checkBioContainsCode(chDesc, verificationCode)) {
                  return { verified: true };
                }
              }
            }
          }
        }
      }
    } catch {
      // Continue to HTML fetch fallback
    }
  }

  try {
    const { ok, status, text } = await safeFetchText(profileUrl);
    if (!ok && status === 404) {
      return {
        verified: false,
        reason: `Profil ${platform} (${username}) tidak ditemukan.`,
      };
    }

    if (checkBioContainsCode(text, verificationCode)) {
      return { verified: true };
    }

    if (platform === 'TikTok' && isTikTokBlockedHtml(text, status)) {
      return {
        verified: false,
        blocked: true,
        reason:
          'TikTok membatasi pembacaan bio dari server saat ini. Gunakan verifikasi cadangan melalui 1 link video publik akun ini di bawah.',
      };
    }

    if (status === 403 || status === 429) {
      return {
        verified: false,
        blocked: platform === 'TikTok',
        reason: `Akses halaman profil ${platform} dibatasi sementara. Pastikan bio bersifat publik dan coba lagi.`,
      };
    }

    return {
      verified: false,
      blocked: platform === 'TikTok',
      reason: `Kode ${verificationCode} belum ditemukan di bio profil ${platform} (${username}).`,
    };
  } catch {
    return {
      verified: false,
      blocked: platform === 'TikTok',
      reason:
        platform === 'TikTok'
          ? 'Gagal menjangkau bio TikTok secara langsung dari server. Anda dapat menggunakan verifikasi cadangan via link video publik di bawah.'
          : `Gagal menjangkau halaman profil ${platform}. Periksa username atau koneksi jaringan.`,
    };
  }
}

export async function verifyTikTokViaOembed(
  username: string,
  videoUrl: string
): Promise<{ verified: boolean; reason?: string }> {
  const trimmedUrl = videoUrl.trim();
  if (!isAllowedSocialUrl(trimmedUrl) || detectPlatformFromUrl(trimmedUrl) !== 'TikTok') {
    return {
      verified: false,
      reason: 'Masukkan link video TikTok yang valid (tiktok.com, vt.tiktok.com, atau vm.tiktok.com).',
    };
  }

  try {
    const resolvedUrl = await safeResolveSocialUrl(trimmedUrl);
    if (!isAllowedSocialUrl(resolvedUrl) || detectPlatformFromUrl(resolvedUrl) !== 'TikTok') {
      return {
        verified: false,
        reason: 'Link pengalihan tidak mengarah ke video TikTok yang valid.',
      };
    }

    const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(resolvedUrl)}`;
    const res = await fetch(oembedUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        verified: false,
        reason: 'Link video TikTok tidak dapat diverifikasi melalui oEmbed. Pastikan video bersifat publik.',
      };
    }

    const data = (await res.json()) as {
      author_unique_id?: string;
      author_url?: string;
      author_name?: string;
    };

    if (doesTikTokOembedMatchUsername(data, username)) {
      return { verified: true };
    }

    const foundAuthor = data.author_unique_id
      ? `@${data.author_unique_id.replace(/^@+/, '')}`
      : data.author_url || 'akun lain';

    return {
      verified: false,
      reason: `Video tersebut milik ${foundAuthor}, bukan milik ${username}. Gunakan link video publik dari akun ${username}.`,
    };
  } catch {
    return {
      verified: false,
      reason: 'Gagal menghubungi endpoint verifikasi TikTok oEmbed. Silakan coba lagi.',
    };
  }
}

async function fetchYouTubeVideosViaApi(
  username: string,
  keyword?: string,
  tagAccount?: string,
  maxResults: number = MAX_TIKTOK_VIDEO_RESULTS
): Promise<{ videos: VideoItem[]; unfilteredVideos?: VideoItem[]; note?: string }> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('YOUTUBE_API_KEY_MISSING');
  }

  const limitKuota = Math.max(1, Math.min(MAX_TIKTOK_VIDEO_RESULTS, maxResults));
  const handle = username.replace(/^@+/, '');
  const keyParam = encodeURIComponent(apiKey);

  // 1. Resolve channel uploads playlist via forHandle, fallback to search if needed
  let uploadsPlaylistId = '';
  const channelRes = await fetch(
    `https://www.googleapis.com/youtube/v3/channels?part=contentDetails&forHandle=${encodeURIComponent(
      handle
    )}&key=${keyParam}`,
    { signal: AbortSignal.timeout(8000) }
  );

  if (channelRes.ok) {
    const channelData = (await channelRes.json()) as {
      items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }>;
    };
    uploadsPlaylistId =
      channelData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads ?? '';
  }

  if (!uploadsPlaylistId) {
    const searchChannelRes = await fetch(
      `https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&q=${encodeURIComponent(
        handle
      )}&maxResults=1&key=${keyParam}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (searchChannelRes.ok) {
      const searchChannelData = (await searchChannelRes.json()) as {
        items?: Array<{ snippet?: { channelId?: string } }>;
      };
      const channelId = searchChannelData.items?.[0]?.snippet?.channelId;
      if (channelId) {
        const chRes2 = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=${encodeURIComponent(
            channelId
          )}&key=${keyParam}`,
          { signal: AbortSignal.timeout(8000) }
        );
        if (chRes2.ok) {
          const chData2 = (await chRes2.json()) as {
            items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }>;
          };
          uploadsPlaylistId =
            chData2.items?.[0]?.contentDetails?.relatedPlaylists?.uploads ?? '';
        }
      }
    }
  }

  if (!uploadsPlaylistId) {
    return {
      videos: [],
      note: `Channel YouTube ${username} tidak ditemukan melalui YouTube Data API.`,
    };
  }

  // 2. Fetch latest up to limitKuota videos from uploads playlist (paginated max 50 per page)
  const collectedIds: string[] = [];
  let pageToken = '';
  const maxPages = Math.ceil(limitKuota / 50);

  for (let page = 0; page < maxPages && collectedIds.length < limitKuota; page += 1) {
    const pageLimit = Math.min(50, limitKuota - collectedIds.length);
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const playlistRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(
        uploadsPlaylistId
      )}&maxResults=${pageLimit}${tokenParam}&key=${keyParam}`,
      { signal: AbortSignal.timeout(8000) }
    );

    if (!playlistRes.ok) {
      if (collectedIds.length > 0) break;
      return {
        videos: [],
        note: 'Gagal mengambil daftar unggahan YouTube. Periksa kuota atau validitas YOUTUBE_API_KEY.',
      };
    }

    const playlistData = (await playlistRes.json()) as {
      nextPageToken?: string;
      items?: Array<{
        snippet?: {
          resourceId?: { videoId?: string };
        };
      }>;
    };

    for (const item of playlistData.items ?? []) {
      const vid = item.snippet?.resourceId?.videoId;
      if (vid && !collectedIds.includes(vid)) {
        collectedIds.push(vid);
      }
    }

    if (!playlistData.nextPageToken) break;
    pageToken = playlistData.nextPageToken;
  }

  const videoIds = collectedIds.slice(0, limitKuota);
  if (videoIds.length === 0) {
    return { videos: [] };
  }

  // 3. Fetch full snippet + statistics (viewCount) in batches of 50 video IDs
  type YouTubeVideoApiItem = {
    id?: string;
    snippet?: {
      title?: string;
      description?: string;
      channelTitle?: string;
      tags?: string[];
      publishedAt?: string;
    };
    statistics?: {
      viewCount?: string;
    };
  };

  const allItems: YouTubeVideoApiItem[] = [];
  for (let i = 0; i < videoIds.length; i += 50) {
    const chunk = videoIds.slice(i, i + 50);
    const videosRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(
        chunk.join(',')
      )}&key=${keyParam}`,
      { signal: AbortSignal.timeout(8000) }
    );

    if (!videosRes.ok) {
      if (allItems.length > 0) break;
      return {
        videos: [],
        note: 'Gagal mengambil statistik views dari YouTube Data API.',
      };
    }

    const videosData = (await videosRes.json()) as {
      items?: YouTubeVideoApiItem[];
    };
    if (Array.isArray(videosData.items)) {
      allItems.push(...videosData.items);
    }
  }

  const allFetched: VideoItem[] = [];
  const results: VideoItem[] = [];
  for (const item of allItems) {
    const id = item.id;
    if (!id) continue;
    const title = item.snippet?.title ?? '';
    const desc = item.snippet?.description ?? '';
    const tags = Array.isArray(item.snippet?.tags) ? item.snippet!.tags.join(' ') : '';
    const channelTitle = item.snippet?.channelTitle ?? '';
    const combinedText = `${title} ${desc} ${tags} ${channelTitle}`.trim();

    const mapped: VideoItem = {
      video_id: id,
      platform: 'YouTube',
      date: formatDateYmd(item.snippet?.publishedAt),
      url: `https://www.youtube.com/watch?v=${id}`,
      caption: title || desc.slice(0, 120) || `Video YouTube (${id})`,
      views: parseInt(item.statistics?.viewCount ?? '0', 10) || 0,
      talent: '',
      status: 'Tayang',
      isLocked: false,
    };

    allFetched.push(mapped);
    if (matchesVideoFilters(combinedText, keyword, tagAccount)) {
      results.push(mapped);
    }
  }

  const slicedResults = results.slice(0, limitKuota);
  return {
    videos: slicedResults,
    unfilteredVideos:
      slicedResults.length === 0 && allFetched.length > 0
        ? allFetched.slice(0, limitKuota)
        : undefined,
  };
}

export async function searchAccountVideos(
  platform: Platform,
  username: string,
  keyword?: string,
  tagAccount?: string,
  maxResults?: number
): Promise<{
  videos: VideoItem[];
  unfilteredVideos?: VideoItem[];
  note?: string;
  needsManualLinks?: boolean;
  message?: string;
}> {
  const platformCap = getPerSearchFetchCap(platform);
  const limitKuota = Math.max(1, Math.min(platformCap, maxResults ?? platformCap));
  if (platform === 'YouTube') {
    if (process.env.YOUTUBE_API_KEY?.trim()) {
      try {
        return await fetchYouTubeVideosViaApi(username, keyword, tagAccount, limitKuota);
      } catch {
        // Fallback to HTML parser below
      }
    }

    try {
      const handle = username.replace(/^@+/, '');
      const { ok, text } = await safeFetchText(
        `https://www.youtube.com/@${encodeURIComponent(handle)}/videos`
      );
      if (!ok) {
        return {
          videos: [],
          note: 'YOUTUBE_API_KEY belum diatur dan halaman channel tidak dapat diakses. Gunakan input Tambah via Link Video di bawah.',
        };
      }
      const videos = extractYouTubeVideosFromHtml(text, keyword, tagAccount).slice(
        0,
        limitKuota
      );
      return {
        videos,
        note:
          videos.length === 0
            ? 'Tidak ada video YouTube yang cocok. Anda juga dapat menempelkan tautan video langsung di bawah.'
            : undefined,
      };
    } catch {
      return {
        videos: [],
        note: 'YOUTUBE_API_KEY belum diatur. Isi Environment Variable YOUTUBE_API_KEY atau gunakan Tambah via Link Video.',
      };
    }
  }

  if (platform === 'TikTok') {
    const cleanHandle = username.trim().replace(/^@+/, '').toLowerCase();

    // 1. Jika APIFY_API_TOKEN tersedia, tarik lewat Apify resmi (clockworks~tiktok-scraper)
    const apifyToken = process.env.APIFY_API_TOKEN?.trim();
    const rawActorId = process.env.APIFY_ACTOR_ID?.trim() || 'clockworks~tiktok-scraper';
    let apifyNote: string | undefined;

    if (apifyToken) {
      const normalizedActorId = rawActorId.replace(/\//g, '~');
      if (/^[a-zA-Z0-9._~-]+$/.test(normalizedActorId)) {
        try {
          const apifyUrl = `https://api.apify.com/v2/acts/${encodeURIComponent(
            normalizedActorId
          )}/run-sync-get-dataset-items?limit=${limitKuota}`;

          const apifyRes = await fetch(apifyUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${apifyToken}`,
            },
            body: JSON.stringify({
              profiles: [cleanHandle],
              resultsPerPage: limitKuota,
            }),
            signal: AbortSignal.timeout(45000),
          });

          if (apifyRes.ok) {
            const items = (await apifyRes.json()) as ApifyTikTokDatasetItem[];
            if (Array.isArray(items) && items.length > 0) {
              const videos = mapApifyTikTokItemsToVideos(
                items,
                cleanHandle,
                keyword,
                tagAccount,
                limitKuota
              );
              const unfilteredVideos =
                videos.length === 0
                  ? mapApifyTikTokItemsToVideos(items, cleanHandle, undefined, undefined, limitKuota)
                  : undefined;

              return {
                videos,
                unfilteredVideos,
                note:
                  videos.length === 0
                    ? `Berhasil membaca ${items.length} video dari akun @${cleanHandle}, namun tidak ada yang cocok dengan filter hashtag/tag akun.`
                    : undefined,
              };
            }
          } else {
            apifyNote =
              'Layanan penarikan profil TikTok otomatis sedang mencapai batas atau tidak merespons. Gunakan fitur "Tambah via Link Video" di bawah.';
          }
        } catch {
          apifyNote =
            'Koneksi penarikan profil TikTok otomatis melewati batas waktu. Gunakan fitur "Tambah via Link Video" di bawah.';
        }
      }
    }

    const tikWmPostHeaders: Record<string, string> = {
      'User-Agent': BROWSER_HEADERS['User-Agent'],
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    // 2. Sumber TikWM POST User Posts
    let profileRawPosts: TikWmVideoRecord[] = [];
    try {
      const bodyA = new URLSearchParams({
        unique_id: cleanHandle,
        count: String(limitKuota),
        cursor: '0',
      }).toString();

      const tikWmRes = await fetch('https://www.tikwm.com/api/user/posts', {
        method: 'POST',
        headers: tikWmPostHeaders,
        body: bodyA,
        signal: AbortSignal.timeout(9000),
      });

      if (tikWmRes.ok) {
        const tikWmJson = (await tikWmRes.json()) as {
          data?: { videos?: TikWmVideoRecord[] } | TikWmVideoRecord[];
        };
        profileRawPosts = Array.isArray(tikWmJson.data)
          ? tikWmJson.data
          : Array.isArray(tikWmJson.data?.videos)
          ? tikWmJson.data.videos
          : [];
      }
    } catch {
      // Lanjut ke sumber berikutnya
    }

    if (profileRawPosts.length > 0) {
      const videos = mapTikWmPostsToVideos(
        profileRawPosts,
        cleanHandle,
        keyword,
        tagAccount,
        limitKuota
      ).slice(0, limitKuota);
      const unfilteredVideos =
        videos.length === 0
          ? mapTikWmPostsToVideos(profileRawPosts, cleanHandle, undefined, undefined, limitKuota).slice(0, limitKuota)
          : undefined;

      return {
        videos,
        unfilteredVideos,
        note:
          videos.length === 0
            ? `Berhasil membaca ${profileRawPosts.length} video dari akun @${cleanHandle}, namun tidak ada yang cocok dengan filter hashtag/tag akun.`
            : undefined,
      };
    }

    // 3. Sumber TikWM POST Feed Search (strictly filtered by author.unique_id === cleanHandle)
    let authorMatchedPosts: TikWmVideoRecord[] = [];
    try {
      const bodyB = new URLSearchParams({
        keywords: cleanHandle,
        count: String(limitKuota),
        cursor: '0',
      }).toString();

      const searchRes = await fetch('https://www.tikwm.com/api/feed/search', {
        method: 'POST',
        headers: tikWmPostHeaders,
        body: bodyB,
        signal: AbortSignal.timeout(9000),
      });

      if (searchRes.ok) {
        const searchJson = (await searchRes.json()) as {
          data?: { videos?: TikWmVideoRecord[] } | TikWmVideoRecord[];
        };
        const rawSearchPosts = Array.isArray(searchJson.data)
          ? searchJson.data
          : Array.isArray(searchJson.data?.videos)
          ? searchJson.data.videos
          : [];
        authorMatchedPosts = filterTikWmPostsByAuthor(rawSearchPosts, cleanHandle);
      }
    } catch {
      // Lanjut ke sumber berikutnya
    }

    if (authorMatchedPosts.length > 0) {
      const videos = mapTikWmPostsToVideos(
        authorMatchedPosts,
        cleanHandle,
        keyword,
        tagAccount,
        limitKuota
      ).slice(0, limitKuota);
      const unfilteredVideos =
        videos.length === 0
          ? mapTikWmPostsToVideos(authorMatchedPosts, cleanHandle, undefined, undefined, limitKuota).slice(0, limitKuota)
          : undefined;

      return {
        videos,
        unfilteredVideos,
        note:
          videos.length === 0
            ? `Berhasil membaca ${authorMatchedPosts.length} video dari akun @${cleanHandle}, namun tidak ada yang cocok dengan filter hashtag/tag akun.`
            : undefined,
      };
    }

    // 4. Fallback @tobyg74/tiktok-api-dl GetUserPosts
    try {
      const tiktokDl = await getTikTokApiDl();
      if (tiktokDl.GetUserPosts) {
        const dlRes = await withTimeout(
          tiktokDl.GetUserPosts(cleanHandle, { postLimit: limitKuota }),
          6000
        );
        if (
          dlRes?.status === 'success' &&
          Array.isArray(dlRes.result) &&
          dlRes.result.length > 0
        ) {
          const videos = mapTikTokApiDlPostsToVideos(
            dlRes.result,
            cleanHandle,
            keyword,
            tagAccount,
            limitKuota
          ).slice(0, limitKuota);
          const unfilteredVideos =
            videos.length === 0
              ? mapTikTokApiDlPostsToVideos(dlRes.result, cleanHandle, undefined, undefined, limitKuota).slice(0, limitKuota)
              : undefined;

          return {
            videos,
            unfilteredVideos,
            note:
              videos.length === 0
                ? `Berhasil membaca ${dlRes.result.length} video dari akun @${cleanHandle}, namun tidak ada yang cocok dengan filter hashtag/tag akun.`
                : undefined,
          };
        }
      }
    } catch {
      // Lanjut ke HTML profil TikTok
    }

    // 5. Fallback HTML profil TikTok langsung
    try {
      const baseProfileUrl = buildProfileUrl('TikTok', username);
      const { ok, text } = await safeFetchText(
        `${baseProfileUrl}?lang=id-ID&t=${Date.now()}`
      );
      if (ok && text) {
        const htmlAll = extractTikTokVideosFromHtml(text, username, undefined, undefined, limitKuota);
        if (htmlAll.length > 0) {
          const htmlFiltered = extractTikTokVideosFromHtml(
            text,
            username,
            keyword,
            tagAccount,
            limitKuota
          ).slice(0, limitKuota);
          return {
            videos: htmlFiltered,
            unfilteredVideos:
              htmlFiltered.length === 0 ? htmlAll.slice(0, limitKuota) : undefined,
            note:
              htmlFiltered.length === 0
                ? `Berhasil membaca ${htmlAll.length} video dari akun @${cleanHandle}, namun tidak ada yang cocok dengan filter hashtag/tag akun.`
                : undefined,
          };
        }
      }
    } catch {
      // Kembalikan sinyal needsManualLinks bersih tanpa error 403/500
    }

    return {
      videos: [],
      needsManualLinks: true,
      message:
        apifyNote ||
        'TikTok membatasi penarikan daftar profil otomatis dari IP server. Gunakan fitur Tambah via Link Video di bawah.',
    };
  }

  // Instagram: Official Apify (apify~instagram-scraper) first, then HTML fallback
  if (platform === 'Instagram') {
    const cleanHandle = username.trim().replace(/^@+/, '');
    const apifyToken = process.env.APIFY_API_TOKEN?.trim();
    const rawIgActorId = process.env.APIFY_IG_ACTOR_ID?.trim() || 'apify~instagram-scraper';
    let igApifyNote: string | undefined;

    if (apifyToken) {
      const normalizedIgActorId = rawIgActorId.replace(/\//g, '~');
      if (/^[a-zA-Z0-9._~-]+$/.test(normalizedIgActorId)) {
        try {
          const apifyUrl = `https://api.apify.com/v2/acts/${encodeURIComponent(
            normalizedIgActorId
          )}/run-sync-get-dataset-items?limit=${limitKuota}`;

          const apifyRes = await fetch(apifyUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${apifyToken}`,
            },
            body: JSON.stringify({
              directUrls: [`https://www.instagram.com/${cleanHandle}/`],
              resultsType: 'posts',
              resultsLimit: limitKuota,
            }),
            signal: AbortSignal.timeout(45000),
          });

          if (apifyRes.ok) {
            const items = (await apifyRes.json()) as ApifyInstagramDatasetItem[];
            if (Array.isArray(items) && items.length > 0) {
              const videos = mapApifyInstagramItemsToVideos(
                items,
                cleanHandle,
                keyword,
                tagAccount,
                limitKuota
              );
              const unfilteredVideos =
                videos.length === 0
                  ? mapApifyInstagramItemsToVideos(
                      items,
                      cleanHandle,
                      undefined,
                      undefined,
                      limitKuota
                    )
                  : undefined;

              return {
                videos,
                unfilteredVideos,
                note:
                  videos.length === 0
                    ? `Berhasil membaca ${items.length} postingan Instagram @${cleanHandle}, namun tidak ada yang cocok dengan filter hashtag/tag akun.`
                    : undefined,
              };
            }
          } else {
            igApifyNote =
              'Layanan penarikan profil Instagram otomatis sedang mencapai batas atau tidak merespons. Gunakan fitur "Tambah via Link Video" di bawah.';
          }
        } catch {
          igApifyNote =
            'Koneksi penarikan profil Instagram otomatis melewati batas waktu. Gunakan fitur "Tambah via Link Video" di bawah.';
        }
      }
    }

    try {
      const profileUrl = buildProfileUrl('Instagram', username);
      const { ok, text } = await safeFetchText(profileUrl);
      if (ok && text) {
        const allHtmlVideos = extractInstagramVideosFromHtml(text, username).slice(
          0,
          limitKuota
        );
        if (allHtmlVideos.length > 0) {
          const filteredVideos = extractInstagramVideosFromHtml(
            text,
            username,
            keyword,
            tagAccount
          ).slice(0, limitKuota);
          return {
            videos: filteredVideos,
            unfilteredVideos: filteredVideos.length === 0 ? allHtmlVideos : undefined,
            note:
              filteredVideos.length === 0
                ? `Berhasil membaca ${allHtmlVideos.length} postingan Instagram, namun tidak ada yang cocok dengan filter hashtag/tag akun.`
                : undefined,
          };
        }
      }
    } catch {
      // Fall through to clean guidance note
    }

    return {
      videos: [],
      note:
        igApifyNote ||
        (!apifyToken
          ? 'Penarikan profil Instagram otomatis belum dikonfigurasi. Gunakan fitur "Tambah via Link Video" di bawah.'
          : 'Halaman profil Instagram membatasi akses otomatis. Gunakan kolom "Tambah via Link Video" di bawah untuk menarik data video.'),
    };
  }

  // Facebook public scraper
  try {
    const profileUrl = buildProfileUrl(platform, username);
    const { ok, text } = await safeFetchText(profileUrl);

    if (!ok) {
      return {
        videos: [],
        note: `Halaman profil ${platform} membatasi akses otomatis. Gunakan kolom "Tambah via Link Video" di bawah untuk menarik data video.`,
      };
    }

    const videos = extractFacebookVideosFromHtml(text, username, keyword, tagAccount).slice(
      0,
      limitKuota
    );

    const filterNote = [keyword, tagAccount].filter(Boolean).join(' & ');
    return {
      videos,
      note:
        videos.length === 0
          ? `Belum ada video ${platform} yang terbaca dari profil publik${
              filterNote ? ` untuk filter "${filterNote}"` : ''
            }. Gunakan "Tambah via Link Video" di bawah jika platform membatasi scraping profil.`
          : undefined,
    };
  } catch {
    return {
      videos: [],
      note: `Gagal mengambil video dari profil ${platform}. Gunakan "Tambah via Link Video" di bawah sebagai alternatif.`,
    };
  }
}

async function fetchTikTokCandidateFromOpenSource(
  resolvedUrl: string
): Promise<ExtractedVideoCandidate | null> {
  const candidates: Array<ExtractedVideoCandidate | null> = [];

  const [dlV1Res, tikWmRes, btchRes, htmlRes, oembedRes] = await Promise.allSettled([
    (async () => {
      const tiktokDl = await getTikTokApiDl();
      if (!tiktokDl.Downloader) return null;
      const res = await withTimeout(
        tiktokDl.Downloader(resolvedUrl, { version: 'v1' }),
        7500
      );
      if (res?.status === 'success' && res.result) {
        return mapTikTokApiDlSingleToCandidate(res.result, resolvedUrl);
      }
      return null;
    })(),
    (async () => {
      const res = await fetch(
        `https://www.tikwm.com/api/?url=${encodeURIComponent(resolvedUrl)}`,
        {
          headers: {
            'User-Agent': BROWSER_HEADERS['User-Agent'],
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(7500),
        }
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        code?: number;
        data?: TikWmVideoRecord;
      };
      if (!json.data || typeof json.data !== 'object') return null;
      const mapped = mapTikWmPostsToVideos([json.data], '')[0];
      if (!mapped) return null;
      const hasKnownDate = Boolean(
        json.data.create_time && Number(json.data.create_time) > 0
      );
      const hasKnownCaption = Boolean(
        (json.data.title ?? json.data.desc ?? '').trim()
      );
      return {
        video: mapped,
        searchableText: mapped.caption,
        hasKnownCaption,
        hasKnownDate,
      } satisfies ExtractedVideoCandidate;
    })(),
    (async () => {
      const btch = await getBtchDownloader();
      if (!btch.ttdl) return null;
      const res = await withTimeout(btch.ttdl(resolvedUrl), 7500);
      const title = res?.title ? decodeHtmlEntities(res.title).trim() : '';
      if (!res?.status || !title) return null;
      const videoId = extractVideoIdFromUrl('TikTok', resolvedUrl);
      return {
        video: {
          video_id: videoId,
          platform: 'TikTok',
          date: formatDateYmd(null),
          url: resolvedUrl,
          caption: title,
          views: 0,
          talent: '',
          status: 'Tayang',
          isLocked: false,
        },
        searchableText: title,
        hasKnownCaption: true,
        hasKnownDate: false,
      } satisfies ExtractedVideoCandidate;
    })(),
    (async () => {
      const { ok, text, finalUrl } = await safeFetchText(resolvedUrl);
      if (!ok || !text) return null;
      const parsed = parseTikTokVideoHtml(text, finalUrl || resolvedUrl);
      const hasKnownCaption = !parsed.caption.startsWith('Video TikTok (');
      const hasKnownDate =
        /"createTime"\s*:\s*"?\d{9,12}"?/.test(text);
      return {
        video: parsed,
        searchableText: parsed.caption,
        hasKnownCaption,
        hasKnownDate,
      } satisfies ExtractedVideoCandidate;
    })(),
    (async () => {
      const res = await fetch(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(resolvedUrl)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        title?: string;
        author_unique_id?: string;
      };
      const title = data.title ? decodeHtmlEntities(data.title).trim() : '';
      if (!title) return null;
      const videoId = extractVideoIdFromUrl('TikTok', resolvedUrl);
      const authorTag = data.author_unique_id
        ? `@${data.author_unique_id.replace(/^@+/, '')}`
        : '';
      return {
        video: {
          video_id: videoId,
          platform: 'TikTok',
          date: formatDateYmd(null),
          url: resolvedUrl,
          caption: title,
          views: 0,
          talent: '',
          status: 'Tayang',
          isLocked: false,
        },
        searchableText: `${title} ${authorTag}`.trim(),
        hasKnownCaption: true,
        hasKnownDate: false,
      } satisfies ExtractedVideoCandidate;
    })(),
  ]);

  for (const outcome of [dlV1Res, tikWmRes, btchRes, htmlRes, oembedRes]) {
    if (outcome.status === 'fulfilled' && outcome.value) {
      candidates.push(outcome.value);
    }
  }

  if (candidates.length === 0) return null;
  return mergeExtractedCandidates(candidates, 'TikTok', resolvedUrl);
}

export async function fetchSingleVideoByUrl(
  rawUrl: string
): Promise<{ video: VideoItem | null; searchableText?: string; note?: string }> {
  const url = rawUrl.trim();
  if (!isAllowedSocialUrl(url)) {
    return {
      video: null,
      note: 'Link harus berasal dari domain resmi YouTube, TikTok, Instagram, atau Facebook.',
    };
  }

  const platform = detectPlatformFromUrl(url);
  if (!platform) {
    return {
      video: null,
      note: 'Platform tidak dikenali dari link video tersebut.',
    };
  }

  // Use YouTube Data API v3 first if available
  if (platform === 'YouTube' && process.env.YOUTUBE_API_KEY?.trim()) {
    try {
      const videoId = extractVideoIdFromUrl('YouTube', url);
      const apiKey = encodeURIComponent(process.env.YOUTUBE_API_KEY.trim());
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(
          videoId
        )}&key=${apiKey}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{
            id?: string;
            snippet?: {
              title?: string;
              description?: string;
              tags?: string[];
              channelTitle?: string;
              publishedAt?: string;
            };
            statistics?: { viewCount?: string };
          }>;
        };
        const item = data.items?.[0];
        if (item?.id) {
          const title = item.snippet?.title ?? '';
          const desc = item.snippet?.description ?? '';
          const tags = Array.isArray(item.snippet?.tags) ? item.snippet!.tags.join(' ') : '';
          const channelTitle = item.snippet?.channelTitle ?? '';
          const searchableText = `${title} ${desc} ${tags} ${channelTitle}`.trim();
          return {
            video: {
              video_id: item.id,
              platform: 'YouTube',
              date: formatDateYmd(item.snippet?.publishedAt),
              url: `https://www.youtube.com/watch?v=${item.id}`,
              caption: title || desc.slice(0, 120) || `Video YouTube (${item.id})`,
              views: parseInt(item.statistics?.viewCount ?? '0', 10) || 0,
              talent: '',
              status: 'Tayang',
              isLocked: false,
            },
            searchableText,
          };
        }
      }
    } catch {
      // Fallback to watch HTML / btch-downloader / oEmbed below
    }
  }

  const resolvedUrl = await safeResolveSocialUrl(url);
  if (!isAllowedSocialUrl(resolvedUrl)) {
    return {
      video: null,
      note: 'Link pengalihan mengarah ke domain yang tidak diizinkan.',
    };
  }

  if (platform === 'TikTok') {
    const merged = await fetchTikTokCandidateFromOpenSource(resolvedUrl);
    if (merged) {
      return {
        video: merged.video,
        searchableText: merged.searchableText,
        note:
          merged.video.views === 0
            ? 'Metadata video TikTok berhasil diambil. Jumlah views belum tersedia otomatis.'
            : undefined,
      };
    }
  }

  if (platform === 'Instagram' || platform === 'Facebook') {
    const [btchOutcome, htmlOutcome] = await Promise.allSettled([
      (async (): Promise<ExtractedVideoCandidate | null> => {
        const btch = await getBtchDownloader();
        if (platform === 'Instagram' && btch.igdl) {
          const res = await withTimeout(btch.igdl(resolvedUrl), 7500);
          if (res?.status && Array.isArray(res.result) && res.result.length > 0) {
            const videoId = extractVideoIdFromUrl('Instagram', resolvedUrl);
            return {
              video: {
                video_id: videoId,
                platform: 'Instagram',
                date: formatDateYmd(null),
                url: resolvedUrl,
                caption: `Reels Instagram (${videoId})`,
                views: 0,
                talent: '',
                status: 'Tayang',
                isLocked: false,
              },
              searchableText: '',
              hasKnownCaption: false,
              hasKnownDate: false,
            };
          }
        }
        if (platform === 'Facebook' && btch.fbdown) {
          const res = await withTimeout(btch.fbdown(resolvedUrl), 7500);
          if (res?.status && (res.HD || res.Normal_video)) {
            const videoId = extractVideoIdFromUrl('Facebook', resolvedUrl);
            return {
              video: {
                video_id: videoId,
                platform: 'Facebook',
                date: formatDateYmd(null),
                url: resolvedUrl,
                caption: `Video Facebook (${videoId})`,
                views: 0,
                talent: '',
                status: 'Tayang',
                isLocked: false,
              },
              searchableText: '',
              hasKnownCaption: false,
              hasKnownDate: false,
            };
          }
        }
        return null;
      })(),
      (async (): Promise<ExtractedVideoCandidate | null> => {
        const { ok, text, finalUrl } = await safeFetchText(resolvedUrl);
        if (!ok || !text) return null;
        const parsed =
          platform === 'Instagram'
            ? parseInstagramVideoHtml(text, finalUrl || resolvedUrl)
            : parseFacebookVideoHtml(text, finalUrl || resolvedUrl);
        const isPlaceholder =
          parsed.caption.startsWith('Reels Instagram (') ||
          parsed.caption.startsWith('Video Facebook (');
        const hasKnownDate = /"(?:taken_at_timestamp|taken_at|publish_time|creation_time|uploadDate|datePublished)"/.test(
          text
        );
        return {
          video: parsed,
          searchableText: isPlaceholder ? '' : parsed.caption,
          hasKnownCaption: !isPlaceholder,
          hasKnownDate,
        };
      })(),
    ]);

    const candidates: Array<ExtractedVideoCandidate | null> = [];
    if (htmlOutcome.status === 'fulfilled' && htmlOutcome.value) {
      candidates.push(htmlOutcome.value);
    }
    if (btchOutcome.status === 'fulfilled' && btchOutcome.value) {
      candidates.push(btchOutcome.value);
    }
    if (candidates.length > 0) {
      const merged = mergeExtractedCandidates(candidates, platform, resolvedUrl);
      return {
        video: merged.video,
        searchableText: merged.searchableText,
      };
    }
  }

  if (platform === 'YouTube') {
    const [htmlOutcome, btchOutcome, oembedOutcome] = await Promise.allSettled([
      (async (): Promise<ExtractedVideoCandidate | null> => {
        const { ok, text, finalUrl } = await safeFetchText(resolvedUrl);
        if (!ok || !text) return null;
        const parsed = parseYouTubeWatchHtml(text, finalUrl || resolvedUrl);
        const isPlaceholder = parsed.caption.startsWith('YouTube Video (');
        const hasKnownDate = /"(?:publishDate|uploadDate)"/.test(text);
        return {
          video: parsed,
          searchableText: isPlaceholder ? '' : parsed.caption,
          hasKnownCaption: !isPlaceholder,
          hasKnownDate,
        };
      })(),
      (async (): Promise<ExtractedVideoCandidate | null> => {
        const btch = await getBtchDownloader();
        if (!btch.youtube) return null;
        const res = await withTimeout(btch.youtube(resolvedUrl), 7500);
        const title = res?.title ? decodeHtmlEntities(res.title).trim() : '';
        if (!res?.status || !title) return null;
        const videoId = extractVideoIdFromUrl('YouTube', resolvedUrl);
        return {
          video: {
            video_id: videoId,
            platform: 'YouTube',
            date: formatDateYmd(null),
            url: `https://www.youtube.com/watch?v=${videoId}`,
            caption: title,
            views: 0,
            talent: '',
            status: 'Tayang',
            isLocked: false,
          },
          searchableText: `${title} ${res.author ?? ''}`.trim(),
          hasKnownCaption: true,
          hasKnownDate: false,
        };
      })(),
      (async (): Promise<ExtractedVideoCandidate | null> => {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(resolvedUrl)}&format=json`,
          { signal: AbortSignal.timeout(6000) }
        );
        if (!res.ok) return null;
        const data = (await res.json()) as { title?: string; author_name?: string };
        const title = data.title ? decodeHtmlEntities(data.title).trim() : '';
        if (!title) return null;
        const videoId = extractVideoIdFromUrl('YouTube', resolvedUrl);
        return {
          video: {
            video_id: videoId,
            platform: 'YouTube',
            date: formatDateYmd(null),
            url: `https://www.youtube.com/watch?v=${videoId}`,
            caption: title,
            views: 0,
            talent: '',
            status: 'Tayang',
            isLocked: false,
          },
          searchableText: `${title} ${data.author_name ?? ''}`.trim(),
          hasKnownCaption: true,
          hasKnownDate: false,
        };
      })(),
    ]);

    const candidates: Array<ExtractedVideoCandidate | null> = [];
    for (const outcome of [htmlOutcome, btchOutcome, oembedOutcome]) {
      if (outcome.status === 'fulfilled' && outcome.value) {
        candidates.push(outcome.value);
      }
    }
    if (candidates.length > 0) {
      const merged = mergeExtractedCandidates(candidates, 'YouTube', resolvedUrl);
      return {
        video: merged.video,
        searchableText: merged.searchableText,
      };
    }
  }

  // Fallback trackable row if platform restricted server access
  const fallbackId = extractVideoIdFromUrl(platform, resolvedUrl);
  return {
    video: {
      video_id: fallbackId,
      platform,
      date: formatDateYmd(null),
      url: resolvedUrl,
      caption: `Video ${platform} (${fallbackId})`,
      views: 0,
      talent: '',
      status: 'Tayang',
      isLocked: false,
    },
    searchableText: '',
    note: `Platform ${platform} membatasi pembacaan otomatis. Link video tetap ditambahkan dan jumlah views dapat disesuaikan bila diperlukan.`,
  };
}

export async function fetchBulkVideosByUrls(
  rawUrls: string[],
  keyword?: string,
  tagAccount?: string,
  maxResults: number = MAX_TIKTOK_VIDEO_RESULTS
): Promise<{
  videos: VideoItem[];
  fetchedCount: number;
  limitedFetchedCount: number;
  lastLimitedPlatform: Platform | null;
  invalidCount: number;
  filteredOutCount: number;
  note?: string;
}> {
  const cap = Math.max(1, Math.min(MAX_TIKTOK_VIDEO_RESULTS, maxResults));
  const limitedUrls = rawUrls.slice(0, cap);
  const results: Array<{ video: VideoItem; searchableText: string }> = [];
  let invalidCount = 0;

  // Process up to 6 URLs concurrently
  const concurrency = 6;
  for (let i = 0; i < limitedUrls.length; i += concurrency) {
    const batch = limitedUrls.slice(i, i + concurrency);
    const settled = await Promise.all(
      batch.map((link) => fetchSingleVideoByUrl(link))
    );
    for (const item of settled) {
      if (item.video) {
        results.push({
          video: item.video,
          searchableText: item.searchableText ?? item.video.caption,
        });
      } else {
        invalidCount += 1;
      }
    }
  }

  const hasFilter = Boolean(keyword?.trim() || tagAccount?.trim());
  const seenIds = new Set<string>();
  const matchedVideos: VideoItem[] = [];
  let filteredOutCount = 0;
  let limitedFetchedCount = 0;
  let lastLimitedPlatform: Platform | null = null;

  for (const entry of results) {
    if (seenIds.has(entry.video.video_id)) continue;
    seenIds.add(entry.video.video_id);
    if (isQuotaLimitedPlatform(entry.video.platform)) {
      limitedFetchedCount += 1;
      lastLimitedPlatform = entry.video.platform;
    }

    if (hasFilter && !matchesVideoFilters(entry.searchableText, keyword, tagAccount)) {
      filteredOutCount += 1;
      continue;
    }
    matchedVideos.push(entry.video);
  }

  const notes: string[] = [];
  if (matchedVideos.length > 0) {
    notes.push(`${matchedVideos.length} video berhasil ditambahkan.`);
  }
  if (filteredOutCount > 0) {
    notes.push(`${filteredOutCount} video dilewati karena tidak cocok dengan filter Hashtag/Tag Akun.`);
  }
  if (invalidCount > 0) {
    notes.push(`${invalidCount} tautan tidak valid atau bukan domain sosial yang didukung.`);
  }

  return {
    videos: matchedVideos.slice(0, cap),
    fetchedCount: seenIds.size,
    limitedFetchedCount,
    lastLimitedPlatform,
    invalidCount,
    filteredOutCount,
    note: notes.length > 0 ? notes.join(' ') : undefined,
  };
}
