import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';
import {
  listAccounts,
  switchAccount,
  signOutAccount,
  signOutAllAccounts,
  addAccountUrl,
  reauthUrl,
} from '../src/accounts.js';
import { HttpError } from '../src/http.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function cfg() {
  return readConfig({
    AUTH_HUB_URL: 'https://api.bansify.com',
    AUTH_SIGNIN_URL: 'https://accounts.bansify.com',
    NOTES_URL: 'https://notes.bansify.com',
    APP_DOMAIN: 'bansify.com',
  });
}

function cookieRequest(url = 'https://notes.bansify.com/api/accounts', method = 'GET') {
  return new Request(url, {
    method,
    headers: {
      cookie: 'gothwad_a=tok1; gothwad_b=tok2',
      origin: 'https://notes.bansify.com',
    },
  });
}

test('listAccounts returns normalised accounts and honours tab selector', async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        activeId: 'a',
        authuser: 0,
        accounts: [
          { id: 'a', username: 'pawan', first_name: 'Pawan', last_name: 'K' },
          { id: 'b', username: 'work', first_name: 'Work' },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

  const res = await listAccounts(cookieRequest(), cfg(), '1');
  assert.equal(res.authuser, 1);
  assert.equal(res.activeId, 'b');
  assert.equal(res.accounts.length, 2);
  assert.equal(res.accounts[1].email, 'work@bansify.com');
  assert.equal(res.accounts[1].accountUrl, 'https://accounts.bansify.com/u/1/me');
});

test('listAccounts marks unsupported when upstream returns 404', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 404 });
  const res = await listAccounts(cookieRequest(), cfg(), '0');
  assert.equal(res.unsupported, true);
  assert.deepEqual(res.accounts, []);
});

test('switchAccount validates body and surfaces 409 reauthUrl', async () => {
  await assert.rejects(
    () => switchAccount(cookieRequest(), cfg(), {}, '0'),
    (err) => err instanceof HttpError && err.status === 400,
  );

  globalThis.fetch = async () => new Response('{}', { status: 409 });
  await assert.rejects(
    () => switchAccount(cookieRequest(), cfg(), { authuser: 2 }, '0'),
    (err) =>
      err instanceof HttpError &&
      err.status === 409 &&
      err.extra.reauthUrl === 'https://accounts.bansify.com/signin?login=1&authuser=2&next=https%3A%2F%2Fnotes.bansify.com%2Fu%2F2%2F',
  );
});

test('signOutAccount forwards slot signout and computes signedOutAll', async () => {
  let calledPath = '';
  globalThis.fetch = async (url) => {
    calledPath = String(url);
    return new Response(JSON.stringify({ ok: true, accounts: [], signedOutAll: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const res = await signOutAccount(cookieRequest(), cfg(), { id: 'a' }, '0');
  assert.equal(calledPath, 'https://api.bansify.com/api/auth/accounts/a/signout');
  assert.equal(res.signedOutAll, true);
  assert.equal(res.accounts.length, 0);
});

test('signOutAllAccounts calls /api/auth/signout', async () => {
  let calledPath = '';
  globalThis.fetch = async (url) => {
    calledPath = String(url);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const res = await signOutAllAccounts(cookieRequest(), cfg(), '0');
  assert.equal(calledPath, 'https://api.bansify.com/api/auth/signout');
  assert.equal(res.signedOutAll, true);
});

test('addAccountUrl and reauthUrl build config-pinned links', () => {
  const c = cfg();
  assert.equal(
    addAccountUrl(c, { accounts: [{ id: 'a' }] }),
    'https://accounts.bansify.com/signin?add=1&login=1&authuser=1&next=https%3A%2F%2Fnotes.bansify.com%2Fu%2F1%2F',
  );
  assert.equal(
    reauthUrl(c, 1, 'work'),
    'https://accounts.bansify.com/signin?login=1&authuser=1&next=https%3A%2F%2Fnotes.bansify.com%2Fu%2F1%2F&username=work',
  );
});
