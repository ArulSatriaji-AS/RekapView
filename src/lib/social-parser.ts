import {
  MAX_VIDEO_RESULTS,
  Platform,
  VideoItem,
  formatDateYmd,
  matchesVideoFilters,
} from './rekap-utils';

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&#x2D;/g, '-')
    .replace(/&#45;/g, '-')
    .replace(/\\u002F/g, '/')
    .replace(/\\u0026/g, '&')
    .replace(/\\-/g, '-');
}

export function checkBioContainsCode(html: string, code: string): boolean {
  if (!html || !code) return false;
  const normalizedCode = code.trim().toUpperCase();
  const decoded = decodeHtmlEntities(html).toUpperCase();
  return decoded.includes(normalizedCode);
}

export function parseHumanCount(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  }
  if (!raw || typeof raw !== 'string') return 0;

  const cleaned = raw.trim().toLowerCase().replace(/\u00a0/g, ' ');
  const match = cleaned.match(/([\d.,]+)\s*(rb|ribu|k|jt|juta|m|b|miliar)?/i);
  if (!match) return 0;

  const numStr = match[1];
  const unit = (match[2] ?? '').toLowerCase();

  let multiplier = 1;
  if (unit === 'k' || unit === 'rb' || unit === 'ribu') multiplier = 1_000;
  else if (unit === 'm' || unit === 'jt' || unit === 'juta') multiplier = 1_000_000;
  else if (unit === 'b' || unit === 'miliar') multiplier = 1_000_000_000;

  let numeric: number;
  if (multiplier > 1) {
    numeric = parseFloat(numStr.replace(/,/g, '.'));
  } else {
    // Integer count with thousand separators like 12.345 or 12,345
    const stripped = numStr.replace(/[.,]/g, '');
    numeric = parseInt(stripped, 10);
  }

  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.round(numeric * multiplier));
}

export function detectPlatformFromUrl(urlString: string): Platform | null {
  try {
    const host = new URL(urlString).hostname.toLowerCase();
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'YouTube';
    if (host.includes('tiktok.com')) return 'TikTok';
    if (host.includes('instagram.com')) return 'Instagram';
    if (host.includes('facebook.com') || host.includes('fb.watch')) return 'Facebook';
    return null;
  } catch {
    return null;
  }
}

export function extractVideoIdFromUrl(platform: Platform, urlString: string): string {
  try {
    const parsed = new URL(urlString);
    if (platform === 'YouTube') {
      if (parsed.hostname.includes('youtu.be')) {
        return parsed.pathname.replace(/^\/+/, '').split('/')[0] || urlString;
      }
      const vParam = parsed.searchParams.get('v');
      if (vParam) return vParam;
      const shortsMatch = parsed.pathname.match(/\/shorts\/([A-Za-z0-9_-]+)/);
      if (shortsMatch) return shortsMatch[1];
    }

    if (platform === 'TikTok') {
      const ttMatch = parsed.pathname.match(/\/video\/(\d+)/);
      if (ttMatch) return `tt_${ttMatch[1]}`;
    }

    if (platform === 'Instagram') {
      const igMatch = parsed.pathname.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/);
      if (igMatch) return `ig_${igMatch[1]}`;
    }

    if (platform === 'Facebook') {
      const vParam = parsed.searchParams.get('v');
      if (vParam) return `fb_${vParam}`;
      const fbMatch = parsed.pathname.match(/\/(?:reel|videos)\/(\d+)/);
      if (fbMatch) return `fb_${fbMatch[1]}`;
    }
  } catch {
    // fallback below
  }

  // Deterministic fallback hash ID from canonical URL
  let hash = 0;
  for (let i = 0; i < urlString.length; i += 1) {
    hash = (hash * 31 + urlString.charCodeAt(i)) | 0;
  }
  return `${platform.toLowerCase().slice(0, 2)}_${Math.abs(hash)}`;
}

function extractMetaTag(html: string, nameOrProp: string): string {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
    'i'
  );
  const patternB = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`,
    'i'
  );
  const match = html.match(patternA) || html.match(patternB);
  return match ? decodeHtmlEntities(match[1]).trim() : '';
}

function makeVideoItem(partial: Partial<VideoItem> & { video_id: string; platform: Platform; url: string }): VideoItem {
  return {
    video_id: partial.video_id,
    platform: partial.platform,
    date: partial.date || formatDateYmd(null),
    url: partial.url,
    caption: partial.caption || 'Video Tanpa Judul',
    views: Number.isFinite(partial.views) ? Math.max(0, Math.round(partial.views!)) : 0,
    talent: partial.talent ?? '',
    status: partial.status ?? 'Tayang',
    isLocked: Boolean(partial.isLocked),
  };
}

export function extractYouTubeVideosFromHtml(
  html: string,
  keyword?: string,
  tagAccount?: string
): VideoItem[] {
  const results: VideoItem[] = [];
  const seen = new Set<string>();

  // Extract videoRenderer blocks from YouTube ytInitialData JSON
  const blockRegex = /"videoRenderer"\s*:\s*\{[\s\S]*?"videoId"\s*:\s*"([A-Za-z0-9_-]{6,20})"[\s\S]*?(?="videoRenderer"|"gridVideoRenderer"|"continuationItemRenderer"|$)/g;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(html)) !== null && results.length < MAX_VIDEO_RESULTS) {
    const chunk = match[0];
    const videoId = match[1];
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const titleMatch =
      chunk.match(/"title"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"([^"]+)"/) ||
      chunk.match(/"title"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
    const caption = titleMatch ? decodeHtmlEntities(titleMatch[1]) : `Video YouTube (${videoId})`;
    const descSnippetMatch = chunk.match(/"descriptionSnippet"[\s\S]{0,400}?"text"\s*:\s*"([^"]+)"/);
    const extraSearchText = descSnippetMatch ? decodeHtmlEntities(descSnippetMatch[1]) : '';
    const searchable = `${caption} ${extraSearchText}`.trim();

    if (!matchesVideoFilters(searchable, keyword, tagAccount)) continue;

    const viewMatch = chunk.match(/"viewCountText"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
    const views = viewMatch ? parseHumanCount(viewMatch[1]) : 0;

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'YouTube',
        date: formatDateYmd(null),
        url: `https://www.youtube.com/watch?v=${videoId}`,
        caption,
        views,
      })
    );
  }

  return results;
}

export function parseYouTubeWatchHtml(html: string, url: string): VideoItem {
  const videoId = extractVideoIdFromUrl('YouTube', url);
  const ogTitle = extractMetaTag(html, 'og:title') || extractMetaTag(html, 'title');
  const htmlTitleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const htmlTitle = htmlTitleMatch
    ? decodeHtmlEntities(htmlTitleMatch[1]).replace(/\s*-\s*YouTube\s*$/i, '').trim()
    : '';
  const rawDesc = extractMetaTag(html, 'og:description') || extractMetaTag(html, 'description');
  const isGenericYtDesc =
    /nikmati video dan musik|enjoy the videos and music you love/i.test(rawDesc);
  const ogDesc = isGenericYtDesc ? '' : rawDesc;

  const viewCountMatch =
    html.match(/"viewCount"\s*:\s*"(\d+)"/) ||
    html.match(/itemprop=["']interactionCount["'][^>]+content=["'](\d+)["']/i) ||
    html.match(/"views"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
  const dateMatch =
    html.match(/"publishDate"\s*:\s*"(\d{4}-\d{2}-\d{2})/) ||
    html.match(/"uploadDate"\s*:\s*"(\d{4}-\d{2}-\d{2})/);

  const caption = ogTitle || (htmlTitle && htmlTitle !== 'YouTube' ? htmlTitle : '') || ogDesc || '';
  const views = viewCountMatch ? parseHumanCount(viewCountMatch[1]) : 0;

  return makeVideoItem({
    video_id: videoId,
    platform: 'YouTube',
    date: dateMatch ? dateMatch[1] : formatDateYmd(null),
    url,
    caption: caption || `YouTube Video (${videoId})`,
    views: Number.isFinite(views) ? views : 0,
  });
}

export function extractTikTokVideosFromHtml(
  html: string,
  username: string,
  keyword?: string,
  tagAccount?: string
): VideoItem[] {
  const results: VideoItem[] = [];
  const seen = new Set<string>();
  const cleanHandle = username.replace(/^@+/, '');

  // Look for TikTok item JSON objects embedded in __UNIVERSAL_DATA_FOR_REHYDRATION__ or SIGI_STATE
  const itemRegex =
    /"id"\s*:\s*"(\d{10,25})"[\s\S]{0,1200}?"desc"\s*:\s*"((?:[^"\\]|\\.)*)"[\s\S]{0,1200}?"playCount"\s*:\s*(\d+)/g;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(html)) !== null && results.length < MAX_VIDEO_RESULTS) {
    const rawId = match[1];
    const videoId = `tt_${rawId}`;
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const caption = decodeHtmlEntities(match[2]) || `Video TikTok @${cleanHandle}`;
    const snippet = html.slice(Math.max(0, match.index - 400), match.index + 800);
    const mentionMatches = Array.from(snippet.matchAll(/"uniqueId"\s*:\s*"([^"]+)"/g))
      .map((m) => `@${m[1].replace(/^@+/, '')}`)
      .join(' ');
    const searchable = `${caption} ${mentionMatches}`.trim();
    if (!matchesVideoFilters(searchable, keyword, tagAccount)) continue;

    const views = parseInt(match[3], 10) || 0;
    const createMatch = snippet.match(/"createTime"\s*:\s*"?(\d{9,12})"?/);
    const date = createMatch ? formatDateYmd(parseInt(createMatch[1], 10)) : formatDateYmd(null);

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'TikTok',
        date,
        url: `https://www.tiktok.com/@${cleanHandle}/video/${rawId}`,
        caption,
        views,
      })
    );
  }

  return results;
}

export function parseTikTokVideoHtml(html: string, url: string): VideoItem {
  const videoId = extractVideoIdFromUrl('TikTok', url);
  const ogDesc = extractMetaTag(html, 'og:description');
  const ogTitle = extractMetaTag(html, 'og:title');

  const descMatch = html.match(/"desc"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const playCountMatch = html.match(/"playCount"\s*:\s*(\d+)/);
  const createMatch = html.match(/"createTime"\s*:\s*"?(\d{9,12})"?/);

  const caption =
    (descMatch ? decodeHtmlEntities(descMatch[1]) : '') ||
    ogDesc ||
    ogTitle ||
    `Video TikTok (${videoId})`;
  const views = playCountMatch
    ? parseInt(playCountMatch[1], 10)
    : parseHumanCount(ogDesc);

  return makeVideoItem({
    video_id: videoId,
    platform: 'TikTok',
    date: createMatch ? formatDateYmd(parseInt(createMatch[1], 10)) : formatDateYmd(null),
    url,
    caption,
    views,
  });
}

export function extractInstagramVideosFromHtml(
  html: string,
  username: string,
  keyword?: string,
  tagAccount?: string
): VideoItem[] {
  const results: VideoItem[] = [];
  const seen = new Set<string>();
  const cleanHandle = username.replace(/^@+/, '');

  const shortcodeRegex =
    /"shortcode"\s*:\s*"([A-Za-z0-9_-]{5,20})"[\s\S]{0,1500}?(?:"video_view_count"|"play_count")\s*:\s*(\d+)/g;
  let match: RegExpExecArray | null;

  while ((match = shortcodeRegex.exec(html)) !== null && results.length < MAX_VIDEO_RESULTS) {
    const shortcode = match[1];
    const videoId = `ig_${shortcode}`;
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const snippet = html.slice(match.index, match.index + 1600);
    const captionMatch = snippet.match(/"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const caption = captionMatch
      ? decodeHtmlEntities(captionMatch[1])
      : `Reels Instagram @${cleanHandle}`;
    const taggedMatches = Array.from(snippet.matchAll(/"username"\s*:\s*"([^"]+)"/g))
      .map((m) => `@${m[1].replace(/^@+/, '')}`)
      .join(' ');
    const searchable = `${caption} ${taggedMatches}`.trim();

    if (!matchesVideoFilters(searchable, keyword, tagAccount)) continue;

    const views = parseInt(match[2], 10) || 0;
    const tsMatch = snippet.match(/"taken_at_timestamp"\s*:\s*(\d{9,12})/);
    const date = tsMatch ? formatDateYmd(parseInt(tsMatch[1], 10)) : formatDateYmd(null);

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'Instagram',
        date,
        url: `https://www.instagram.com/reel/${shortcode}/`,
        caption,
        views,
      })
    );
  }

  return results;
}

export function parseInstagramVideoHtml(html: string, url: string): VideoItem {
  const videoId = extractVideoIdFromUrl('Instagram', url);
  const ogDesc = extractMetaTag(html, 'og:description');
  const ogTitle = extractMetaTag(html, 'og:title');

  const viewMatch =
    html.match(/"(?:video_view_count|play_count)"\s*:\s*(\d+)/) ||
    ogDesc.match(/([\d.,]+\s*[kmjtrb]*)\s*(?:views|tayangan|ditonton|plays)/i);

  let views = 0;
  if (viewMatch) {
    views = parseHumanCount(viewMatch[1]);
  }

  const caption = ogDesc || ogTitle || `Reels Instagram (${videoId})`;
  return makeVideoItem({
    video_id: videoId,
    platform: 'Instagram',
    date: formatDateYmd(null),
    url,
    caption,
    views,
  });
}

export function extractFacebookVideosFromHtml(
  html: string,
  username: string,
  keyword?: string,
  tagAccount?: string
): VideoItem[] {
  const results: VideoItem[] = [];
  const seen = new Set<string>();
  const cleanHandle = username.replace(/^@+/, '');

  const fbRegex =
    /"video_id"\s*:\s*"(\d{8,22})"[\s\S]{0,1200}?"play_count"\s*:\s*(\d+)/g;
  let match: RegExpExecArray | null;

  while ((match = fbRegex.exec(html)) !== null && results.length < MAX_VIDEO_RESULTS) {
    const rawId = match[1];
    const videoId = `fb_${rawId}`;
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const snippet = html.slice(Math.max(0, match.index - 400), match.index + 1200);
    const titleMatch = snippet.match(/"(?:name|title|message)"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const caption = titleMatch
      ? decodeHtmlEntities(titleMatch[1])
      : `Video Facebook ${cleanHandle}`;
    const mentionMatches = Array.from(snippet.matchAll(/"(?:name|username|id)"\s*:\s*"([^"]+)"/g))
      .map((m) => `@${m[1].replace(/^@+/, '')}`)
      .join(' ');
    const searchable = `${caption} ${mentionMatches}`.trim();

    if (!matchesVideoFilters(searchable, keyword, tagAccount)) continue;

    const views = parseInt(match[2], 10) || 0;
    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'Facebook',
        date: formatDateYmd(null),
        url: `https://www.facebook.com/watch/?v=${rawId}`,
        caption,
        views,
      })
    );
  }

  return results;
}

export function parseFacebookVideoHtml(html: string, url: string): VideoItem {
  const videoId = extractVideoIdFromUrl('Facebook', url);
  const ogDesc = extractMetaTag(html, 'og:description');
  const ogTitle = extractMetaTag(html, 'og:title');

  const viewMatch =
    html.match(/"(?:play_count|video_view_count|viewCount)"\s*:\s*(\d+)/) ||
    ogTitle.match(/([\d.,]+\s*[kmjtrb]*)\s*(?:views|tayangan|ditonton)/i) ||
    ogDesc.match(/([\d.,]+\s*[kmjtrb]*)\s*(?:views|tayangan|ditonton)/i);

  const views = viewMatch ? parseHumanCount(viewMatch[1]) : 0;
  const caption = ogDesc || ogTitle || `Video Facebook (${videoId})`;

  return makeVideoItem({
    video_id: videoId,
    platform: 'Facebook',
    date: formatDateYmd(null),
    url,
    caption,
    views,
  });
}
