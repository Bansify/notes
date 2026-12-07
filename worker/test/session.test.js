import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';
import { resolveSession, normalizeUsername, deriveEmail } from '../src/session.js';
import { HttpError } from '../src/http.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function fakeEnv() {
  return {
    VAULT: {
      get: async () => null,
      put: async () => {},
    },
  };
}

function bearerRequest() {
  return new Request('https://notes.bansify.com/api/session?meta=0', {
    headers: { Authorization: 'Bearer test-token' },
  });
}

function stubUserinfo(body, status = 200) {
  globalThis.fetch = async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
}

test('normalizeUsername and deriveEmail follow the Mail rule', () => {
  assert.equal(normalizeUsername('Pawan'), 'pawan');
  assert.equal(normalizeUsername('bad name!'), null);
  assert.equal(deriveEmail('pawan', 'bansify.com'), 'pawan@bansify.com');
});

test('bearer session resolves for the notes client with the notes scope', async () => {
  stubUserinfo({
    sub: 'u1',
    preferred_username: 'pawan',
    name: 'Pawan Bansify',
    email: 'pawan@bansify.com',
    client_id: 'gothwad-notes',
    scope: 'profile email notes offline_access',
  });
  const session = await resolveSession(bearerRequest(), fakeEnv(), readConfig({}));
  assert.equal(session.username, 'pawan');
  assert.equal(session.email, 'pawan@bansify.com');
  assert.equal(session.name, 'Pawan Bansify');
  assert.equal(session.source, 'bearer');
});

test('bearer session rejects a token minted for another app', async () => {
  stubUserinfo({ sub: 'u1', preferred_username: 'pawan', client_id: 'gothwad-mail', scope: 'mail' });
  await assert.rejects(
    () => resolveSession(bearerRequest(), fakeEnv(), readConfig({})),
    (err) => err instanceof HttpError && err.code === 'insufficient_scope' && err.status === 403,
  );
});

test('bearer session rejects a token without the notes scope', async () => {
  stubUserinfo({ sub: 'u1', preferred_username: 'pawan', client_id: 'gothwad-notes', scope: 'profile email' });
  await assert.rejects(
    () => resolveSession(bearerRequest(), fakeEnv(), readConfig({})),
    (err) => err instanceof HttpError && err.code === 'insufficient_scope',
  );
});

test('signed-out Accounts answers null (never a 401 loop)', async () => {
  stubUserinfo({ error: 'invalid_token' }, 401);
  const session = await resolveSession(bearerRequest(), fakeEnv(), readConfig({}));
  assert.equal(session, null);
});

test('a broken Accounts handoff is a 503, never a 401', async () => {
  globalThis.fetch = async () => new Response('<html>not json</html>', { status: 200 });
  await assert.rejects(
    () => resolveSession(bearerRequest(), fakeEnv(), readConfig({})),
    (err) => err instanceof HttpError && err.status === 503 && err.code === 'accounts_unexpected_response',
  );
});

test('no credentials at all resolves to null', async () => {
  const session = await resolveSession(
    new Request('https://notes.bansify.com/api/session?meta=0'),
    fakeEnv(),
    readConfig({}),
  );
  assert.equal(session, null);
});
