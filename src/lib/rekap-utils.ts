export const MAX_VIDEO_RESULTS = 50;
export const MAX_TIKTOK_VIDEO_RESULTS = 100;
export const MAX_TT_IG_DAILY_QUOTA = 100;

export const PLATFORMS = ['YouTube', 'TikTok', 'Instagram', 'Facebook'] as const;
export type Platform = (typeof PLATFORMS)[number];

export function isQuotaLimitedPlatform(platform?: string | null): boolean {
  if (typeof platform !== 'string') return false;
  const normalized = platform.trim().toLowerCase();
  return normalized === 'tiktok' || normalized === 'instagram';
}

export function getDailyLimit(platform?: string | null): number | null {
  if (isQuotaLimitedPlatform(platform)) {
    return MAX_TT_IG_DAILY_QUOTA;
  }
  if (typeof platform === 'string' && platform.trim().length > 0) {
    return null; // YouTube & Facebook tidak dibatasi kuota harian
  }
  return MAX_TT_IG_DAILY_QUOTA;
}

export function getPerSearchFetchCap(platform?: string | null): number {
  if (typeof platform === 'string') {
    const normalized = platform.trim().toLowerCase();
    if (normalized === 'youtube' || normalized === 'tiktok' || normalized === 'instagram') {
      return MAX_TIKTOK_VIDEO_RESULTS;
    }
  }
  return MAX_VIDEO_RESULTS;
}

export type AccountStatus = 'pending' | 'connected';
export type VideoStatus = 'Tayang' | 'Selesai';

export interface AccountRecord {
  id: number;
  platform: Platform;
  username: string;
  verification_code: string;
  status: AccountStatus;
  created_at: string;
}

export interface VideoItem {
  video_id: string;
  platform: Platform;
  date: string;
  url: string;
  caption: string;
  views: number;
  talent: string;
  status: VideoStatus;
  isLocked: boolean;
}

export interface ExportVideoPayload {
  video_id: string;
  platform: Platform;
  date: string;
  url: string;
  talent: string;
  views: number;
  caption: string;
  status: VideoStatus;
}

export interface EnvStatus {
  tursoConfigured: boolean;
  youtubeConfigured: boolean;
}

export interface QuotaStatus {
  date: string;
  platform: Platform | null;
  videosUsed: number;
  limit: number;
  remaining: number;
  resetTimeLabel: string;
}

const ALLOWED_SOCIAL_HOST_SUFFIXES = [
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.watch',
  'googleapis.com',
];

export function isValidPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && (PLATFORMS as readonly string[]).includes(value);
}

export function normalizeUsername(platform: Platform, raw: string): string {
  let clean = raw.trim();
  if (!clean) return '';

  // Strip full profile URLs if user pasted one
  if (/^https?:\/\//i.test(clean)) {
    try {
      const parsed = new URL(clean);
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length > 0) {
        clean = segments[0];
        if (clean === 'channel' || clean === 'user' || clean === 'c') {
          clean = segments[1] ?? clean;
        }
      }
    } catch {
      // Fall back to string trimming
    }
  }

  clean = clean.replace(/^@+/, '').replace(/\/+$/, '').trim();
  if (!clean) return '';

  if (platform === 'YouTube' || platform === 'TikTok') {
    return `@${clean}`;
  }
  return clean;
}

export function generateVerificationCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `RV-${num}`;
}

export function buildProfileUrl(platform: Platform, username: string): string {
  const cleanHandle = username.replace(/^@+/, '').trim();
  switch (platform) {
    case 'YouTube':
      return `https://www.youtube.com/@${encodeURIComponent(cleanHandle)}`;
    case 'TikTok':
      return `https://www.tiktok.com/@${encodeURIComponent(cleanHandle)}`;
    case 'Instagram':
      return `https://www.instagram.com/${encodeURIComponent(cleanHandle)}/`;
    case 'Facebook':
      return `https://www.facebook.com/${encodeURIComponent(cleanHandle)}`;
  }
}

export function isAllowedSocialUrl(urlString: string): boolean {
  if (!urlString || typeof urlString !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(urlString.trim());
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }

  return ALLOWED_SOCIAL_HOST_SUFFIXES.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

export function isSafeHttpUrl(urlString: string): boolean {
  if (!urlString || typeof urlString !== 'string') return false;
  try {
    const parsed = new URL(urlString.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function matchesKeywordFilter(caption: string, keyword?: string): boolean {
  const query = (keyword ?? '').trim().toLowerCase();
  if (!query) return true;

  const normalizedCaption = (caption ?? '').toLowerCase();
  // Support multiple space, comma, or semicolon separated keywords/hashtags (OR logic)
  const terms = query
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && t !== '#');

  if (terms.length === 0) return true;
  return terms.some((term) => normalizedCaption.includes(term));
}

export function normalizeTagAccountTokens(raw?: string): string[] {
  const input = (raw ?? '').trim().toLowerCase();
  if (!input) return [];

  const tokens = input
    .split(/[\s,;]+/)
    .map((part) => part.trim().replace(/^@+/, '').replace(/\.+$/, ''))
    .filter(Boolean)
    .map((handle) => `@${handle}`);

  return Array.from(new Set(tokens));
}

export function matchesTagAccountFilter(text: string, tagAccount?: string): boolean {
  const tokens = normalizeTagAccountTokens(tagAccount);
  if (tokens.length === 0) return true;

  const normalizedText = (text ?? '').toLowerCase();
  return tokens.some((token) => {
    const bareHandle = token.replace(/^@+/, '');
    const escapedAt = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedBare = bareHandle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const withAtRegex = new RegExp(
      `(?:^|[^a-z0-9_])${escapedAt}(?=$|[^a-z0-9_.]|\\.(?![a-z0-9_]))`,
      'i'
    );
    if (withAtRegex.test(normalizedText)) return true;

    const bareRegex = new RegExp(
      `(?:^|[^a-z0-9_@.])${escapedBare}(?=$|[^a-z0-9_.]|\\.(?![a-z0-9_]))`,
      'i'
    );
    return bareRegex.test(normalizedText);
  });
}

export function matchesVideoFilters(
  text: string,
  keyword?: string,
  tagAccount?: string
): boolean {
  return (
    matchesKeywordFilter(text, keyword) &&
    matchesTagAccountFilter(text, tagAccount)
  );
}

export function calculateSelectionSummary(
  videos: VideoItem[],
  selectedIds: Set<string> | string[]
): { selectedCount: number; totalViews: number } {
  const idSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  let selectedCount = 0;
  let totalViews = 0;

  for (const video of videos) {
    if (!video.isLocked && idSet.has(video.video_id)) {
      selectedCount += 1;
      totalViews += Number.isFinite(video.views) ? Math.max(0, Math.round(video.views)) : 0;
    }
  }

  return { selectedCount, totalViews };
}

export function applyVideoLockState(
  videos: VideoItem[],
  targetIds: Set<string> | string[],
  isLocked: boolean
): VideoItem[] {
  const idSet = targetIds instanceof Set ? targetIds : new Set(targetIds);
  if (idSet.size === 0) return videos;
  return videos.map((video) =>
    idSet.has(video.video_id) ? { ...video, isLocked } : video
  );
}

export function formatViews(views: number): string {
  const safe = Number.isFinite(views) ? Math.max(0, Math.round(views)) : 0;
  return new Intl.NumberFormat('id-ID').format(safe);
}

export function formatDateYmd(input?: string | number | null): string {
  if (input === undefined || input === null || input === '') {
    return new Date().toISOString().slice(0, 10);
  }
  if (typeof input === 'number') {
    const ms = input > 1e12 ? input : input * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
  }
  const trimmed = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

const TIKTOK_BULK_URL_REGEX =
  /https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\/[^\s"'<>]+/gi;
const GENERAL_HTTP_URL_REGEX = /https?:\/\/[^\s"'<>]+/gi;

function cleanExtractedUrlToken(rawUrl: string): string {
  return rawUrl
    .replace(/&amp;/gi, '&')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/[),;\\\]"']+$/g, '')
    .trim();
}

function isLikelyTikTokVideoUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
      return path.length > 1;
    }
    return (
      /\/(?:video|photo|v)\/\d+/i.test(path) ||
      /\/t\/[a-z0-9]+/i.test(path) ||
      /\/embed\/v2\/\d+/i.test(path)
    );
  } catch {
    return false;
  }
}

export function parseBulkVideoUrls(
  raw: string,
  maxCount: number = MAX_VIDEO_RESULTS
): string[] {
  if (!raw || typeof raw !== 'string') return [];

  // Normalize escaped slashes/entities commonly found in pasted TikTok HTML/JSON page sources
  const normalizedInput = raw
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/gi, '&');

  const tiktokMatches = normalizedInput.match(TIKTOK_BULK_URL_REGEX) ?? [];
  const generalMatches = normalizedInput.match(GENERAL_HTTP_URL_REGEX) ?? [];

  const tikTokVideoCandidates: string[] = [];
  const tikTokFallbackCandidates: string[] = [];
  const otherSocialCandidates: string[] = [];

  for (const match of tiktokMatches) {
    const cleaned = cleanExtractedUrlToken(match);
    if (!isAllowedSocialUrl(cleaned)) continue;
    if (isLikelyTikTokVideoUrl(cleaned)) {
      tikTokVideoCandidates.push(cleaned);
    } else if (!/\.(?:js|css|png|jpe?g|webp|svg|ico|woff2?|json)(?:$|\?)/i.test(cleaned)) {
      tikTokFallbackCandidates.push(cleaned);
    }
  }

  for (const match of generalMatches) {
    const cleaned = cleanExtractedUrlToken(match);
    if (!isAllowedSocialUrl(cleaned)) continue;
    try {
      const host = new URL(cleaned).hostname.toLowerCase();
      if (host.includes('tiktok.com')) continue;
      if (
        host.includes('youtube.com') ||
        host.includes('youtu.be') ||
        host.includes('instagram.com') ||
        host.includes('facebook.com') ||
        host.includes('fb.watch')
      ) {
        otherSocialCandidates.push(cleaned);
      }
    } catch {
      // ignore invalid URL
    }
  }

  // Prefer actual TikTok video/short URLs over generic profile/page links when page source is pasted
  const orderedTokens = [
    ...tikTokVideoCandidates,
    ...otherSocialCandidates,
    ...(tikTokVideoCandidates.length === 0 ? tikTokFallbackCandidates : []),
  ];

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const token of orderedTokens) {
    const key = normalizeVideoUrlKey(token);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(token);
    if (unique.length >= maxCount) break;
  }
  return unique;
}

export function normalizeVideoUrlKey(urlString: string): string {
  const trimmed = (urlString ?? '').trim();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsed.pathname.replace(/\/+$/, '');
    const search = parsed.searchParams.get('v') ? `?v=${parsed.searchParams.get('v')}` : '';
    return `${host}${pathname}${search}`.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

