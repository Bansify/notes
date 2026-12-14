// =============================================================================
// Session resolution: "who is this request for?"
//
// Source of truth = Bansify Accounts (AUTH_HUB_URL). Notes never stores
// passwords and never mints its own login. Two paths, same rule as Mail:
//
//  1. Cookie path (normal web use): forward the browser's Cookie header to
//     GET {AUTH_HUB_URL}/api/auth/me. Accounts sets the cookies on
//     .bansify.com, so they reach this Worker on notes.bansify.com.
//  2. Bearer path (native clients, the Android app, and the current web
//     public client): GET {AUTH_HUB_URL}/oauth/userinfo with the access
//     token. The token must have been minted for THIS app
//     (client_id = `gothwad-notes`) AND carry the `notes` scope. A token
//     for another Bansify app is a 403, never a session.
//
// Status rule (same as Mail):
//   401/403 from Accounts = really signed out -> Notes 401 + signinUrl.
//   Anything else that Notes cannot read (3xx, HTML, missing authenticated
//   flag, unusable username, 5xx, timeout) = 503 with its own code, NEVER a
//   401. A 401 must mean "signed out", otherwise the browser bounces back to
//   the Accounts chooser in a loop.
//
// Email is DERIVED here as username@APP_DOMAIN (Accounts stores username only).
// =============================================================================

import { HttpError } from './http.js';
import { ACCEPTED_NOTES_OAUTH_CLIENT_IDS, NOTES_OAUTH_SCOPE } from './config.js';
import { authUserFromRequest, authUserIndex } from './authuser.js';

export const AUTH_UNAVAILABLE = 'auth_unavailable';
export const ACCOUNTS_UNEXPECTED_RESPONSE = 'accounts_unexpected_response';
export const ACCOUNTS_USER_INVALID = 'accounts_user_invalid';
export const INSUFFICIENT_SCOPE = 'insufficient_scope';

// Username rule: lowercase letters, digits, dot, dash, underscore. This keeps
// the derived email address safe to put in SQL filters and in the From header.
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function normalizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  const u = raw.trim().toLowerCase();
  return USERNAME_RE.test(u) ? u : null;
}

export function deriveEmail(username, appDomain) {
  return `${username}@${appDomain}`;
}

const UPSTREAM_TIMEOUT_MS = 5000;
const VERIFY_CACHE_SECONDS = 60;

// Accounts can rotate the refresh token on /auth/me and send new Set-Cookie
// headers. If we dropped them, the browser would keep a revoked refresh token
// and the user would be signed out of Accounts everywhere. So we remember the
// Accounts cookies per request, and index.js copies them to the browser.
const upstreamCookies = new WeakMap();

/** Returns (and clears) the Accounts cookies to pass on to the browser. */
export function takeUpstreamCookies(request) {
  const list = upstreamCookies.get(request) ?? [];
  upstreamCookies.delete(request);
  return list;
}

/** Only Accounts' own session cookies are forwarded (gothwad_* or bansify_*). */
export function keepAccountsCookies(request, res) {
  const h = res.headers;
  const all = h.getSetCookie ? h.getSetCookie() : [];
  const cookies = all.filter((c) => /^(?:gothwad|bansify)_[a-z0-9_]+=/i.test(c));
  if (cookies.length > 0) upstreamCookies.set(request, cookies);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function upstream(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(url, { headers, signal: controller.signal });
  } catch {
    throw new HttpError(503, AUTH_UNAVAILABLE, 'Accounts is not reachable right now.');
  } finally {
    clearTimeout(timer);
  }
}

function isSignedOut(status) {
  return status === 401 || status === 403;
}

function unexpectedResponseError(res) {
  return new HttpError(
    503,
    ACCOUNTS_UNEXPECTED_RESPONSE,
    'Accounts did not answer with a session Notes can read. This is an Accounts routing problem, not a signed-out user. Try again in a minute, or contact the admin.',
  );
}

function textOrNull(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Resolves the signed-in Bansify Account for this request, or null when the
 * browser is really signed out. Throws HttpError(503) when Accounts cannot
 * be read - never a 401 for a broken handoff.
 */
async function resolveSessionUncached(request, env, config) {
  // Dev-only bypass for local testing without Accounts. Never in production.
  if (config.devAuthUsername) {
    const username = normalizeUsername(config.devAuthUsername);
    if (!username) throw new HttpError(500, 'bad_dev_user', 'DEV_AUTH_USERNAME is invalid.');
    return {
      username,
      email: deriveEmail(username, config.appDomain),
      name: null,
      firstName: '',
      lastName: '',
      avatarUrl: null,
      authuser: 0,
      activeId: null,
      accounts: [],
      accountUrl: `${config.authSigninUrl}/me`,
      accountsWebOrigin: config.authSigninUrl,
      source: 'dev',
    };
  }

  const cookie = request.headers.get('cookie');
  const auth = request.headers.get('authorization');

  if (auth && /^bearer\s+/i.test(auth)) {
    return resolveBearer(request, env, config, auth);
  }
  if (cookie) {
    return resolveCookie(request, cookie, config);
  }
  return null;
}

async function resolveBearer(request, env, config, authHeader) {
  const token = authHeader.replace(/^bearer\s+/i, '').trim();
  if (!token) return null;

  // Short KV cache (60 s) keeps the upstream verification off the hot path
  // without trusting a stale token for long. Same as the original Worker.
  const cacheKey = `acct:${await sha256Hex(token)}`;
  if (env.VAULT) {
    try {
      const cached = await env.VAULT.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.username) {
          return { ...parsed, source: 'bearer', cached: true };
        }
      }
    } catch {
      // A cache miss is never a failure; fall through to the provider.
    }
  }

  const res = await upstream(`${config.authHubUrl}/oauth/userinfo`, {
    authorization: `Bearer ${token}`,
    accept: 'application/json',
  });

  if (isSignedOut(res.status)) return null;
  if (!res.ok) throw new HttpError(503, AUTH_UNAVAILABLE, 'Accounts is not reachable right now.');

  const info = await res.json().catch(() => null);
  if (!info || typeof info !== 'object') throw unexpectedResponseError(res);

  const username = normalizeUsername(info.preferred_username || info.username || '');
  if (!username) {
    throw new HttpError(503, ACCOUNTS_USER_INVALID, 'Your Bansify Account is signed in, but Notes could not read your username. Try again in a minute, or contact the admin.');
  }

  const clientId = String(info.client_id || info.aud || '');
  if (clientId && !ACCEPTED_NOTES_OAUTH_CLIENT_IDS.has(clientId)) {
    throw new HttpError(403, INSUFFICIENT_SCOPE, 'This token was minted for a different Bansify app.');
  }
  const scopes = String(info.scope || info.scopes || '').split(/\s+/).filter(Boolean);
  if (scopes.length > 0 && !scopes.includes(NOTES_OAUTH_SCOPE)) {
    throw new HttpError(403, INSUFFICIENT_SCOPE, 'This token does not carry the notes scope.');
  }

  const fullName = textOrNull(info.name);
  const parts = fullName ? fullName.split(/\s+/) : [];
  const session = {
    username,
    email: textOrNull(info.email) || deriveEmail(username, config.appDomain),
    name: fullName,
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' ') || '',
    avatarUrl: textOrNull(info.picture) || textOrNull(info.avatar_url),
    authuser: 0,
    activeId: null,
    accounts: [],
    accountUrl: `${config.authSigninUrl}/me`,
    accountsWebOrigin: config.authSigninUrl,
    source: 'bearer',
  };

  if (env.VAULT) {
    try {
      await env.VAULT.put(cacheKey, JSON.stringify(session), { expirationTtl: VERIFY_CACHE_SECONDS });
    } catch {
      // Caching is best-effort only.
    }
  }
  return session;
}

async function resolveCookie(request, cookie, config) {
  const selector = authUserFromRequest(request);
  const headers = { cookie, accept: 'application/json' };
  if (selector) {
    // Accounts reads X-Gothwad-Authuser today and tolerates the new name too.
    headers['x-gothwad-authuser'] = selector;
    headers['x-bansify-authuser'] = selector;
  }

  const res = await upstream(`${config.authHubUrl}/api/auth/me`, headers);
  keepAccountsCookies(request, res);

  // Only 401/403 means Accounts checked and the user really is signed out.
  if (isSignedOut(res.status)) return null;
  if (!res.ok) throw new HttpError(503, AUTH_UNAVAILABLE, 'Accounts is not reachable right now.');

  const body = await res.json().catch(() => null);
  if (!body || typeof body.authenticated !== 'boolean') {
    throw unexpectedResponseError(res);
  }
  if (!body.authenticated) return null;

  const username = normalizeUsername(body.user?.username);
  if (!username) {
    throw new HttpError(503, ACCOUNTS_USER_INVALID, 'Your Bansify Account is signed in, but Notes could not read your username. Try again in a minute, or contact the admin.');
  }

  const firstName = typeof body.user?.first_name === 'string' ? body.user.first_name.trim() : '';
  const lastName = typeof body.user?.last_name === 'string' ? body.user.last_name.trim() : '';
  const name = `${firstName} ${lastName}`.trim() || null;
  const avatarUrl = textOrNull(body.user?.avatar_url) ?? textOrNull(body.user?.avatarUrl);

  const accounts = parseAccounts(body.accounts, config);
  const upstreamIndex = typeof body.authuser === 'number' ? body.authuser : authUserIndex(selector);
  const activeId = typeof body.activeId === 'string' ? body.activeId.toLowerCase() : null;
  const matched = accounts.findIndex((a) => a.id === activeId);
  const authuser = matched >= 0 ? matched : Math.min(Math.max(upstreamIndex, 0), Math.max(accounts.length - 1, 0));
  const account = accounts[authuser] || null;

  return {
    username,
    email: deriveEmail(username, config.appDomain),
    name,
    firstName,
    lastName,
    avatarUrl,
    authuser,
    activeId: account?.id ?? activeId,
    accounts,
    accountUrl: account?.accountUrl ?? `${config.authSigninUrl}/u/${authuser}/me`,
    accountsWebOrigin: config.authSigninUrl,
    source: 'cookie',
  };
}

export function parseAccounts(raw, config) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && i <= 5; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const username = normalizeUsername(entry.username);
    if (!username) continue;
    const firstName = typeof entry.first_name === 'string' ? entry.first_name.trim() : '';
    const lastName = typeof entry.last_name === 'string' ? entry.last_name.trim() : '';
    const name = `${firstName} ${lastName}`.trim() || textOrNull(entry.name);
    out.push({
      id: typeof entry.id === 'string' ? entry.id.toLowerCase() : String.fromCharCode(97 + i),
      authuser: i,
      username,
      name,
      firstName,
      lastName,
      email: deriveEmail(username, config.appDomain),
      avatarUrl: textOrNull(entry.avatar_url) ?? textOrNull(entry.avatarUrl),
      accountUrl: `${config.authSigninUrl}/u/${i}/me`,
      lastUsedAt: textOrNull(entry.last_used_at) ?? textOrNull(entry.lastUsedAt),
    });
  }
  return out;
}

/** Browser-facing sign-in link (Accounts web app). */
export function signinBaseUrl(config) {
  return config.authSigninUrl;
}

const sessionByRequest = new WeakMap();

/**
 * The same request resolved its session more than once: the route handler, then
 * the retention pass after every write. That meant two /api/auth/me calls per
 * write. The promise is cached per Request object, so the second caller reuses it.
 */
export function resolveSession(request, env, config) {
  if (!sessionByRequest.has(request)) {
    sessionByRequest.set(request, resolveSessionUncached(request, env, config));
  }
  return sessionByRequest.get(request);
}
