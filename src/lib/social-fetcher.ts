import {
  MAX_VIDEO_RESULTS,
  Platform,
  VideoItem,
  buildProfileUrl,
  formatDateYmd,
  isAllowedSocialUrl,
  matchesVideoFilters,
} from './rekap-utils';
import {
  checkBioContainsCode,
  detectPlatformFromUrl,
  doesTikTokOembedMatchUsername,
  extractFacebookVideosFromHtml,
  extractInstagramVideosFromHtml,
  extractTikTokVideosFromHtml,
  extractVideoIdFromUrl,
  extractYouTubeVideosFromHtml,
  isTikTokBlockedHtml,
  parseFacebookVideoHtml,
  parseInstagramVideoHtml,
  parseTikTokVideoHtml,
  parseYouTubeWatchHtml,
} from './social-parser';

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
  tagAccount?: string
): Promise<{ videos: VideoItem[]; note?: string }> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('YOUTUBE_API_KEY_MISSING');
  }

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

  // 2. Fetch latest up to 50 videos from uploads playlist
  const playlistRes = await fetch(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(
      uploadsPlaylistId
    )}&maxResults=${MAX_VIDEO_RESULTS}&key=${keyParam}`,
    { signal: AbortSignal.timeout(8000) }
  );

  if (!playlistRes.ok) {
    return {
      videos: [],
      note: 'Gagal mengambil daftar unggahan YouTube. Periksa kuota atau validitas YOUTUBE_API_KEY.',
    };
  }

  const playlistData = (await playlistRes.json()) as {
    items?: Array<{
      snippet?: {
        resourceId?: { videoId?: string };
        title?: string;
        description?: string;
        publishedAt?: string;
      };
    }>;
  };

  const rawItems = playlistData.items ?? [];
  const videoIds = rawItems
    .map((item) => item.snippet?.resourceId?.videoId)
    .filter((id): id is string => Boolean(id))
    .slice(0, MAX_VIDEO_RESULTS);

  if (videoIds.length === 0) {
    return { videos: [] };
  }

  // 3. Fetch full snippet + statistics (viewCount) for up to 50 video IDs
  const videosRes = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(
      videoIds.join(',')
    )}&key=${keyParam}`,
    { signal: AbortSignal.timeout(8000) }
  );

  if (!videosRes.ok) {
    return {
      videos: [],
      note: 'Gagal mengambil statistik views dari YouTube Data API.',
    };
  }

  const videosData = (await videosRes.json()) as {
    items?: Array<{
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
    }>;
  };

  const results: VideoItem[] = [];
  for (const item of videosData.items ?? []) {
    const id = item.id;
    if (!id) continue;
    const title = item.snippet?.title ?? '';
    const desc = item.snippet?.description ?? '';
    const tags = Array.isArray(item.snippet?.tags) ? item.snippet!.tags.join(' ') : '';
    const channelTitle = item.snippet?.channelTitle ?? '';
    const combinedText = `${title} ${desc} ${tags} ${channelTitle}`.trim();

    if (!matchesVideoFilters(combinedText, keyword, tagAccount)) continue;

    results.push({
      video_id: id,
      platform: 'YouTube',
      date: formatDateYmd(item.snippet?.publishedAt),
      url: `https://www.youtube.com/watch?v=${id}`,
      caption: title || desc.slice(0, 120) || `Video YouTube (${id})`,
      views: parseInt(item.statistics?.viewCount ?? '0', 10) || 0,
      talent: '',
      status: 'Tayang',
      isLocked: false,
    });
  }

  return { videos: results.slice(0, MAX_VIDEO_RESULTS) };
}

export async function searchAccountVideos(
  platform: Platform,
  username: string,
  keyword?: string,
  tagAccount?: string
): Promise<{ videos: VideoItem[]; note?: string }> {
  if (platform === 'YouTube') {
    if (process.env.YOUTUBE_API_KEY?.trim()) {
      try {
        return await fetchYouTubeVideosViaApi(username, keyword, tagAccount);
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
        MAX_VIDEO_RESULTS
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

  // TikTok, Instagram, Facebook public scraper
  try {
    const baseProfileUrl = buildProfileUrl(platform, username);
    const profileUrl =
      platform === 'TikTok'
        ? `${baseProfileUrl}?lang=id-ID&t=${Date.now()}`
        : baseProfileUrl;
    const { ok, text } = await safeFetchText(profileUrl);

    if (!ok) {
      return {
        videos: [],
        note: `Halaman profil ${platform} membatasi akses otomatis. Gunakan kolom "Tambah via Link Video" di bawah untuk menarik data video.`,
      };
    }

    let videos: VideoItem[] = [];
    if (platform === 'TikTok') {
      videos = extractTikTokVideosFromHtml(text, username, keyword, tagAccount);
    } else if (platform === 'Instagram') {
      videos = extractInstagramVideosFromHtml(text, username, keyword, tagAccount);
    } else if (platform === 'Facebook') {
      videos = extractFacebookVideosFromHtml(text, username, keyword, tagAccount);
    }

    videos = videos.slice(0, MAX_VIDEO_RESULTS);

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
      // Fallback to watch HTML / oEmbed below
    }
  }

  let resolvedUrl = url;
  try {
    const { ok, text, finalUrl } = await safeFetchText(url);
    resolvedUrl = finalUrl || url;
    if (ok && text) {
      let video: VideoItem;
      if (platform === 'YouTube') {
        video = parseYouTubeWatchHtml(text, resolvedUrl);
        if (video.caption.startsWith('YouTube Video (')) {
          try {
            const oembedRes = await fetch(
              `https://www.youtube.com/oembed?url=${encodeURIComponent(resolvedUrl)}&format=json`,
              { signal: AbortSignal.timeout(6000) }
            );
            if (oembedRes.ok) {
              const oembedData = (await oembedRes.json()) as { title?: string };
              if (oembedData.title) {
                video = { ...video, caption: oembedData.title };
              }
            }
          } catch {
            // Keep parsed video
          }
        }
      } else if (platform === 'TikTok') {
        video = parseTikTokVideoHtml(text, resolvedUrl);
        if (video.caption.startsWith('Video TikTok (')) {
          try {
            const oembedRes = await fetch(
              `https://www.tiktok.com/oembed?url=${encodeURIComponent(resolvedUrl)}`,
              { signal: AbortSignal.timeout(6000) }
            );
            if (oembedRes.ok) {
              const oembedData = (await oembedRes.json()) as { title?: string };
              if (oembedData.title) {
                video = { ...video, caption: oembedData.title };
              }
            }
          } catch {
            // Keep parsed video
          }
        }
      } else if (platform === 'Instagram') video = parseInstagramVideoHtml(text, resolvedUrl);
      else video = parseFacebookVideoHtml(text, resolvedUrl);

      return { video, searchableText: video.caption };
    }
  } catch {
    // Try oEmbed fallback for YouTube / TikTok
  }

  if (platform === 'YouTube' || platform === 'TikTok') {
    try {
      const targetForOembed =
        platform === 'TikTok' && resolvedUrl === url
          ? await safeResolveSocialUrl(url)
          : resolvedUrl;
      const oembedEndpoint =
        platform === 'YouTube'
          ? `https://www.youtube.com/oembed?url=${encodeURIComponent(targetForOembed)}&format=json`
          : `https://www.tiktok.com/oembed?url=${encodeURIComponent(targetForOembed)}`;
      const res = await fetch(oembedEndpoint, { signal: AbortSignal.timeout(7000) });
      if (res.ok) {
        const data = (await res.json()) as {
          title?: string;
          author_name?: string;
          author_unique_id?: string;
        };
        const videoId = extractVideoIdFromUrl(platform, targetForOembed);
        const caption = data.title || `Video ${platform} (${videoId})`;
        const authorTag = data.author_unique_id ? `@${data.author_unique_id}` : '';
        return {
          video: {
            video_id: videoId,
            platform,
            date: formatDateYmd(null),
            url: targetForOembed,
            caption,
            views: 0,
            talent: '',
            status: 'Tayang',
            isLocked: false,
          },
          searchableText: `${caption} ${authorTag}`.trim(),
          note: 'Metadata video berhasil diambil. Jumlah views belum tersedia otomatis dari halaman ini.',
        };
      }
    } catch {
      // Ignore
    }
  }

  // Still construct a trackable row with extracted video_id if platform blocked HTML fetch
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
  tagAccount?: string
): Promise<{
  videos: VideoItem[];
  invalidCount: number;
  filteredOutCount: number;
  note?: string;
}> {
  const limitedUrls = rawUrls.slice(0, MAX_VIDEO_RESULTS);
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

  for (const entry of results) {
    if (seenIds.has(entry.video.video_id)) continue;
    seenIds.add(entry.video.video_id);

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
    videos: matchedVideos.slice(0, MAX_VIDEO_RESULTS),
    invalidCount,
    filteredOutCount,
    note: notes.length > 0 ? notes.join(' ') : undefined,
  };
}
