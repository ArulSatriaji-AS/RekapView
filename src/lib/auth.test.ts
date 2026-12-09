import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionToken,
  hashPassword,
  validateUsernameAndPassword,
  verifyPassword,
  verifySessionToken,
} from './auth';

test('hashPassword and verifyPassword use scrypt with random salt and constant-time check', () => {
  const hash1 = hashPassword('rahasia123');
  const hash2 = hashPassword('rahasia123');

  assert.notEqual(hash1, hash2);
  assert.ok(hash1.includes(':'));
  assert.equal(verifyPassword('rahasia123', hash1), true);
  assert.equal(verifyPassword('salahpassword', hash1), false);
  assert.equal(verifyPassword('rahasia123', 'invalid-hash'), false);
});

test('createSessionToken and verifySessionToken roundtrip valid tokens and reject tampered ones', () => {
  const token = createSessionToken({ id: 42, username: 'TimKonten' });
  const user = verifySessionToken(token);
  assert.deepEqual(user, { id: 42, username: 'TimKonten' });

  const tampered = token.slice(0, -4) + 'AAAA';
  assert.equal(verifySessionToken(tampered), null);
  assert.equal(verifySessionToken(''), null);
  assert.equal(verifySessionToken('bad.token.format'), null);
});

test('validateUsernameAndPassword rejects short or malformed inputs cleanly', () => {
  assert.equal(validateUsernameAndPassword('ab', '123456').ok, false);
  assert.equal(validateUsernameAndPassword('user@bad', '123456').ok, false);
  assert.equal(validateUsernameAndPassword('tim_konten', '12345').ok, false);

  const valid = validateUsernameAndPassword('  tim_konten ', 'passwordAman1');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.username, 'tim_konten');
  }
});
