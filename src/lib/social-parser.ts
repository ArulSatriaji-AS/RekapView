import {
  MAX_TIKTOK_VIDEO_RESULTS,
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
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002D/gi, '-')
    .replace(/\\-/g, '-');
}

export function extractScriptJsonById(
  html: string,
  scriptId: string
): Record<string, unknown> | null {
  if (!html || !scriptId) return null;
  const escapedId = scriptId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(
    `<script[^>]+id=["']${escapedId}["'][^>]*>([\\s\\S]*?)<\\/script>`,
    'i'
  );
  const match = html.match(regex);
  if (!match || !match[1]) return null;
  try {
    const parsed = JSON.parse(match[1].trim());
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function extractTikTokBioFromHtml(html: string): string {
  if (!html) return '';
  const parts: string[] = [];

  const metaDesc = extractMetaTag(html, 'description');
  if (metaDesc) parts.push(metaDesc);

  const ogDesc = extractMetaTag(html, 'og:description');
  if (ogDesc) parts.push(ogDesc);

  const universalData = extractScriptJsonById(
    html,
    '__UNIVERSAL_DATA_FOR_REHYDRATION__'
  );
  if (universalData) {
    const scope = (universalData.__DEFAULT_SCOPE__ ?? universalData) as Record<
      string,
      unknown
    >;
    const userDetail = scope['webapp.user-detail'] as Record<string, unknown> | undefined;
    const userInfo = userDetail?.userInfo as Record<string, unknown> | undefined;
    const userObj = userInfo?.user as Record<string, unknown> | undefined;
    if (typeof userObj?.signature === 'string' && userObj.signature.trim()) {
      parts.push(userObj.signature.trim());
    }
  }

  const sigMatch = html.match(/"signature"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (sigMatch && sigMatch[1]) {
    parts.push(decodeHtmlEntities(sigMatch[1]));
  }

  return parts.join('\n').trim();
}

export function isTikTokBlockedHtml(html: string, status: number): boolean {
  if (status === 403 || status === 429) return true;
  if (!html || html.trim().length < 400) return true;
  const lower = html.toLowerCase();
  if (
    (lower.includes('captcha') || lower.includes('verify-center')) &&
    !html.includes('webapp.user-detail') &&
    !extractMetaTag(html, 'description')
  ) {
    return true;
  }
  const hasUniversalUser = Boolean(
    extractScriptJsonById(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__')
  );
  const hasMetaDesc = Boolean(
    extractMetaTag(html, 'description') || extractMetaTag(html, 'og:description')
  );
  return !hasUniversalUser && !hasMetaDesc && !lower.includes('tiktok');
}

export function doesTikTokOembedMatchUsername(
  oembed: { author_unique_id?: string; author_url?: string },
  registeredUsername: string
): boolean {
  const targetHandle = registeredUsername.trim().replace(/^@+/, '').toLowerCase();
  if (!targetHandle) return false;

  const uniqueId = (oembed.author_unique_id ?? '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  if (uniqueId && uniqueId === targetHandle) {
    return true;
  }

  if (oembed.author_url) {
    try {
      const parsed = new URL(oembed.author_url);
      const firstSeg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      const urlHandle = firstSeg.replace(/^@+/, '').toLowerCase();
      if (urlHandle && urlHandle === targetHandle) {
        return true;
      }
    } catch {
      // ignore invalid author_url
    }
  }

  return false;
}

export function checkBioContainsCode(html: string, code: string): boolean {
  if (!html || !code) return false;
  const normalizedCode = code.trim().toUpperCase();
  const decoded = decodeHtmlEntities(html).toUpperCase();
  if (decoded.includes(normalizedCode)) return true;

  const tikTokBio = extractTikTokBioFromHtml(html);
  if (tikTokBio && decodeHtmlEntities(tikTokBio).toUpperCase().includes(normalizedCode)) {
    return true;
  }
  return false;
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

interface TikTokRawItem {
  id?: string | number;
  desc?: string;
  createTime?: string | number;
  author?: { uniqueId?: string } | string;
  stats?: { playCount?: number | string };
  statsV2?: { playCount?: number | string };
  textExtra?: Array<{ hashtagName?: string; userUniqueId?: string }>;
}

function collectTikTokItemsFromJson(node: unknown, out: TikTokRawItem[], depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 10) return;

  if (Array.isArray(node)) {
    for (const entry of node) {
      collectTikTokItemsFromJson(entry, out, depth + 1);
    }
    return;
  }

  const obj = node as Record<string, unknown>;
  if (
    (typeof obj.id === 'string' || typeof obj.id === 'number') &&
    typeof obj.desc === 'string' &&
    (obj.stats !== undefined || obj.statsV2 !== undefined)
  ) {
    out.push(obj as unknown as TikTokRawItem);
    return;
  }

  for (const key of Object.keys(obj)) {
    collectTikTokItemsFromJson(obj[key], out, depth + 1);
  }
}

function buildTikTokSearchableText(item: TikTokRawItem, caption: string): string {
  const extraTokens: string[] = [];
  if (Array.isArray(item.textExtra)) {
    for (const extra of item.textExtra) {
      if (extra?.hashtagName) extraTokens.push(`#${extra.hashtagName.replace(/^#+/, '')}`);
      if (extra?.userUniqueId) extraTokens.push(`@${extra.userUniqueId.replace(/^@+/, '')}`);
    }
  }
  return `${caption} ${extraTokens.join(' ')}`.trim();
}

export function extractTikTokVideosFromHtml(
  html: string,
  username: string,
  keyword?: string,
  tagAccount?: string,
  maxResults: number = MAX_VIDEO_RESULTS
): VideoItem[] {
  const cap = Math.max(1, Math.min(MAX_TIKTOK_VIDEO_RESULTS, maxResults));
  const results: VideoItem[] = [];
  const seen = new Set<string>();
  const cleanHandle = username.replace(/^@+/, '');

  // 1. Structured JSON parsing from __UNIVERSAL_DATA_FOR_REHYDRATION__ and SIGI_STATE
  const rawItems: TikTokRawItem[] = [];
  const universalData = extractScriptJsonById(
    html,
    '__UNIVERSAL_DATA_FOR_REHYDRATION__'
  );
  if (universalData) {
    const scope = (universalData.__DEFAULT_SCOPE__ ?? universalData) as Record<
      string,
      unknown
    >;
    const userDetail = scope['webapp.user-detail'] as Record<string, unknown> | undefined;
    if (userDetail) {
      collectTikTokItemsFromJson(
        userDetail.itemList ?? userDetail.ItemList ?? userDetail,
        rawItems
      );
    } else {
      collectTikTokItemsFromJson(scope, rawItems);
    }
  }

  const sigiState = extractScriptJsonById(html, 'SIGI_STATE');
  if (sigiState) {
    const itemModule = sigiState.ItemModule as Record<string, TikTokRawItem> | undefined;
    if (itemModule && typeof itemModule === 'object') {
      for (const item of Object.values(itemModule)) {
        if (item && typeof item === 'object') rawItems.push(item);
      }
    }
    if (sigiState.ItemList) {
      collectTikTokItemsFromJson(sigiState.ItemList, rawItems);
    }
  }

  for (const item of rawItems) {
    if (results.length >= cap) break;
    const rawId = String(item.id ?? '').trim();
    if (!/^\d{8,25}$/.test(rawId)) continue;

    const videoId = `tt_${rawId}`;
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const authorHandle =
      typeof item.author === 'object' && item.author?.uniqueId
        ? item.author.uniqueId.replace(/^@+/, '')
        : typeof item.author === 'string' && item.author.trim()
        ? item.author.replace(/^@+/, '')
        : cleanHandle;

    const caption = decodeHtmlEntities(item.desc ?? '') || `Video TikTok @${authorHandle}`;
    const searchable = buildTikTokSearchableText(item, caption);
    if (!matchesVideoFilters(searchable, keyword, tagAccount)) continue;

    const rawPlayCount = item.stats?.playCount ?? item.statsV2?.playCount ?? 0;
    const views =
      typeof rawPlayCount === 'number'
        ? Math.max(0, Math.round(rawPlayCount))
        : parseInt(String(rawPlayCount), 10) || 0;
    const createTs =
      typeof item.createTime === 'number'
        ? item.createTime
        : parseInt(String(item.createTime ?? ''), 10);
    const date = Number.isFinite(createTs) && createTs > 0
      ? formatDateYmd(createTs)
      : formatDateYmd(null);

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'TikTok',
        date,
        url: `https://www.tiktok.com/@${authorHandle}/video/${rawId}`,
        caption,
        views,
      })
    );
  }

  if (results.length > 0) {
    return results.slice(0, cap);
  }

  // 2. Fallback regex scan for partial HTML snippets
  const itemRegex =
    /"id"\s*:\s*"(\d{10,25})"[\s\S]{0,1200}?"desc"\s*:\s*"((?:[^"\\]|\\.)*)"[\s\S]{0,1200}?"playCount"\s*:\s*"?(\d+)"?/g;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(html)) !== null && results.length < cap) {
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
  let canonicalUrl = url;
  let videoId = extractVideoIdFromUrl('TikTok', url);
  const ogDesc = extractMetaTag(html, 'og:description');
  const ogTitle = extractMetaTag(html, 'og:title');

  // Prefer structured JSON from __UNIVERSAL_DATA_FOR_REHYDRATION__ or SIGI_STATE
  let structuredItem: TikTokRawItem | null = null;
  const universalData = extractScriptJsonById(
    html,
    '__UNIVERSAL_DATA_FOR_REHYDRATION__'
  );
  if (universalData) {
    const scope = (universalData.__DEFAULT_SCOPE__ ?? universalData) as Record<
      string,
      unknown
    >;
    const videoDetail = scope['webapp.video-detail'] as Record<string, unknown> | undefined;
    const itemInfo = videoDetail?.itemInfo as Record<string, unknown> | undefined;
    const itemStruct = itemInfo?.itemStruct as TikTokRawItem | undefined;
    if (itemStruct && typeof itemStruct === 'object') {
      structuredItem = itemStruct;
    }
  }

  if (!structuredItem) {
    const sigiState = extractScriptJsonById(html, 'SIGI_STATE');
    const itemModule = sigiState?.ItemModule as Record<string, TikTokRawItem> | undefined;
    if (itemModule && typeof itemModule === 'object') {
      const first = Object.values(itemModule)[0];
      if (first && typeof first === 'object') {
        structuredItem = first;
      }
    }
  }

  if (structuredItem) {
    const rawId = String(structuredItem.id ?? '').trim();
    if (/^\d{8,25}$/.test(rawId)) {
      videoId = `tt_${rawId}`;
      const authorHandle =
        typeof structuredItem.author === 'object' && structuredItem.author?.uniqueId
          ? structuredItem.author.uniqueId.replace(/^@+/, '')
          : typeof structuredItem.author === 'string' && structuredItem.author.trim()
          ? structuredItem.author.replace(/^@+/, '')
          : '';
      if (authorHandle) {
        canonicalUrl = `https://www.tiktok.com/@${authorHandle}/video/${rawId}`;
      }
    }

    const baseCaption = decodeHtmlEntities(structuredItem.desc ?? '').trim();
    const fullCaption = buildTikTokSearchableText(structuredItem, baseCaption);
    const caption = fullCaption || baseCaption || ogDesc || ogTitle || `Video TikTok (${videoId})`;
    const rawPlayCount =
      structuredItem.stats?.playCount ?? structuredItem.statsV2?.playCount ?? 0;
    const views =
      typeof rawPlayCount === 'number'
        ? Math.max(0, Math.round(rawPlayCount))
        : parseInt(String(rawPlayCount), 10) || parseHumanCount(ogDesc);
    const createTs =
      typeof structuredItem.createTime === 'number'
        ? structuredItem.createTime
        : parseInt(String(structuredItem.createTime ?? ''), 10);

    return makeVideoItem({
      video_id: videoId,
      platform: 'TikTok',
      date:
        Number.isFinite(createTs) && createTs > 0
          ? formatDateYmd(createTs)
          : formatDateYmd(null),
      url: canonicalUrl,
      caption,
      views,
    });
  }

  const descMatch = html.match(/"desc"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const playCountMatch = html.match(/"playCount"\s*:\s*"?(\d+)"?/);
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
    url: canonicalUrl,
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
    html.match(/"(?:video_view_count|play_count|view_count)"\s*:\s*(\d+)/) ||
    ogDesc.match(/([\d.,]+\s*[kmjtrb]*)\s*(?:views|tayangan|ditonton|plays)/i);

  let views = 0;
  if (viewMatch) {
    views = parseHumanCount(viewMatch[1]);
  }

  const tsMatch =
    html.match(/"(?:taken_at_timestamp|taken_at)"\s*:\s*(\d{9,12})/) ||
    html.match(/"(?:uploadDate|datePublished)"\s*:\s*"(\d{4}-\d{2}-\d{2})/);
  const date = tsMatch
    ? /^\d{4}-\d{2}-\d{2}$/.test(tsMatch[1])
      ? tsMatch[1]
      : formatDateYmd(parseInt(tsMatch[1], 10))
    : formatDateYmd(null);

  const caption = ogDesc || ogTitle || `Reels Instagram (${videoId})`;
  return makeVideoItem({
    video_id: videoId,
    platform: 'Instagram',
    date,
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

  const tsMatch =
    html.match(/"(?:publish_time|creation_time)"\s*:\s*(\d{9,12})/) ||
    html.match(/"(?:uploadDate|datePublished)"\s*:\s*"(\d{4}-\d{2}-\d{2})/);
  const date = tsMatch
    ? /^\d{4}-\d{2}-\d{2}$/.test(tsMatch[1])
      ? tsMatch[1]
      : formatDateYmd(parseInt(tsMatch[1], 10))
    : formatDateYmd(null);

  const views = viewMatch ? parseHumanCount(viewMatch[1]) : 0;
  const caption = ogDesc || ogTitle || `Video Facebook (${videoId})`;

  return makeVideoItem({
    video_id: videoId,
    platform: 'Facebook',
    date,
    url,
    caption,
    views,
  });
}

export interface TikWmTextExtraItem {
  hashtag_name?: string;
  hashtagName?: string;
  user_unique_id?: string;
  userUniqueId?: string;
  user_id?: string;
}

export interface TikWmVideoRecord {
  video_id?: string | number;
  aweme_id?: string | number;
  id?: string | number;
  title?: string;
  desc?: string;
  create_time?: number | string;
  play_count?: number | string;
  author?: {
    unique_id?: string;
    nickname?: string;
    sec_uid?: string;
  };
  text_extra?: TikWmTextExtraItem[];
  textExtra?: TikWmTextExtraItem[];
  hashtags?: string[];
}

export function buildTikWmSearchableText(post: TikWmVideoRecord): string {
  const baseCaption = decodeHtmlEntities(String(post.title ?? post.desc ?? '')).trim();
  const extraParts: string[] = [];

  const extras = [
    ...(Array.isArray(post.text_extra) ? post.text_extra : []),
    ...(Array.isArray(post.textExtra) ? post.textExtra : []),
  ];

  for (const extra of extras) {
    if (!extra || typeof extra !== 'object') continue;
    const tag = (extra.hashtag_name ?? extra.hashtagName ?? '').trim().replace(/^#+/, '');
    if (tag) {
      extraParts.push(`#${tag}`);
    }
    const uid = (extra.user_unique_id ?? extra.userUniqueId ?? '').trim().replace(/^@+/, '');
    if (uid) {
      extraParts.push(`@${uid}`);
      extraParts.push(uid);
    }
  }

  if (Array.isArray(post.hashtags)) {
    for (const h of post.hashtags) {
      if (typeof h === 'string' && h.trim()) {
        extraParts.push(`#${h.trim().replace(/^#+/, '')}`);
      }
    }
  }

  return [baseCaption, ...extraParts].filter(Boolean).join(' ').trim().toLowerCase();
}

export function filterTikWmPostsByAuthor(
  posts: TikWmVideoRecord[],
  username: string
): TikWmVideoRecord[] {
  if (!Array.isArray(posts) || posts.length === 0) return [];
  const targetHandle = username.trim().replace(/^@+/, '').toLowerCase();
  if (!targetHandle) return [];

  return posts.filter((item) => {
    const authorHandle = (item?.author?.unique_id ?? '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    return authorHandle === targetHandle;
  });
}

export function mapTikWmPostsToVideos(
  posts: TikWmVideoRecord[],
  username: string,
  keyword?: string,
  tagAccount?: string,
  maxResults: number = MAX_VIDEO_RESULTS
): VideoItem[] {
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const cap = Math.max(1, Math.min(MAX_TIKTOK_VIDEO_RESULTS, maxResults));
  const cleanHandle = username.trim().replace(/^@+/, '');
  const seen = new Set<string>();
  const results: VideoItem[] = [];

  for (const post of posts) {
    if (results.length >= cap) break;
    if (!post || typeof post !== 'object') continue;

    const rawId = String(post.video_id ?? post.aweme_id ?? post.id ?? '').trim();
    if (!rawId) continue;

    const videoId = rawId.startsWith('tt_') ? rawId : `tt_${rawId}`;
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const authorHandle =
      post.author?.unique_id?.trim().replace(/^@+/, '') || cleanHandle;
    const rawCaption = post.title ?? post.desc ?? '';
    const caption =
      decodeHtmlEntities(String(rawCaption)).trim() ||
      (authorHandle ? `Video TikTok @${authorHandle}` : `Video TikTok (${videoId})`);

    const searchableText = buildTikWmSearchableText(post) || caption.toLowerCase();
    if (!matchesVideoFilters(searchableText, keyword, tagAccount)) continue;

    const createTs =
      typeof post.create_time === 'number'
        ? post.create_time
        : parseInt(String(post.create_time ?? ''), 10);
    const date =
      Number.isFinite(createTs) && createTs > 0
        ? formatDateYmd(createTs)
        : formatDateYmd(null);

    const views =
      typeof post.play_count === 'number'
        ? Math.max(0, Math.round(post.play_count))
        : parseHumanCount(String(post.play_count ?? '0'));

    const canonicalRawId = rawId.replace(/^tt_/, '');
    const url = authorHandle
      ? `https://www.tiktok.com/@${authorHandle}/video/${canonicalRawId}`
      : `https://www.tiktok.com/video/${canonicalRawId}`;

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'TikTok',
        date,
        url,
        caption,
        views,
      })
    );
  }

  return results;
}

export function extractTikWmClientResults(
  payload: unknown,
  username: string,
  keyword?: string,
  tagAccount?: string
): {
  rawCount: number;
  allVideos: VideoItem[];
  matchedVideos: VideoItem[];
} {
  if (!payload || typeof payload !== 'object') {
    return { rawCount: 0, allVideos: [], matchedVideos: [] };
  }

  const obj = payload as {
    data?: { videos?: TikWmVideoRecord[] } | TikWmVideoRecord[];
  };
  const rawPosts = Array.isArray(obj.data)
    ? obj.data
    : Array.isArray(obj.data?.videos)
    ? obj.data.videos
    : [];

  if (rawPosts.length === 0) {
    return { rawCount: 0, allVideos: [], matchedVideos: [] };
  }

  const allVideos = mapTikWmPostsToVideos(rawPosts, username).slice(
    0,
    MAX_VIDEO_RESULTS
  );
  const hasFilter = Boolean(keyword?.trim() || tagAccount?.trim());
  const matchedVideos = hasFilter
    ? mapTikWmPostsToVideos(rawPosts, username, keyword, tagAccount).slice(
        0,
        MAX_VIDEO_RESULTS
      )
    : allVideos;

  return {
    rawCount: allVideos.length,
    allVideos,
    matchedVideos,
  };
}

export interface TikTokApiDlUserPostRecord {
  id?: string | number;
  desc?: string;
  createTime?: number | string;
  stats?: {
    playCount?: number | string;
  };
  author?: {
    username?: string;
  };
  textExtra?: TikWmTextExtraItem[];
  text_extra?: TikWmTextExtraItem[];
}

export function mapTikTokApiDlPostsToVideos(
  posts: TikTokApiDlUserPostRecord[],
  username: string,
  keyword?: string,
  tagAccount?: string,
  maxResults: number = MAX_VIDEO_RESULTS
): VideoItem[] {
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const cap = Math.max(1, Math.min(MAX_TIKTOK_VIDEO_RESULTS, maxResults));
  const cleanHandle = username.trim().replace(/^@+/, '');
  const seen = new Set<string>();
  const results: VideoItem[] = [];

  for (const post of posts) {
    if (results.length >= cap) break;
    if (!post || typeof post !== 'object') continue;

    const rawId = String(post.id ?? '').trim();
    if (!rawId) continue;

    const videoId = rawId.startsWith('tt_') ? rawId : `tt_${rawId}`;
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const authorHandle =
      post.author?.username?.trim().replace(/^@+/, '') || cleanHandle;
    const caption =
      decodeHtmlEntities(String(post.desc ?? '')).trim() ||
      (authorHandle ? `Video TikTok @${authorHandle}` : `Video TikTok (${videoId})`);

    const searchableText = buildTikWmSearchableText({
      title: caption,
      text_extra: post.text_extra,
      textExtra: post.textExtra,
    });
    if (!matchesVideoFilters(searchableText || caption.toLowerCase(), keyword, tagAccount)) {
      continue;
    }

    const createTs =
      typeof post.createTime === 'number'
        ? post.createTime
        : parseInt(String(post.createTime ?? ''), 10);
    const date =
      Number.isFinite(createTs) && createTs > 0
        ? formatDateYmd(createTs)
        : formatDateYmd(null);

    const views =
      typeof post.stats?.playCount === 'number'
        ? Math.max(0, Math.round(post.stats.playCount))
        : parseHumanCount(String(post.stats?.playCount ?? '0'));

    const canonicalRawId = rawId.replace(/^tt_/, '');
    const url = authorHandle
      ? `https://www.tiktok.com/@${authorHandle}/video/${canonicalRawId}`
      : `https://www.tiktok.com/video/${canonicalRawId}`;

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'TikTok',
        date,
        url,
        caption,
        views,
      })
    );
  }

  return results;
}

export interface TikTokApiDlSingleContent {
  id?: string;
  createTime?: number | string;
  desc?: string;
  author?: {
    url?: string;
    nickname?: string;
    uniqueId?: string;
  };
  statistics?: {
    playCount?: number | string;
  };
  hashtag?: string[];
}

export interface ExtractedVideoCandidate {
  video: VideoItem;
  searchableText: string;
  hasKnownCaption?: boolean;
  hasKnownDate?: boolean;
}

export function mapTikTokApiDlSingleToCandidate(
  content: TikTokApiDlSingleContent,
  fallbackUrl: string
): ExtractedVideoCandidate | null {
  if (!content || typeof content !== 'object') return null;

  const rawId = String(content.id ?? '').trim();
  const videoId = rawId
    ? rawId.startsWith('tt_')
      ? rawId
      : `tt_${rawId}`
    : extractVideoIdFromUrl('TikTok', fallbackUrl);

  let authorHandle = (content.author?.uniqueId ?? '').trim().replace(/^@+/, '');
  if (!authorHandle && content.author?.url) {
    try {
      const firstSeg =
        new URL(content.author.url).pathname.split('/').filter(Boolean)[0] ?? '';
      authorHandle = firstSeg.replace(/^@+/, '');
    } catch {
      // ignore invalid author url
    }
  }

  const canonicalRawId = rawId.replace(/^tt_/, '');
  const canonicalUrl =
    authorHandle && canonicalRawId
      ? `https://www.tiktok.com/@${authorHandle}/video/${canonicalRawId}`
      : fallbackUrl;

  const baseCaption = decodeHtmlEntities(String(content.desc ?? '')).trim();
  const hashtagsText = Array.isArray(content.hashtag)
    ? content.hashtag
        .filter((h) => typeof h === 'string' && h.trim().length > 0)
        .map((h) => `#${h.replace(/^#+/, '')}`)
        .join(' ')
    : '';
  const searchableText = [baseCaption, hashtagsText].filter(Boolean).join(' ').trim();

  const createTs =
    typeof content.createTime === 'number'
      ? content.createTime
      : parseInt(String(content.createTime ?? ''), 10);
  const hasKnownDate = Number.isFinite(createTs) && createTs > 0;
  const date = hasKnownDate ? formatDateYmd(createTs) : formatDateYmd(null);

  const views =
    typeof content.statistics?.playCount === 'number'
      ? Math.max(0, Math.round(content.statistics.playCount))
      : parseHumanCount(String(content.statistics?.playCount ?? '0'));

  const hasKnownCaption = baseCaption.length > 0;
  const caption = baseCaption || `Video TikTok (${videoId})`;

  return {
    video: makeVideoItem({
      video_id: videoId,
      platform: 'TikTok',
      date,
      url: canonicalUrl,
      caption,
      views,
    }),
    searchableText: searchableText || caption,
    hasKnownCaption,
    hasKnownDate,
  };
}

export function mergeExtractedCandidates(
  candidates: Array<ExtractedVideoCandidate | null | undefined>,
  platform: Platform,
  fallbackUrl: string
): ExtractedVideoCandidate {
  const valid = candidates.filter((c): c is ExtractedVideoCandidate => Boolean(c));
  if (valid.length === 0) {
    const fallbackId = extractVideoIdFromUrl(platform, fallbackUrl);
    return {
      video: makeVideoItem({
        video_id: fallbackId,
        platform,
        date: formatDateYmd(null),
        url: fallbackUrl,
        caption: `Video ${platform} (${fallbackId})`,
        views: 0,
      }),
      searchableText: '',
      hasKnownCaption: false,
      hasKnownDate: false,
    };
  }

  let bestVideoId = valid[0].video.video_id;
  let bestUrl = valid[0].video.url;
  let bestCaption = valid[0].video.caption;
  let hasKnownCaption = Boolean(valid[0].hasKnownCaption);
  let bestDate = valid[0].video.date;
  let hasKnownDate = Boolean(valid[0].hasKnownDate);
  let bestViews = valid[0].video.views;
  const searchableParts = new Set<string>();

  for (const item of valid) {
    if (item.searchableText?.trim()) {
      searchableParts.add(item.searchableText.trim());
    }
    if (item.video.views > bestViews) {
      bestViews = item.video.views;
    }
    if (!hasKnownCaption && item.hasKnownCaption && item.video.caption) {
      bestCaption = item.video.caption;
      hasKnownCaption = true;
    } else if (
      item.hasKnownCaption &&
      item.video.caption.length > bestCaption.length
    ) {
      bestCaption = item.video.caption;
    }
    if (!hasKnownDate && item.hasKnownDate && item.video.date) {
      bestDate = item.video.date;
      hasKnownDate = true;
    }
    if (
      item.video.url.includes('/video/') &&
      !bestUrl.includes('/video/')
    ) {
      bestUrl = item.video.url;
      bestVideoId = item.video.video_id;
    }
  }

  const combinedSearchable = Array.from(searchableParts).join(' ').trim() || bestCaption;

  return {
    video: makeVideoItem({
      video_id: bestVideoId,
      platform,
      date: bestDate,
      url: bestUrl,
      caption: bestCaption,
      views: bestViews,
    }),
    searchableText: combinedSearchable,
    hasKnownCaption,
    hasKnownDate,
  };
}

export function extractTikTokVideoUrlsFromDuckDuckGoHtml(
  html: string,
  username: string,
  maxCount: number = MAX_VIDEO_RESULTS
): string[] {
  if (!html || !username) return [];
  const cleanHandle = username.trim().replace(/^@+/, '').toLowerCase();
  if (!cleanHandle) return [];

  const escapedHandle = cleanHandle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const videoRegex = new RegExp(
    `https?://(?:www\\.|m\\.)?tiktok\\.com/@${escapedHandle}/video/(\\d+)`,
    'gi'
  );

  // DuckDuckGo wraps result links inside uddg=<url-encoded-target> query params as well as direct snippets
  const sources: string[] = [decodeHtmlEntities(html)];
  const uddgMatches = html.match(/uddg=([^&"'\s<>]+)/gi) ?? [];
  for (const param of uddgMatches) {
    const encoded = param.slice(5);
    try {
      sources.push(decodeURIComponent(encoded));
    } catch {
      // ignore malformed percent encoding
    }
  }

  const seenVideoIds = new Set<string>();
  const urls: string[] = [];

  for (const text of sources) {
    videoRegex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = videoRegex.exec(text)) !== null) {
      const videoId = match[1];
      if (!videoId || seenVideoIds.has(videoId)) continue;
      seenVideoIds.add(videoId);
      urls.push(`https://www.tiktok.com/@${cleanHandle}/video/${videoId}`);
      if (urls.length >= maxCount) {
        return urls;
      }
    }
  }

  return urls;
}

export interface ApifyTikTokDatasetItem {
  id?: string | number;
  webVideoUrl?: string;
  url?: string;
  text?: string;
  desc?: string;
  title?: string;
  createTime?: number | string;
  createTimeISO?: string;
  playCount?: number | string;
  views?: number | string;
  authorMeta?: { name?: string; uniqueId?: string };
  author?: { uniqueId?: string; name?: string };
  stats?: { playCount?: number | string };
  videoMeta?: { playCount?: number | string };
  hashtags?: Array<{ name?: string } | string>;
  mentions?: string[];
}

export function mapApifyTikTokItemsToVideos(
  items: ApifyTikTokDatasetItem[],
  username: string,
  keyword?: string,
  tagAccount?: string,
  maxResults: number = MAX_TIKTOK_VIDEO_RESULTS
): VideoItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const cap = Math.max(1, Math.min(MAX_TIKTOK_VIDEO_RESULTS, maxResults));
  const cleanHandle = username.trim().replace(/^@+/, '');
  const seen = new Set<string>();
  const results: VideoItem[] = [];

  for (const item of items) {
    if (results.length >= cap) break;
    if (!item || typeof item !== 'object') continue;

    const rawUrl = String(item.webVideoUrl ?? item.url ?? '').trim();
    const rawId = String(item.id ?? '').trim();
    const videoId = rawId
      ? rawId.startsWith('tt_')
        ? rawId
        : `tt_${rawId}`
      : rawUrl
      ? extractVideoIdFromUrl('TikTok', rawUrl)
      : '';

    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    const authorHandle =
      (item.authorMeta?.name ?? item.authorMeta?.uniqueId ?? item.author?.uniqueId ?? cleanHandle)
        .trim()
        .replace(/^@+/, '') || cleanHandle;

    const rawNumericId = videoId.replace(/^tt_/, '');
    const canonicalUrl =
      rawUrl && /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : authorHandle && /^\d+$/.test(rawNumericId)
        ? `https://www.tiktok.com/@${authorHandle}/video/${rawNumericId}`
        : `https://www.tiktok.com/video/${rawNumericId}`;

    const baseCaption = decodeHtmlEntities(
      String(item.text ?? item.desc ?? item.title ?? '')
    ).trim();

    const extraTokens: string[] = [];
    if (Array.isArray(item.hashtags)) {
      for (const h of item.hashtags) {
        const tag = typeof h === 'string' ? h : h?.name ?? '';
        if (tag.trim()) extraTokens.push(`#${tag.trim().replace(/^#+/, '')}`);
      }
    }
    if (Array.isArray(item.mentions)) {
      for (const m of item.mentions) {
        if (typeof m === 'string' && m.trim()) {
          extraTokens.push(`@${m.trim().replace(/^@+/, '')}`);
        }
      }
    }

    const caption = baseCaption || `Video TikTok @${authorHandle}`;
    const searchableText = [caption, ...extraTokens].filter(Boolean).join(' ').trim();
    if (!matchesVideoFilters(searchableText, keyword, tagAccount)) continue;

    const rawPlay =
      item.playCount ??
      item.stats?.playCount ??
      item.videoMeta?.playCount ??
      item.views ??
      0;
    const views =
      typeof rawPlay === 'number'
        ? Math.max(0, Math.round(rawPlay))
        : parseHumanCount(String(rawPlay));

    let date = formatDateYmd(null);
    if (item.createTimeISO) {
      date = formatDateYmd(item.createTimeISO);
    } else if (item.createTime !== undefined && item.createTime !== null) {
      const ts =
        typeof item.createTime === 'number'
          ? item.createTime
          : parseInt(String(item.createTime), 10);
      if (Number.isFinite(ts) && ts > 0) {
        date = formatDateYmd(ts);
      }
    }

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'TikTok',
        date,
        url: canonicalUrl,
        caption,
        views,
      })
    );
  }

  return results;
}

export interface ApifyInstagramDatasetItem {
  id?: string | number;
  shortCode?: string;
  shortcode?: string;
  url?: string;
  caption?: string;
  alt?: string;
  timestamp?: string | number;
  videoPlayCount?: number | string;
  videoViewCount?: number | string;
  playCount?: number | string;
  views?: number | string;
  likesCount?: number | string;
  ownerUsername?: string;
  hashtags?: Array<{ name?: string } | string>;
  mentions?: string[];
  taggedUsers?: Array<{ username?: string } | string>;
}

export function mapApifyInstagramItemsToVideos(
  items: ApifyInstagramDatasetItem[],
  username: string,
  keyword?: string,
  tagAccount?: string,
  maxResults: number = MAX_VIDEO_RESULTS
): VideoItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const cap = Math.max(1, Math.min(MAX_VIDEO_RESULTS, maxResults));
  const cleanHandle = username.trim().replace(/^@+/, '');
  const seen = new Set<string>();
  const results: VideoItem[] = [];

  for (const item of items) {
    if (results.length >= cap) break;
    if (!item || typeof item !== 'object') continue;

    const rawUrl = String(item.url ?? '').trim();
    const shortCode = String(item.shortCode ?? item.shortcode ?? '').trim();
    const rawId = String(item.id ?? '').trim();

    let videoId = '';
    if (shortCode) {
      videoId = shortCode.startsWith('ig_') ? shortCode : `ig_${shortCode}`;
    } else if (rawUrl) {
      videoId = extractVideoIdFromUrl('Instagram', rawUrl);
    } else if (rawId) {
      videoId = rawId.startsWith('ig_') ? rawId : `ig_${rawId}`;
    }

    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    const owner = (item.ownerUsername ?? cleanHandle).trim().replace(/^@+/, '') || cleanHandle;
    const canonicalCode = shortCode || videoId.replace(/^ig_/, '');
    const canonicalUrl =
      rawUrl && /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : `https://www.instagram.com/reel/${canonicalCode}/`;

    const baseCaption = decodeHtmlEntities(String(item.caption ?? item.alt ?? '')).trim();
    const extraTokens: string[] = [];

    if (Array.isArray(item.hashtags)) {
      for (const h of item.hashtags) {
        const tag = typeof h === 'string' ? h : h?.name ?? '';
        if (tag.trim()) extraTokens.push(`#${tag.trim().replace(/^#+/, '')}`);
      }
    }
    if (Array.isArray(item.mentions)) {
      for (const m of item.mentions) {
        if (typeof m === 'string' && m.trim()) {
          extraTokens.push(`@${m.trim().replace(/^@+/, '')}`);
        }
      }
    }
    if (Array.isArray(item.taggedUsers)) {
      for (const u of item.taggedUsers) {
        const tagged = typeof u === 'string' ? u : u?.username ?? '';
        if (tagged.trim()) extraTokens.push(`@${tagged.trim().replace(/^@+/, '')}`);
      }
    }

    const caption = baseCaption || `Post Instagram @${owner}`;
    const searchableText = [caption, ...extraTokens].filter(Boolean).join(' ').trim();
    if (!matchesVideoFilters(searchableText, keyword, tagAccount)) continue;

    const rawPlay =
      item.videoPlayCount ??
      item.videoViewCount ??
      item.playCount ??
      item.views ??
      0;
    const views =
      typeof rawPlay === 'number'
        ? Math.max(0, Math.round(rawPlay))
        : parseHumanCount(String(rawPlay));

    const date = formatDateYmd(item.timestamp ?? null);

    results.push(
      makeVideoItem({
        video_id: videoId,
        platform: 'Instagram',
        date,
        url: canonicalUrl,
        caption,
        views,
      })
    );
  }

  return results;
}


