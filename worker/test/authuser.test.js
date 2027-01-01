import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAuthUser, authUserFromRequest, authUserIndex } from '../src/authuser.js';

test('normalizeAuthUser accepts indices, slots and usernames', () => {
  assert.equal(normalizeAuthUser('0'), '0');
  // Accounts allows five browser slots (0..4, a..e).
  assert.equal(normalizeAuthUser('4'), '4');
  assert.equal(normalizeAuthUser('e'), 'e');
  assert.equal(normalizeAuthUser('a'), 'a');
  assert.equal(normalizeAuthUser('Pawan'), 'pawan');
  assert.equal(normalizeAuthUser('work@example.com'), 'work');
  assert.equal(normalizeAuthUser(2), '2');
});

test('normalizeAuthUser rejects anything unexpected', () => {
  assert.equal(normalizeAuthUser('5'), null);
  assert.equal(normalizeAuthUser('6'), null);
  // A single letter that is not a slot is still a valid username, so it stays.
  assert.equal(normalizeAuthUser('f'), 'f');
  assert.equal(normalizeAuthUser(''), null);
  assert.equal(normalizeAuthUser('abc!'), null);
  assert.equal(normalizeAuthUser(null), null);
  assert.equal(normalizeAuthUser(undefined), null);
  assert.equal(normalizeAuthUser({}), null);
});

test('authUserFromRequest prefers the header, then the query', () => {
  const withHeader = new Request('https://notes.bansify.com/api/session?u=1', {
    headers: { 'X-Gothwad-Authuser': '2' },
  });
  assert.equal(authUserFromRequest(withHeader), '2');

  const withQuery = new Request('https://notes.bansify.com/api/session?authuser=3');
  assert.equal(authUserFromRequest(withQuery), '3');

  const none = new Request('https://notes.bansify.com/api/session');
  assert.equal(authUserFromRequest(none), null);
});

test('authUserIndex maps selectors to numbers', () => {
  assert.equal(authUserIndex('0'), 0);
  assert.equal(authUserIndex('4'), 4);
  assert.equal(authUserIndex('a'), 0);
  assert.equal(authUserIndex(null), 0);
});
