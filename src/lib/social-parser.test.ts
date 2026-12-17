import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTikWmSearchableText,
  checkBioContainsCode,
  detectPlatformFromUrl,
  doesTikTokOembedMatchUsername,
  extractInstagramVideosFromHtml,
  extractTikTokBioFromHtml,
  extractTikTokVideoUrlsFromDuckDuckGoHtml,
  extractTikTokVideosFromHtml,
  extractTikWmClientResults,
  extractVideoIdFromUrl,
  extractYouTubeVideosFromHtml,
  filterTikWmPostsByAuthor,
  mapApifyInstagramItemsToVideos,
  mapApifyTikTokItemsToVideos,
  mapTikTokApiDlPostsToVideos,
  mapTikTokApiDlSingleToCandidate,
  mapTikWmPostsToVideos,
  mergeExtractedCandidates,
  parseHumanCount,
  parseTikTokVideoHtml,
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

test('extractYouTubeVideosFromHtml and extractTikTokVideosFromHtml return up to 50 videos', () => {
  const ytChunks = Array.from({ length: 60 }, (_, idx) => {
    const id = `vid${String(idx + 1).padStart(5, '0')}`;
    return `"videoRenderer":{"videoId":"${id}","title":{"runs":[{"text":"Video #rekap ${idx + 1}"}]},"viewCountText":{"simpleText":"1,000 views"}}`;
  }).join(',');
  const ytItems = extractYouTubeVideosFromHtml(`<script>{${ytChunks}}</script>`, '#rekap');
  assert.equal(ytItems.length, 50);

  const ttChunks = Array.from({ length: 60 }, (_, idx) => {
    const id = `739000111222${String(idx + 1).padStart(3, '0')}`;
    return `{"id":"${id}","desc":"Clip ${idx + 1}","createTime":"1733000000","stats":{"playCount":100}}`;
  }).join(',');
  const ttItems = extractTikTokVideosFromHtml(`<script>[${ttChunks}]</script>`, '@creator');
  assert.equal(ttItems.length, 50);
});

test('extractors apply combined Hashtag and Tag Akun filtering across platforms', () => {
  const ytHtml = `
    <script>var ytInitialData = {
      "videoRenderer":{"videoId":"yt111111","title":{"runs":[{"text":"Bahas #saham bareng @kreator_id"}]},"viewCountText":{"simpleText":"1,200 views"}},
      "videoRenderer":{"videoId":"yt222222","title":{"runs":[{"text":"Bahas #saham sendirian"}]},"viewCountText":{"simpleText":"800 views"}}
    };</script>
  `;
  const ytMatched = extractYouTubeVideosFromHtml(ytHtml, '#saham', 'kreator_id');
  assert.equal(ytMatched.length, 1);
  assert.equal(ytMatched[0].video_id, 'yt111111');

  const ttHtml = `
    <script>
      {"id":"739000111222444","desc":"Podcast #saham bareng @tamu_resmi","createTime":"1733000000","stats":{"playCount":9500}}
      {"id":"739000111222555","desc":"Podcast #kuliner bareng @tamu_resmi","createTime":"1733000000","stats":{"playCount":5500}}
    </script>
  `;
  const ttMatched = extractTikTokVideosFromHtml(ttHtml, '@host', '#saham', '@tamu_resmi');
  assert.equal(ttMatched.length, 1);
  assert.equal(ttMatched[0].video_id, 'tt_739000111222444');

  const igHtml = `
    <script>
      {"shortcode":"C9IgReel1","video_view_count":3200,"text":"Event #podcast bareng @partner_ig","taken_at_timestamp":1733000000}
      {"shortcode":"C9IgReel2","video_view_count":1800,"text":"Event #podcast tanpa tag","taken_at_timestamp":1733000000}
    </script>
  `;
  const igMatched = extractInstagramVideosFromHtml(igHtml, 'brand', '#podcast', 'partner_ig');
  assert.equal(igMatched.length, 1);
  assert.equal(igMatched[0].video_id, 'ig_C9IgReel1');
});

test('extractTikTokBioFromHtml and checkBioContainsCode read universal data signature and meta description', () => {
  const html = `
    <html>
      <head><meta name="description" content="Akun Resmi Brand"></head>
      <body>
        <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">
          {"__DEFAULT_SCOPE__":{"webapp.user-detail":{"userInfo":{"user":{"uniqueId":"brandresmi","signature":"Bisnis & Saham | rv\\u002D7391"}}}}}
        </script>
      </body>
    </html>
  `;
  const bio = extractTikTokBioFromHtml(html);
  assert.match(bio, /Bisnis & Saham/);
  assert.equal(checkBioContainsCode(html, 'RV-7391'), true);
  assert.equal(checkBioContainsCode(html, 'rv-7391'), true);
  assert.equal(checkBioContainsCode(html, 'RV-0000'), false);
});

test('doesTikTokOembedMatchUsername matches author_unique_id or author_url case-insensitively', () => {
  assert.equal(
    doesTikTokOembedMatchUsername(
      { author_unique_id: 'Insight_Cuan', author_url: 'https://www.tiktok.com/@insight_cuan' },
      '@insight_cuan'
    ),
    true
  );
  assert.equal(
    doesTikTokOembedMatchUsername(
      { author_url: 'https://www.tiktok.com/@KreatorResmi' },
      '@kreatorresmi'
    ),
    true
  );
  assert.equal(
    doesTikTokOembedMatchUsername(
      { author_unique_id: 'akun_lain', author_url: 'https://www.tiktok.com/@akun_lain' },
      '@insight_cuan'
    ),
    false
  );
});

test('extractTikTokVideosFromHtml parses __UNIVERSAL_DATA_FOR_REHYDRATION__ ItemList and SIGI_STATE', () => {
  const universalHtml = `
    <html><body>
      <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">
        {"__DEFAULT_SCOPE__":{"webapp.user-detail":{"itemList":[
          {"id":"741000111222333","desc":"Tips #saham pemula bareng @mentor_id","createTime":1733500000,"author":{"uniqueId":"tokokita"},"stats":{"playCount":125400}},
          {"id":"741000111222444","desc":"Vlog kantor","createTime":1733400000,"author":{"uniqueId":"tokokita"},"stats":{"playCount":3200}}
        ]}}}
      </script>
    </body></html>
  `;
  const filtered = extractTikTokVideosFromHtml(universalHtml, '@tokokita', '#saham', 'mentor_id');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].video_id, 'tt_741000111222333');
  assert.equal(filtered[0].views, 125400);
  assert.equal(filtered[0].url, 'https://www.tiktok.com/@tokokita/video/741000111222333');

  const sigiHtml = `
    <script id="SIGI_STATE" type="application/json">
      {"ItemModule":{"742000111222555":{"id":"742000111222555","desc":"Promo #gajian","createTime":"1733600000","author":"brandku","stats":{"playCount":"88900"}}}}
    </script>
  `;
  const sigiItems = extractTikTokVideosFromHtml(sigiHtml, '@brandku', '#gajian');
  assert.equal(sigiItems.length, 1);
  assert.equal(sigiItems[0].views, 88900);
});

test('parseTikTokVideoHtml extracts playCount, caption, date, and canonical URL from video-detail JSON', () => {
  const html = `
    <html><body>
      <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">
        {"__DEFAULT_SCOPE__":{"webapp.video-detail":{"itemInfo":{"itemStruct":{
          "id":"743000111222666",
          "desc":"Review lengkap #saham bersama @partner_tt",
          "createTime":1733700000,
          "author":{"uniqueId":"kreator_tt"},
          "stats":{"playCount":456789}
        }}}}}
      </script>
    </body></html>
  `;
  const video = parseTikTokVideoHtml(html, 'https://vt.tiktok.com/ZSYshort/');
  assert.equal(video.video_id, 'tt_743000111222666');
  assert.equal(video.url, 'https://www.tiktok.com/@kreator_tt/video/743000111222666');
  assert.equal(video.views, 456789);
  assert.match(video.caption, /#saham/);
  assert.match(video.caption, /@partner_tt/);
});

test('mapTikWmPostsToVideos maps TikWM posts, applies OR/AND filters, and caps at 50', () => {
  const posts = [
    {
      video_id: '745000111222333',
      title: 'Belajar trading pakai #AjaibTerminal bareng @Ajaib_Investasi',
      create_time: 1734000000,
      play_count: 158400,
      author: { unique_id: 'kreator_cuans' },
    },
    {
      video_id: '745000111222444',
      title: 'Unboxing laptop kerja harian',
      create_time: 1734001000,
      play_count: 9200,
      author: { unique_id: 'kreator_cuans' },
    },
  ];

  const matched = mapTikWmPostsToVideos(
    posts,
    '@kreator_cuans',
    '#AjaibTerminal #AjaibDesktop #cuantalksAjaib',
    '@Ajaib_Investasi'
  );
  assert.equal(matched.length, 1);
  assert.equal(matched[0].video_id, 'tt_745000111222333');
  assert.equal(matched[0].platform, 'TikTok');
  assert.equal(matched[0].views, 158400);
  assert.equal(
    matched[0].url,
    'https://www.tiktok.com/@kreator_cuans/video/745000111222333'
  );
  assert.equal(matched[0].date, '2024-12-12');

  const sixtyPosts = Array.from({ length: 60 }, (_, idx) => ({
    video_id: `746000000000${String(idx).padStart(3, '0')}`,
    title: `Post ${idx}`,
    create_time: 1734000000,
    play_count: 100 + idx,
  }));
  assert.equal(mapTikWmPostsToVideos(sixtyPosts, '@creator').length, 50);
});

test('mapTikTokApiDlSingleToCandidate and mergeExtractedCandidates prefer richest views, caption, and date', () => {
  const apiDlCandidate = mapTikTokApiDlSingleToCandidate(
    {
      id: '747000111222999',
      desc: 'Live #cuantalksAjaib bareng @Ajaib_Investasi',
      createTime: 1734100000,
      author: { url: 'https://www.tiktok.com/@host_resmi' },
      statistics: { playCount: 42500 },
      hashtag: ['cuantalksAjaib'],
    },
    'https://vt.tiktok.com/ZSYshort/'
  );
  assert.ok(apiDlCandidate);
  assert.equal(apiDlCandidate.video.video_id, 'tt_747000111222999');
  assert.equal(apiDlCandidate.video.views, 42500);
  assert.equal(
    apiDlCandidate.video.url,
    'https://www.tiktok.com/@host_resmi/video/747000111222999'
  );

  const btchCandidate = {
    video: {
      video_id: 'tt_123',
      platform: 'TikTok' as const,
      date: '2026-12-15',
      url: 'https://vt.tiktok.com/ZSYshort/',
      caption: 'Live #cuantalksAjaib bareng @Ajaib_Investasi (extended)',
      views: 0,
      talent: '',
      status: 'Tayang' as const,
      isLocked: false,
    },
    searchableText: 'Live #cuantalksAjaib bareng @Ajaib_Investasi',
    hasKnownCaption: true,
    hasKnownDate: false,
  };

  const merged = mergeExtractedCandidates(
    [btchCandidate, apiDlCandidate],
    'TikTok',
    'https://vt.tiktok.com/ZSYshort/'
  );
  assert.equal(merged.video.views, 42500);
  assert.equal(merged.video.date, '2024-12-13');
  assert.equal(
    merged.video.url,
    'https://www.tiktok.com/@host_resmi/video/747000111222999'
  );

  const userPosts = mapTikTokApiDlPostsToVideos(
    [
      {
        id: '748000111',
        desc: 'Tutorial #AjaibDesktop',
        createTime: 1734000000,
        stats: { playCount: 7777 },
        author: { username: 'creator_tt' },
      },
    ],
    '@creator_tt',
    '#AjaibDesktop'
  );
  assert.equal(userPosts.length, 1);
  assert.equal(userPosts[0].views, 7777);
});

test('buildTikWmSearchableText includes text_extra metadata and filterTikWmPostsByAuthor enforces strict author match', () => {
  const postsWithMetadata = [
    {
      video_id: '749000111',
      title: 'Strategi cuan harian',
      create_time: 1734100000,
      play_count: 19500,
      author: { unique_id: 'Kreator_Resmi' },
      text_extra: [
        { hashtag_name: 'cuantalksAjaib' },
        { user_unique_id: 'ajaib_investasi' },
      ],
    },
    {
      video_id: '749000222',
      title: 'Repost akun lain #cuantalksAjaib @ajaib_investasi',
      create_time: 1734100000,
      play_count: 5000,
      author: { unique_id: 'akun_reposter' },
    },
  ];

  const searchable = buildTikWmSearchableText(postsWithMetadata[0]);
  assert.match(searchable, /#cuantalksajaib/);
  assert.match(searchable, /@ajaib_investasi/);

  const onlyAuthor = filterTikWmPostsByAuthor(postsWithMetadata, '@kreator_resmi');
  assert.equal(onlyAuthor.length, 1);
  assert.equal(onlyAuthor[0].video_id, '749000111');

  const mapped = mapTikWmPostsToVideos(
    onlyAuthor,
    '@kreator_resmi',
    '#AjaibTerminal #AjaibDesktop #cuantalksAjaib',
    '@ajaib_investasi'
  );
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].views, 19500);
});

test('extractTikWmClientResults returns both allVideos and matchedVideos for browser fallback and Show All', () => {
  const payload = {
    code: 0,
    data: {
      videos: [
        {
          video_id: '75000111222',
          title: 'Daily market recap tanpa tag target',
          create_time: 1734200000,
          play_count: 3400,
        },
        {
          video_id: '75000111333',
          title: 'Tutorial #AjaibTerminal bareng @ajaib_investasi',
          create_time: 1734200500,
          play_count: 12800,
        },
      ],
    },
  };

  const matchedRun = extractTikWmClientResults(
    payload,
    '@investor_id',
    '#AjaibTerminal #cuantalksAjaib',
    '@ajaib_investasi'
  );
  assert.equal(matchedRun.rawCount, 2);
  assert.equal(matchedRun.allVideos.length, 2);
  assert.equal(matchedRun.matchedVideos.length, 1);
  assert.equal(matchedRun.matchedVideos[0].video_id, 'tt_75000111333');

  const zeroMatchRun = extractTikWmClientResults(
    payload,
    '@investor_id',
    '#HashtagTidakAda',
    ''
  );
  assert.equal(zeroMatchRun.rawCount, 2);
  assert.equal(zeroMatchRun.allVideos.length, 2);
  assert.equal(zeroMatchRun.matchedVideos.length, 0);
});

test('extractTikTokVideoUrlsFromDuckDuckGoHtml extracts unique video URLs from direct and uddg-encoded links', () => {
  const mockDdgHtml = `
    <div class="results">
      <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.tiktok.com%2F%40Brand_Resmi%2Fvideo%2F749000111222333&amp;rut=abc">Video 1</a>
      <a class="result__url" href="https://www.tiktok.com/@brand_resmi/video/749000111222444">Video 2</a>
      <a class="result__url" href="https://www.tiktok.com/@brand_resmi/video/749000111222333">Duplicate 1</a>
      <a class="result__url" href="https://www.tiktok.com/@akun_lain/video/749000111222999">Other User</a>
    </div>
  `;

  const extracted = extractTikTokVideoUrlsFromDuckDuckGoHtml(mockDdgHtml, '@brand_resmi');
  assert.deepEqual(extracted, [
    'https://www.tiktok.com/@brand_resmi/video/749000111222444',
    'https://www.tiktok.com/@brand_resmi/video/749000111222333',
  ]);
});

test('mapApifyTikTokItemsToVideos maps Apify TikTok dataset items and applies Hashtag + Tag Akun filters', () => {
  const apifyItems = [
    {
      id: '751000111222333',
      webVideoUrl: 'https://www.tiktok.com/@kreator_tt/video/751000111222333',
      text: 'Strategi baru #AjaibTerminal bersama @ajaib_investasi',
      createTimeISO: '2026-12-10T08:00:00.000Z',
      playCount: 98500,
      authorMeta: { name: 'kreator_tt' },
      hashtags: [{ name: 'AjaibTerminal' }],
      mentions: ['ajaib_investasi'],
    },
    {
      id: '751000111222444',
      webVideoUrl: 'https://www.tiktok.com/@kreator_tt/video/751000111222444',
      text: 'Vlog santai harian',
      createTime: 1765353600,
      playCount: 1200,
      authorMeta: { name: 'kreator_tt' },
    },
  ];

  const all = mapApifyTikTokItemsToVideos(apifyItems, '@kreator_tt');
  assert.equal(all.length, 2);
  assert.equal(all[0].views, 98500);
  assert.equal(all[0].date, '2026-12-10');

  const filtered = mapApifyTikTokItemsToVideos(
    apifyItems,
    '@kreator_tt',
    '#AjaibTerminal',
    '@ajaib_investasi'
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].video_id, 'tt_751000111222333');

  const capped = mapApifyTikTokItemsToVideos(apifyItems, '@kreator_tt', undefined, undefined, 1);
  assert.equal(capped.length, 1);

  const hundredItems = Array.from({ length: 110 }, (_, idx) => ({
    id: `752000111222${String(idx).padStart(3, '0')}`,
    webVideoUrl: `https://www.tiktok.com/@kreator_tt/video/752000111222${String(idx).padStart(3, '0')}`,
    text: `Video ${idx + 1}`,
    createTime: 1765353600,
    playCount: 500 + idx,
    authorMeta: { name: 'kreator_tt' },
  }));
  const upToHundred = mapApifyTikTokItemsToVideos(hundredItems, '@kreator_tt', undefined, undefined, 100);
  assert.equal(upToHundred.length, 100);
});

test('mapApifyInstagramItemsToVideos maps apify/instagram-scraper items, prefers videoPlayCount/videoViewCount, and filters', () => {
  const igItems = [
    {
      id: '3500001',
      shortCode: 'C9ReelSatu',
      url: 'https://www.instagram.com/reel/C9ReelSatu/',
      caption: 'Review fitur #AjaibTerminal bareng @ajaib_investasi',
      timestamp: '2026-12-11T10:15:00.000Z',
      videoPlayCount: 45600,
      ownerUsername: 'kreator_ig',
      hashtags: ['AjaibTerminal'],
      mentions: ['ajaib_investasi'],
    },
    {
      id: '3500002',
      shortCode: 'C9ReelDua',
      url: 'https://www.instagram.com/reel/C9ReelDua/',
      caption: 'Daily routine tanpa hashtag target',
      timestamp: '2026-12-10T09:00:00.000Z',
      videoViewCount: 8900,
      ownerUsername: 'kreator_ig',
    },
  ];

  const all = mapApifyInstagramItemsToVideos(igItems, 'kreator_ig');
  assert.equal(all.length, 2);
  assert.equal(all[0].video_id, 'ig_C9ReelSatu');
  assert.equal(all[0].platform, 'Instagram');
  assert.equal(all[0].views, 45600);
  assert.equal(all[0].date, '2026-12-11');
  assert.equal(all[1].views, 8900);

  const filtered = mapApifyInstagramItemsToVideos(
    igItems,
    'kreator_ig',
    '#AjaibTerminal',
    '@ajaib_investasi'
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].video_id, 'ig_C9ReelSatu');
});



