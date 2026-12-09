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
  extractFacebookVideosFromHtml,
  extractInstagramVideosFromHtml,
  extractTikTokVideosFromHtml,
  extractVideoIdFromUrl,
  extractYouTubeVideosFromHtml,
  parseFacebookVideoHtml,
  parseInstagramVideoHtml,
  parseTikTokVideoHtml,
  parseYouTubeWatchHtml,
} from './social-parser';

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
};

async function safeFetchText(url: string): Promise<{ ok: boolean; status: number; text: string }> {
  if (!isAllowedSocialUrl(url)) {
    throw new Error('URL tujuan tidak termasuk domain media sosial yang diizinkan.');
  }

  const response = await fetch(url, {
    headers: BROWSER_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(9000),
  });

  if (!isAllowedSocialUrl(response.url)) {
    throw new Error('Pengalihan URL mengarah ke domain yang tidak diizinkan.');
  }

  const text = await response.text();
  return { ok: response.ok, status: response.status, text };
}

export async function verifyProfileBioCode(
  platform: Platform,
  username: string,
  verificationCode: string
): Promise<{ verified: boolean; reason?: string }> {
  const profileUrl = buildProfileUrl(platform, username);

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

    if (status === 403 || status === 429) {
      return {
        verified: false,
        reason: `Akses halaman profil ${platform} dibatasi sementara. Pastikan bio bersifat publik dan coba lagi.`,
      };
    }

    return {
      verified: false,
      reason: `Kode ${verificationCode} belum ditemukan di bio profil ${platform} (${username}).`,
    };
  } catch {
    return {
      verified: false,
      reason: `Gagal menjangkau halaman profil ${platform}. Periksa username atau koneksi jaringan.`,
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
    const profileUrl = buildProfileUrl(platform, username);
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
): Promise<{ video: VideoItem | null; note?: string }> {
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
            snippet?: { title?: string; publishedAt?: string };
            statistics?: { viewCount?: string };
          }>;
        };
        const item = data.items?.[0];
        if (item?.id) {
          return {
            video: {
              video_id: item.id,
              platform: 'YouTube',
              date: formatDateYmd(item.snippet?.publishedAt),
              url: `https://www.youtube.com/watch?v=${item.id}`,
              caption: item.snippet?.title || `Video YouTube (${item.id})`,
              views: parseInt(item.statistics?.viewCount ?? '0', 10) || 0,
              talent: '',
              status: 'Tayang',
              isLocked: false,
            },
          };
        }
      }
    } catch {
      // Fallback to watch HTML / oEmbed below
    }
  }

  try {
    const { ok, text } = await safeFetchText(url);
    if (ok && text) {
      let video: VideoItem;
      if (platform === 'YouTube') {
        video = parseYouTubeWatchHtml(text, url);
        if (video.caption.startsWith('YouTube Video (')) {
          try {
            const oembedRes = await fetch(
              `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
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
      } else if (platform === 'TikTok') video = parseTikTokVideoHtml(text, url);
      else if (platform === 'Instagram') video = parseInstagramVideoHtml(text, url);
      else video = parseFacebookVideoHtml(text, url);

      return { video };
    }
  } catch {
    // Try oEmbed fallback for YouTube / TikTok
  }

  if (platform === 'YouTube' || platform === 'TikTok') {
    try {
      const oembedEndpoint =
        platform === 'YouTube'
          ? `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`
          : `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
      const res = await fetch(oembedEndpoint, { signal: AbortSignal.timeout(7000) });
      if (res.ok) {
        const data = (await res.json()) as { title?: string; author_name?: string };
        const videoId = extractVideoIdFromUrl(platform, url);
        return {
          video: {
            video_id: videoId,
            platform,
            date: formatDateYmd(null),
            url,
            caption: data.title || `Video ${platform} (${videoId})`,
            views: 0,
            talent: '',
            status: 'Tayang',
            isLocked: false,
          },
          note: 'Metadata video berhasil diambil. Jumlah views belum tersedia otomatis dari halaman ini.',
        };
      }
    } catch {
      // Ignore
    }
  }

  // Still construct a trackable row with extracted video_id if platform blocked HTML fetch
  const fallbackId = extractVideoIdFromUrl(platform, url);
  return {
    video: {
      video_id: fallbackId,
      platform,
      date: formatDateYmd(null),
      url,
      caption: `Video ${platform} (${fallbackId})`,
      views: 0,
      talent: '',
      status: 'Tayang',
      isLocked: false,
    },
    note: `Platform ${platform} membatasi pembacaan otomatis. Link video tetap ditambahkan dan jumlah views dapat disesuaikan bila diperlukan.`,
  };
}
