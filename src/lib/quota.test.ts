import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuotaIdentity,
  evaluateQuotaRequest,
  extractClientIp,
  getWitaDateString,
  hashClientIp,
} from './quota';

test('getWitaDateString computes Asia/Makassar (UTC+8) calendar date across midnight rollover', () => {
  // 2026-12-16 15:59:59 UTC == 2026-12-16 23:59:59 WITA
  assert.equal(getWitaDateString(new Date('2026-12-16T15:59:59.000Z')), '2026-12-16');
  // 2026-12-16 16:00:00 UTC == 2026-12-17 00:00:00 WITA
  assert.equal(getWitaDateString(new Date('2026-12-16T16:00:00.000Z')), '2026-12-17');
});

test('evaluateQuotaRequest enforces dynamic daily limits (TikTok 100, others 50) and 1 platform per day', () => {
  const unusedTikTok = evaluateQuotaRequest({
    currentPlatform: null,
    videosUsed: 0,
    requestedPlatform: 'TikTok',
    requestedCount: 100,
  });
  assert.equal(unusedTikTok.allowed, true);
  assert.equal(unusedTikTok.remaining, 100);
  assert.equal(unusedTikTok.limitToFetch, 100);

  const unusedYouTube = evaluateQuotaRequest({
    currentPlatform: null,
    videosUsed: 0,
    requestedPlatform: 'YouTube',
    requestedCount: 50,
  });
  assert.equal(unusedYouTube.allowed, true);
  assert.equal(unusedYouTube.remaining, 50);
  assert.equal(unusedYouTube.limitToFetch, 50);

  const tikTokPartial = evaluateQuotaRequest({
    currentPlatform: 'TikTok',
    videosUsed: 30,
    requestedPlatform: 'TikTok',
    requestedCount: 100,
  });
  assert.equal(tikTokPartial.allowed, true);
  assert.equal(tikTokPartial.remaining, 70);
  assert.equal(tikTokPartial.limitToFetch, 70);

  const otherPlatform = evaluateQuotaRequest({
    currentPlatform: 'TikTok',
    videosUsed: 30,
    requestedPlatform: 'YouTube',
  });
  assert.equal(otherPlatform.allowed, false);
  assert.equal(otherPlatform.status, 429);
  assert.equal(otherPlatform.remaining, 70);
  assert.equal(
    otherPlatform.error,
    'Kuota hari ini sudah terkunci untuk platform TikTok. Anda dapat memilih platform lain besok pukul 00:00 WITA.'
  );

  const exhaustedTikTok = evaluateQuotaRequest({
    currentPlatform: 'TikTok',
    videosUsed: 100,
    requestedPlatform: 'TikTok',
  });
  assert.equal(exhaustedTikTok.allowed, false);
  assert.equal(exhaustedTikTok.status, 429);
  assert.equal(exhaustedTikTok.remaining, 0);
  assert.match(exhaustedTikTok.error ?? '', /100 video/);

  const exhaustedYouTube = evaluateQuotaRequest({
    currentPlatform: 'YouTube',
    videosUsed: 50,
    requestedPlatform: 'YouTube',
  });
  assert.equal(exhaustedYouTube.allowed, false);
  assert.equal(exhaustedYouTube.status, 429);
  assert.equal(exhaustedYouTube.remaining, 0);
  assert.match(exhaustedYouTube.error ?? '', /50 video/);
});

test('buildQuotaIdentity isolates logged-in users and combines guest cookie with hashed IP', () => {
  const loggedIn = buildQuotaIdentity({
    userId: 42,
    guestCookieId: 'guest-abc-1234',
    clientIp: '203.0.113.10',
  });
  assert.equal(loggedIn.primaryKey, 'user:42');
  assert.deepEqual(loggedIn.checkKeys, ['user:42']);
  assert.equal(loggedIn.newGuestCookieValue, null);

  const newGuest = buildQuotaIdentity({
    userId: null,
    guestCookieId: null,
    clientIp: '203.0.113.10',
    generateUuid: () => 'uuid-1111-2222',
  });
  assert.equal(newGuest.primaryKey, 'guest:uuid-1111-2222');
  assert.equal(newGuest.newGuestCookieValue, 'uuid-1111-2222');
  assert.deepEqual(newGuest.checkKeys, [
    'guest:uuid-1111-2222',
    `guest_ip:${hashClientIp('203.0.113.10')}`,
  ]);

  const returningGuest = buildQuotaIdentity({
    userId: null,
    guestCookieId: 'existing-cookie-id-123',
    clientIp: null,
  });
  assert.equal(returningGuest.primaryKey, 'guest:existing-cookie-id-123');
  assert.equal(returningGuest.newGuestCookieValue, null);
  assert.deepEqual(returningGuest.checkKeys, ['guest:existing-cookie-id-123']);
});

test('extractClientIp parses x-forwarded-for and x-real-ip safely', () => {
  const h1 = new Headers({ 'x-forwarded-for': '198.51.100.7, 10.0.0.1' });
  assert.equal(extractClientIp(h1), '198.51.100.7');

  const h2 = new Headers({ 'x-real-ip': '198.51.100.8' });
  assert.equal(extractClientIp(h2), '198.51.100.8');

  const h3 = new Headers();
  assert.equal(extractClientIp(h3), null);
});
