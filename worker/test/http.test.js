import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';
import { assertSafeWrite, corsHeaders, HttpError } from '../src/http.js';

const config = readConfig({});

test('bearer writes are exempt from the CSRF origin check', () => {
  const request = new Request('https://notes.bansify.com/api/notes', {
    method: 'POST',
    headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' },
  });
  assert.doesNotThrow(() => assertSafeWrite(request, config));
});

test('cookie writes need our origin and JSON content-type', () => {
  const badOrigin = new Request('https://notes.bansify.com/api/notes', {
    method: 'POST',
    headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
  });
  assert.throws(
    () => assertSafeWrite(badOrigin, config),
    (err) => err instanceof HttpError && err.code === 'bad_origin',
  );

  const formPost = new Request('https://notes.bansify.com/api/notes', {
    method: 'POST',
    headers: { Origin: 'https://notes.bansify.com', 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  assert.throws(
    () => assertSafeWrite(formPost, config),
    (err) => err instanceof HttpError && err.code === 'unsupported_media_type',
  );

  const good = new Request('https://notes.bansify.com/api/notes', {
    method: 'POST',
    headers: { Origin: 'https://notes.bansify.com', 'Content-Type': 'application/json' },
  });
  assert.doesNotThrow(() => assertSafeWrite(good, config));
});

test('CORS only reflects allow-listed origins', () => {
  assert.equal(corsHeaders('https://notes.bansify.com', config)['access-control-allow-origin'], 'https://notes.bansify.com');
  assert.deepEqual(corsHeaders('https://evil.example', config), {});
  assert.deepEqual(corsHeaders(null, config), {});
});
