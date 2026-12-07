// =============================================================================
// Multi-account switcher proxy (mirrors Bansify Mail worker/src/accounts.ts).
//
// Accounts owns the browser's signed-in slots (`a`..`f`) and active pointer.
// Notes never stores credentials — it forwards the browser's cookies + tab
// selector (`X-Gothwad-Authuser` / `X-Bansify-Authuser`), preserves rotated
// Set-Cookie headers, and returns the normalised account list.
// =============================================================================

import { HttpError } from './http.js';
import { keepAccountsCookies, parseAccounts } from './session.js';
import { MAX_AUTHUSER } from './authuser.js';

const UPSTREAM_TIMEOUT_MS = 5000;
const ACCOUNTS_MISSING = 'accounts_unavailable';
const SLOT_ID_RE = /^[a-f]$/;

function parseSwitchRequest(body) {
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'bad_request', 'Send { id } or { authuser }.');
  }
  const rawId = typeof body.id === 'string' ? body.id.trim().toLowerCase() : '';
  const id = rawId && SLOT_ID_RE.test(rawId) ? rawId : undefined;
  const rawAuthuser = body.authuser;
  const authuser =
    typeof rawAuthuser === 'number' &&
    Number.isInteger(rawAuthuser) &&
    rawAuthuser >= 0 &&
    rawAuthuser <= MAX_AUTHUSER
      ? rawAuthuser
      : undefined;
  if (!id && authuser === undefined) {
    throw new HttpError(400, 'bad_request', 'Send { id } or { authuser }.');
  }
  return { ...(id ? { id } : {}), ...(authuser !== undefined ? { authuser } : {}) };
}

function browserOrigin(request, config) {
  return request.headers.get('origin') || config.notesUrl;
}

async function callAccounts(request, config, path, opts = {}) {
  const cookie = request.headers.get('cookie');
  if (!cookie) {
    throw new HttpError(503, ACCOUNTS_MISSING, 'The account switcher needs a browser session.');
  }

  const headers = {
    cookie,
    accept: 'application/json',
    origin: browserOrigin(request, config),
  };
  if (opts.selector) {
    headers['x-gothwad-authuser'] = opts.selector;
    headers['x-bansify-authuser'] = opts.selector;
  }
  if (opts.body !== undefined) headers['content-type'] = 'application/json';

  let res;
  try {
    res = await fetch(`${config.authHubUrl}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      redirect: 'manual',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(503, 'auth_unavailable', 'Accounts is not reachable right now.');
  }

  keepAccountsCookies(request, res);

  if (res.status === 403) {
    throw new HttpError(403, 'bad_origin', 'Accounts rejected the request origin.');
  }
  if (res.status === 401) {
    throw new HttpError(401, 'unauthenticated', 'Please sign in.', {
      signinUrl: `${config.authSigninUrl}/signin?choose=1`,
    });
  }
  if (res.status >= 300 && res.status < 400) {
    throw new HttpError(
      503,
      'accounts_unexpected_response',
      'Accounts did not answer with a session Notes can read.',
    );
  }
  return res;
}

function buildPayload(config, body, selector) {
  const accounts = parseAccounts(body?.accounts, config);
  const rawActive = typeof body?.activeId === 'string' ? body.activeId.toLowerCase() : null;
  const activeId = rawActive && accounts.some((a) => a.id === rawActive) ? rawActive : accounts[0]?.id ?? null;
  const upstreamIndex = typeof body?.authuser === 'number' ? body.authuser : 0;
  const matched = accounts.findIndex((a) => a.id === activeId);
  let authuser = matched >= 0 ? matched : Math.min(Math.max(upstreamIndex, 0), Math.max(accounts.length - 1, 0));
  if (selector && /^\d$/.test(selector) && Number(selector) < accounts.length) {
    authuser = Number(selector);
  }
  const tabActiveId = accounts[authuser]?.id ?? activeId;
  return { activeId: tabActiveId, authuser, accounts };
}

/** GET /api/accounts */
export async function listAccounts(request, config, selector) {
  const res = await callAccounts(request, config, '/api/auth/accounts', { selector });
  if (res.status === 404) {
    return { activeId: null, authuser: null, accounts: [], unsupported: true };
  }
  if (!res.ok) {
    throw new HttpError(503, 'auth_unavailable', 'Accounts is not reachable right now.');
  }
  const body = await res.json().catch(() => null);
  return buildPayload(config, body, selector);
}

/** POST /api/accounts/switch  { id } | { authuser } */
export async function switchAccount(request, config, body, selector) {
  const target = parseSwitchRequest(body);
  const upstream = await callAccounts(request, config, '/api/auth/switch', {
    method: 'POST',
    body: target,
    selector,
  });

  if (upstream.status === 404) {
    throw new HttpError(503, ACCOUNTS_MISSING, 'Switching accounts is not available yet.');
  }
  if (upstream.status === 409) {
    const index = typeof target.authuser === 'number' ? target.authuser : null;
    throw new HttpError(
      409,
      'account_not_signed_in',
      'That account is signed out. Sign in again.',
      index === null ? {} : { authuser: index, reauthUrl: reauthUrl(config, index) },
    );
  }
  if (!upstream.ok) {
    throw new HttpError(503, 'auth_unavailable', 'Could not switch accounts right now.');
  }
  const payload = await upstream.json().catch(() => null);
  return buildPayload(config, payload);
}

/** POST /api/accounts/signout  { id } */
export async function signOutAccount(request, config, body, selector) {
  const { id } = parseSwitchRequest(body);
  if (!id) throw new HttpError(400, 'bad_request', 'Send { id }.');

  const upstream = await callAccounts(request, config, `/api/auth/accounts/${encodeURIComponent(id)}/signout`, {
    method: 'POST',
    selector,
  });

  if (upstream.status === 404) {
    throw new HttpError(503, ACCOUNTS_MISSING, 'Account switching is not available yet.');
  }
  if (!upstream.ok) {
    throw new HttpError(503, 'auth_unavailable', 'Could not sign that account out right now.');
  }

  const raw = await upstream.json().catch(() => null);
  const payload = buildPayload(config, raw);
  return { ...payload, signedOutAll: payload.accounts.length === 0 || raw?.signedOutAll === true };
}

/** POST /api/accounts/signout-all */
export async function signOutAllAccounts(request, config, selector) {
  const upstream = await callAccounts(request, config, '/api/auth/signout', { method: 'POST', selector });
  if (upstream.status === 404) {
    throw new HttpError(503, ACCOUNTS_MISSING, 'Account switching is not available yet.');
  }
  if (!upstream.ok) {
    throw new HttpError(503, 'auth_unavailable', 'Could not sign out right now.');
  }
  return { ok: true, signedOutAll: true };
}

/** Built from config only (never the request), so it cannot become an open redirect. */
export function addAccountUrl(config, session, nextIndex) {
  const index =
    typeof nextIndex === 'number' && Number.isInteger(nextIndex) && nextIndex >= 0 && nextIndex <= MAX_AUTHUSER
      ? nextIndex
      : Math.min(session?.accounts?.length ?? 0, MAX_AUTHUSER);
  const next = `${config.notesUrl}/u/${index}/`;
  const qs = new URLSearchParams({ add: '1', login: '1', authuser: String(index), next });
  return `${config.authSigninUrl}/signin?${qs.toString()}`;
}

export function addAccountResponse(config, session, nextIndex) {
  return new Response(null, {
    status: 302,
    headers: { location: addAccountUrl(config, session, nextIndex), 'cache-control': 'no-store' },
  });
}

export function reauthUrl(config, authuser, username) {
  const index = Math.min(Math.max(Number(authuser) || 0, 0), MAX_AUTHUSER);
  const qs = new URLSearchParams({
    login: '1',
    authuser: String(index),
    next: `${config.notesUrl}/u/${index}/`,
  });
  if (username) qs.set('username', username);
  return `${config.authSigninUrl}/signin?${qs.toString()}`;
}
