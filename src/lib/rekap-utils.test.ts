import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVideoLockState,
  buildProfileUrl,
  calculateSelectionSummary,
  formatViews,
  generateVerificationCode,
  getDailyLimit,
  getPerSearchFetchCap,
  isAllowedSocialUrl,
  isQuotaLimitedPlatform,
  matchesKeywordFilter,
  matchesTagAccountFilter,
  matchesVideoFilters,
  normalizeTagAccountTokens,
  normalizeUsername,
  normalizeVideoUrlKey,
  parseBulkVideoUrls,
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

test('calculateSelectionSummary sums up to 50 selected videos accurately', () => {
  const fiftyVideos: VideoItem[] = Array.from({ length: 50 }, (_, idx) => ({
    video_id: `yt_${idx + 1}`,
    platform: 'YouTube',
    date: '2026-12-09',
    url: `https://www.youtube.com/watch?v=yt_${idx + 1}`,
    caption: `Video ${idx + 1}`,
    views: 1000,
    talent: '',
    status: 'Tayang',
    isLocked: false,
  }));

  const allSelected = new Set(fiftyVideos.map((v) => v.video_id));
  const summary = calculateSelectionSummary(fiftyVideos, allSelected);
  assert.equal(summary.selectedCount, 50);
  assert.equal(summary.totalViews, 50000);
});

test('normalizeTagAccountTokens normalizes handles with or without @', () => {
  assert.deepEqual(normalizeTagAccountTokens('namaakun'), ['@namaakun']);
  assert.deepEqual(normalizeTagAccountTokens('@NamaAkun, partner_id'), [
    '@namaakun',
    '@partner_id',
  ]);
  assert.deepEqual(normalizeTagAccountTokens('   '), []);
});

test('matchesTagAccountFilter matches tagged accounts case-insensitively without false prefix hits', () => {
  assert.equal(matchesTagAccountFilter('Kolaborasi bareng @BrandKita hari ini', 'brandkita'), true);
  assert.equal(matchesTagAccountFilter('Kolaborasi bareng @brandkita hari ini', '@BrandKita'), true);
  assert.equal(matchesTagAccountFilter('Email admin@brandkita.com saja', 'brand'), false);
  assert.equal(matchesTagAccountFilter('Tanpa mention apapun', ''), true);
});

test('matchesVideoFilters applies AND logic when both keyword and tagAccount are given', () => {
  const caption = 'Diskusi #saham bareng @podcaster_id episode terbaru';
  assert.equal(matchesVideoFilters(caption, '#saham', 'podcaster_id'), true);
  assert.equal(matchesVideoFilters(caption, '#saham', '@podcaster_id'), true);
  assert.equal(matchesVideoFilters(caption, '#saham', '@akunlain'), false);
  assert.equal(matchesVideoFilters(caption, '#crypto', '@podcaster_id'), false);
  assert.equal(matchesVideoFilters(caption, '', 'podcaster_id'), true);
  assert.equal(matchesVideoFilters(caption, '#saham', ''), true);
});

test('applyVideoLockState locks selected videos and unlocks individual videos cleanly', () => {
  const sample: VideoItem[] = [
    {
      video_id: 'v1',
      platform: 'YouTube',
      date: '2026-12-09',
      url: 'https://www.youtube.com/watch?v=v1',
      caption: 'Video 1',
      views: 1200,
      talent: 'Andi',
      status: 'Tayang',
      isLocked: false,
    },
    {
      video_id: 'v2',
      platform: 'TikTok',
      date: '2026-12-09',
      url: 'https://www.tiktok.com/@a/video/2',
      caption: 'Video 2',
      views: 800,
      talent: 'Budi',
      status: 'Selesai',
      isLocked: false,
    },
  ];

  // Locking v1 and v2 simulates "Tandai Sudah Diinput"
  const locked = applyVideoLockState(sample, ['v1', 'v2'], true);
  assert.equal(locked[0].isLocked, true);
  assert.equal(locked[1].isLocked, true);
  assert.deepEqual(calculateSelectionSummary(locked, ['v1', 'v2']), {
    selectedCount: 0,
    totalViews: 0,
  });

  // Unlocking only v1 simulates single-row "Buka Kunci"
  const singleUnlocked = applyVideoLockState(locked, ['v1'], false);
  assert.equal(singleUnlocked[0].isLocked, false);
  assert.equal(singleUnlocked[1].isLocked, true);
  assert.deepEqual(calculateSelectionSummary(singleUnlocked, ['v1', 'v2']), {
    selectedCount: 1,
    totalViews: 1200,
  });
});

test('parseBulkVideoUrls splits newline/space/comma URLs, extracts from HTML/page source, deduplicates, and caps at 50', () => {
  const raw = `
    https://vt.tiktok.com/ZSYabc123/
    https://www.tiktok.com/@brand/video/740000111222333
    https://www.tiktok.com/@brand/video/740000111222333/
    not-a-url
    https://www.youtube.com/watch?v=abc123, https://instagram.com/reel/xyz/
  `;
  const parsed = parseBulkVideoUrls(raw);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0], 'https://vt.tiktok.com/ZSYabc123/');
  assert.equal(parsed[3], 'https://instagram.com/reel/xyz/');

  const messyHtmlPageSource = `
    <script src="https://www.tiktok.com/static/app.js"></script>
    <a href="https://www.tiktok.com/@kreator/video/74888111222333?is_from_webapp=1&amp;sender_device=pc">Video 1</a>
    {"shareUrl":"https:\\u002F\\u002Fwww.tiktok.com\\u002F@kreator\\u002Fvideo\\u002F74888111222444"}
    Check link ini: https://vm.tiktok.com/ZSYshort99/ dan https://www.tiktok.com/@kreator/video/74888111222333
  `;
  const fromHtml = parseBulkVideoUrls(messyHtmlPageSource);
  assert.equal(fromHtml.length, 3);
  assert.equal(
    fromHtml[0],
    'https://www.tiktok.com/@kreator/video/74888111222333?is_from_webapp=1&sender_device=pc'
  );
  assert.equal(fromHtml[1], 'https://www.tiktok.com/@kreator/video/74888111222444');
  assert.equal(fromHtml[2], 'https://vm.tiktok.com/ZSYshort99/');

  const sixtyLinks = Array.from(
    { length: 60 },
    (_, i) => `https://www.tiktok.com/@user/video/740000000000${i}`
  ).join('\n');
  assert.equal(parseBulkVideoUrls(sixtyLinks).length, 50);
  assert.equal(
    normalizeVideoUrlKey('https://www.tiktok.com/@brand/video/123/'),
    'tiktok.com/@brand/video/123'
  );
});

test('matchesVideoFilters handles multi-hashtag OR + Tag Akun AND accurately', () => {
  const multiHashtags = '#AjaibTerminal #AjaibDesktop #cuantalksAjaib';

  // Matches if ANY hashtag matches AND @Ajaib_Investasi is tagged (even with trailing period)
  assert.equal(
    matchesVideoFilters(
      'Review fitur baru pakai #AjaibTerminal bersama @Ajaib_Investasi.',
      multiHashtags,
      '@Ajaib_Investasi'
    ),
    true
  );
  assert.equal(
    matchesVideoFilters(
      'Serunya #cuantalksAjaib bareng @ajaib_investasi di kantor!',
      multiHashtags,
      'Ajaib_Investasi'
    ),
    true
  );

  // Fails if hashtag matches but Tag Akun is missing or only an email
  assert.equal(
    matchesVideoFilters(
      'Pakai #AjaibDesktop tapi email ke admin@ajaib_investasi.com',
      multiHashtags,
      '@Ajaib_Investasi'
    ),
    false
  );

  // Matches if ANY hashtag matches AND Tag Akun matches bare handle without @ in caption
  assert.equal(
    matchesVideoFilters(
      'Serunya #AjaibDesktop kolaborasi bareng ajaib_investasi hari ini',
      multiHashtags,
      '@ajaib_investasi'
    ),
    true
  );

  // Fails if Tag Akun matches but none of the hashtags appear
  assert.equal(
    matchesVideoFilters(
      'Video harian bareng @Ajaib_Investasi tanpa hashtag target',
      multiHashtags,
      'Ajaib_Investasi'
    ),
    false
  );
});

test('isQuotaLimitedPlatform, getDailyLimit, and getPerSearchFetchCap enforce 100 limit on TT & IG only and unlimited daily YouTube', () => {
  assert.equal(isQuotaLimitedPlatform('TikTok'), true);
  assert.equal(isQuotaLimitedPlatform('tiktok'), true);
  assert.equal(isQuotaLimitedPlatform('Instagram'), true);
  assert.equal(isQuotaLimitedPlatform('instagram'), true);
  assert.equal(isQuotaLimitedPlatform('YouTube'), false);
  assert.equal(isQuotaLimitedPlatform('Facebook'), false);
  assert.equal(isQuotaLimitedPlatform(null), false);

  assert.equal(getDailyLimit('TikTok'), 100);
  assert.equal(getDailyLimit('Instagram'), 100);
  assert.equal(getDailyLimit('YouTube'), null);
  assert.equal(getDailyLimit('Facebook'), null);
  assert.equal(getDailyLimit(''), 100);
  assert.equal(getDailyLimit(null), 100);
  assert.equal(getDailyLimit(undefined), 100);

  assert.equal(getPerSearchFetchCap('YouTube'), 100);
  assert.equal(getPerSearchFetchCap('TikTok'), 100);
  assert.equal(getPerSearchFetchCap('Instagram'), 100);
  assert.equal(getPerSearchFetchCap('Facebook'), 50);
});

