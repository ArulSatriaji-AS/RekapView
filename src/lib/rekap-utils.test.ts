import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProfileUrl,
  calculateSelectionSummary,
  formatViews,
  generateVerificationCode,
  isAllowedSocialUrl,
  matchesKeywordFilter,
  normalizeUsername,
  type VideoItem,
} from './rekap-utils';

test('normalizeUsername handles handles and full URLs properly', () => {
  assert.equal(normalizeUsername('YouTube', 'rekapofficial'), '@rekapofficial');
  assert.equal(normalizeUsername('YouTube', '@rekapofficial'), '@rekapofficial');
  assert.equal(
    normalizeUsername('TikTok', 'https://www.tiktok.com/@kreatorid/'),
    '@kreatorid'
  );
  assert.equal(
    normalizeUsername('Instagram', 'https://instagram.com/brandkita/'),
    'brandkita'
  );
});

test('generateVerificationCode matches RV-XXXX format', () => {
  const code = generateVerificationCode();
  assert.match(code, /^RV-\d{4}$/);
});

test('buildProfileUrl returns canonical platform profile URLs', () => {
  assert.equal(buildProfileUrl('YouTube', '@tokokita'), 'https://www.youtube.com/@tokokita');
  assert.equal(buildProfileUrl('TikTok', '@tokokita'), 'https://www.tiktok.com/@tokokita');
  assert.equal(buildProfileUrl('Instagram', 'tokokita'), 'https://www.instagram.com/tokokita/');
  assert.equal(buildProfileUrl('Facebook', 'tokokita'), 'https://www.facebook.com/tokokita');
});

test('isAllowedSocialUrl blocks SSRF targets and allows official social domains', () => {
  assert.equal(isAllowedSocialUrl('https://www.youtube.com/watch?v=abc123'), true);
  assert.equal(isAllowedSocialUrl('https://www.tiktok.com/@user/video/12345'), true);
  assert.equal(isAllowedSocialUrl('https://www.instagram.com/reel/C9xAbc/'), true);
  assert.equal(isAllowedSocialUrl('https://www.facebook.com/watch/?v=12345'), true);

  assert.equal(isAllowedSocialUrl('http://127.0.0.1:3000/api/status'), false);
  assert.equal(isAllowedSocialUrl('http://localhost/admin'), false);
  assert.equal(isAllowedSocialUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedSocialUrl('https://evil.example.com/phish'), false);
  assert.equal(isAllowedSocialUrl('javascript:alert(1)'), false);
});

test('matchesKeywordFilter matches hashtags and keywords case-insensitively', () => {
  assert.equal(matchesKeywordFilter('Promo Lebaran Diskon 50% #promo', '#PROMO'), true);
  assert.equal(matchesKeywordFilter('Unboxing Gadget Baru', 'gadget'), true);
  assert.equal(matchesKeywordFilter('Unboxing Gadget Baru', ''), true);
  assert.equal(matchesKeywordFilter('Unboxing Gadget Baru', '#kuliner'), false);
});

test('calculateSelectionSummary sums only unlocked selected videos', () => {
  const videos: VideoItem[] = [
    {
      video_id: 'v1',
      platform: 'YouTube',
      date: '2026-12-01',
      url: 'https://www.youtube.com/watch?v=v1',
      caption: 'Video 1',
      views: 1500,
      talent: 'Andi',
      status: 'Tayang',
      isLocked: false,
    },
    {
      video_id: 'v2',
      platform: 'TikTok',
      date: '2026-12-02',
      url: 'https://www.tiktok.com/@a/video/2',
      caption: 'Video 2',
      views: 2500,
      talent: 'Budi',
      status: 'Selesai',
      isLocked: true, // locked must not count even if id in set
    },
    {
      video_id: 'v3',
      platform: 'Instagram',
      date: '2026-12-03',
      url: 'https://www.instagram.com/reel/3/',
      caption: 'Video 3',
      views: 3000,
      talent: '',
      status: 'Tayang',
      isLocked: false,
    },
  ];

  const summary = calculateSelectionSummary(videos, new Set(['v1', 'v2', 'v3']));
  assert.equal(summary.selectedCount, 2);
  assert.equal(summary.totalViews, 4500);
});

test('formatViews formats numbers with thousand separators', () => {
  assert.equal(formatViews(1250000), '1.250.000');
  assert.equal(formatViews(0), '0');
});
