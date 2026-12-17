import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_VIDEO_LIMIT,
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

test('evaluateQuotaRequest enforces 1 platform per day and max 50 videos per day', () => {
  const unused = evaluateQuotaRequest({
    currentPlatform: null,
    videosUsed: 0,
    requestedPlatform: 'TikTok',
    requestedCount: 50,
  });
  assert.equal(unused.allowed, true);
  assert.equal(unused.remaining, 50);
  assert.equal(unused.limitToFetch, 50);

  const samePlatformPartial = evaluateQuotaRequest({
    currentPlatform: 'TikTok',
    videosUsed: 35,
    requestedPlatform: 'TikTok',
    requestedCount: 50,
  });
  assert.equal(samePlatformPartial.allowed, true);
  assert.equal(samePlatformPartial.remaining, 15);
  assert.equal(samePlatformPartial.limitToFetch, 15);

  const otherPlatform = evaluateQuotaRequest({
    currentPlatform: 'TikTok',
    videosUsed: 12,
    requestedPlatform: 'YouTube',
  });
  assert.equal(otherPlatform.allowed, false);
  assert.equal(otherPlatform.status, 429);
  assert.equal(
    otherPlatform.error,
    'Kuota hari ini sudah terkunci untuk platform TikTok. Anda dapat memilih platform lain besok pukul 00:00 WITA.'
  );

  const exhausted = evaluateQuotaRequest({
    currentPlatform: 'YouTube',
    videosUsed: DAILY_VIDEO_LIMIT,
    requestedPlatform: 'YouTube',
  });
  assert.equal(exhausted.allowed, false);
  assert.equal(exhausted.status, 429);
  assert.equal(exhausted.remaining, 0);
  assert.match(exhausted.error ?? '', /50 video/);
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
