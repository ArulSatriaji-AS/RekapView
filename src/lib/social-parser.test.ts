import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkBioContainsCode,
  detectPlatformFromUrl,
  extractTikTokVideosFromHtml,
  extractVideoIdFromUrl,
  extractYouTubeVideosFromHtml,
  parseHumanCount,
  parseYouTubeWatchHtml,
} from './social-parser';

test('checkBioContainsCode detects verification code across HTML entities and meta tags', () => {
  const html = `<html><head><meta name="description" content="Official Channel &#x2D; Code: RV&#x2D;8429"></head></html>`;
  assert.equal(checkBioContainsCode(html, 'RV-8429'), true);
  assert.equal(checkBioContainsCode(html, 'rv-8429'), true);
  assert.equal(checkBioContainsCode(html, 'RV-9999'), false);
});

test('parseHumanCount converts abbreviated Indonesian and English counts', () => {
  assert.equal(parseHumanCount('12.5K'), 12500);
  assert.equal(parseHumanCount('1,2 jt'), 1200000);
  assert.equal(parseHumanCount('450 rb'), 450000);
  assert.equal(parseHumanCount('98,765'), 98765);
});

test('detectPlatformFromUrl and extractVideoIdFromUrl extract canonical IDs', () => {
  assert.equal(
    detectPlatformFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'YouTube'
  );
  assert.equal(
    extractVideoIdFromUrl('YouTube', 'https://youtu.be/dQw4w9WgXcQ'),
    'dQw4w9WgXcQ'
  );
  assert.equal(
    extractVideoIdFromUrl('TikTok', 'https://www.tiktok.com/@brand/video/741234567890123'),
    'tt_741234567890123'
  );
  assert.equal(
    extractVideoIdFromUrl('Instagram', 'https://www.instagram.com/reel/C8AbCdEfG/'),
    'ig_C8AbCdEfG'
  );
});

test('extractYouTubeVideosFromHtml parses videoRenderer JSON and filters by keyword', () => {
  const mockHtml = `
    <script>var ytInitialData = {
      "videoRenderer":{"videoId":"abc12345","title":{"runs":[{"text":"Review Produk #promo"}]},"viewCountText":{"simpleText":"15,200 views"}},
      "videoRenderer":{"videoId":"xyz98765","title":{"runs":[{"text":"Vlog Harian Kantor"}]},"viewCountText":{"simpleText":"4,000 views"}}
    };</script>
  `;
  const all = extractYouTubeVideosFromHtml(mockHtml);
  assert.equal(all.length, 2);
  assert.equal(all[0].views, 15200);

  const filtered = extractYouTubeVideosFromHtml(mockHtml, '#promo');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].video_id, 'abc12345');
});

test('parseYouTubeWatchHtml extracts title, views, and publishDate', () => {
  const html = `
    <html><head><meta property="og:title" content="Launch Produk Baru"></head>
    <body>"viewCount":"88420","publishDate":"2026-11-20"</body></html>
  `;
  const item = parseYouTubeWatchHtml(html, 'https://www.youtube.com/watch?v=test12345');
  assert.equal(item.video_id, 'test12345');
  assert.equal(item.caption, 'Launch Produk Baru');
  assert.equal(item.views, 88420);
  assert.equal(item.date, '2026-11-20');
});

test('extractTikTokVideosFromHtml parses embedded playCount and caption', () => {
  const html = `
    <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">
      {"id":"739000111222333","desc":"Campaign Ramadan #hemat","createTime":"1733000000","stats":{"playCount":54321}}
    </script>
  `;
  const items = extractTikTokVideosFromHtml(html, '@tokoresmi', '#hemat');
  assert.equal(items.length, 1);
  assert.equal(items[0].video_id, 'tt_739000111222333');
  assert.equal(items[0].views, 54321);
});
