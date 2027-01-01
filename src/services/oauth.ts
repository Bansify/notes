// =============================================================================
// Bansify Account sign-in for Notes - OAuth 2.0 + PKCE (S256).
//
// Mirrors how the rest of the ecosystem signs in: the browser holds a public
// client (no secret), the Accounts provider issues short-lived access tokens,
// and PKCE proves the same browser that started the flow is the one that
// finishes it.
//
//   GET  https://api.bansify.com/oauth/authorize   (consent, redirects back)
//   POST https://api.bansify.com/oauth/token       (code -> tokens, refresh)
//   GET  https://api.bansify.com/oauth/userinfo    (who is signed in)
//   POST https://api.bansify.com/oauth/revoke      (sign out this client)
//
// Tokens live in localStorage: Notes works offline, so the vault and its
// session have to survive a reload without a network round trip.
// =============================================================================

export const AUTH_BASE = 'https://api.bansify.com';
export const CLIENT_ID = 'gothwad-notes';
export const OAUTH_SCOPE = 'profile email notes offline_access';

const TOKENS_KEY = 'bansify_notes_tokens_v1';
const PKCE_KEY = 'bansify_notes_pkce_v1';
const VERIFIER_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
/** Refresh a minute early so a request never leaves with an expiring token. */
const EXPIRY_SKEW_MS = 60_000;

export interface AccountUser {
  sub: string;
  username?: string;
  name?: string;
  email?: string;
  picture?: string | null;
}

export interface StoredTokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope: string;
  token_type: string;
}

export function redirectUri(): string {
  return `${window.location.origin}/oauth/callback`;
}

function randomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += VERIFIER_ALPHABET[bytes[i] % VERIFIER_ALPHABET.length];
  }
  return out;
}

function base64Url(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i += 1) binary += String.fromCharCode(view[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** S256: base64url(sha256(verifier)) - 43 chars, exactly what Accounts accepts. */
async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(digest);
}

function readTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(TOKENS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTokens;
    return parsed && parsed.access_token ? parsed : null;
  } catch {
    return null;
  }
}

function writeTokens(tokens: StoredTokens | null): void {
  try {
    if (!tokens) localStorage.removeItem(TOKENS_KEY);
    else localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  } catch {
    // Private mode with storage disabled: the session stays in memory only.
  }
}

function toStoredTokens(payload: Record<string, unknown>): StoredTokens {
  const expiresIn = Number(payload.expires_in) || 3600;
  return {
    access_token: String(payload.access_token || ''),
    refresh_token: payload.refresh_token ? String(payload.refresh_token) : undefined,
    expires_at: Date.now() + expiresIn * 1000,
    scope: String(payload.scope || OAUTH_SCOPE),
    token_type: String(payload.token_type || 'Bearer'),
  };
}

/** Sends the browser to Accounts; returns to /oauth/callback on the same origin. */
export async function startSignIn(next?: string): Promise<void> {
  const verifier = randomString(64);
  const state = randomString(32);
  const challenge = await codeChallenge(verifier);

  sessionStorage.setItem(
    PKCE_KEY,
    JSON.stringify({ verifier, state, next: next || '/', startedAt: Date.now() })
  );

  const url = new URL(`${AUTH_BASE}/oauth/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('scope', OAUTH_SCOPE);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);

  window.location.assign(url.toString());
}

async function tokenRequest(body: Record<string, string>): Promise<StoredTokens> {
  const response = await fetch(`${AUTH_BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...body }).toString(),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || !payload.access_token) {
    const code = String(payload.error || response.status);
    throw new Error(`token_request_failed:${code}`);
  }
  return toStoredTokens(payload);
}

/**
 * Finishes a sign-in that came back from Accounts. Returns null when the URL
 * carries no callback, so a normal page load is untouched.
 */
export async function completeSignIn(search = window.location.search): Promise<AccountUser | null> {
  const params = new URLSearchParams(search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const error = params.get('error');
  if (!code && !error) return null;

  let pending: { verifier: string; state: string; next: string } | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null');
  } catch {
    pending = null;
  }
  sessionStorage.removeItem(PKCE_KEY);

  if (error) throw new Error(`sign_in_${error}`);
  if (!pending || !returnedState || pending.state !== returnedState) {
    throw new Error('sign_in_state_mismatch');
  }

  const tokens = await tokenRequest({
    grant_type: 'authorization_code',
    code: code as string,
    redirect_uri: redirectUri(),
    code_verifier: pending.verifier,
  });
  writeTokens(tokens);

  const user = await fetchUserInfo(tokens.access_token);
  return user;
}

export async function fetchUserInfo(accessToken: string): Promise<AccountUser> {
  const response = await fetch(`${AUTH_BASE}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`userinfo_failed:${response.status}`);
  const info = (await response.json()) as Record<string, unknown>;
  return {
    sub: String(info.sub || ''),
    username: info.preferred_username ? String(info.preferred_username) : undefined,
    name: info.name ? String(info.name) : undefined,
    email: info.email ? String(info.email) : undefined,
    picture: info.picture ? String(info.picture) : null,
  };
}

/**
 * One refresh at a time. The refresh token is single-use, so two requests that
 * both see an expired access token would race: the first rotates the token and
 * the second is answered with `invalid_grant`, which used to clear the session
 * and sign the person out.
 */
let refreshInFlight: Promise<string | null> | null = null;

/** A valid access token, refreshed first when it is about to expire. */
export async function getAccessToken(): Promise<string | null> {
  const tokens = readTokens();
  if (!tokens) return null;
  if (tokens.expires_at - EXPIRY_SKEW_MS > Date.now()) return tokens.access_token;
  if (!tokens.refresh_token) {
    writeTokens(null);
    return null;
  }

  // Capture it: narrowing on `tokens.refresh_token` does not survive into the closure.
  const refreshToken = tokens.refresh_token;

  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const refreshed = await tokenRequest({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        });
        // A response without an access token is not a session.
        const token = refreshed.access_token;
        if (!token) {
          writeTokens(null);
          return null;
        }
        writeTokens(refreshed);
        return token;
      } catch (err) {
        // Only a rejected grant ends the session. A network blip or a 5xx must
        // not, or a flaky connection would log the person out.
        const message = err instanceof Error ? err.message : String(err);
        if (/invalid_grant/i.test(message)) writeTokens(null);
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

/** Revokes this client's grant, then clears the local session either way. */
export async function signOut(): Promise<void> {
  const tokens = readTokens();
  writeTokens(null);
  if (!tokens) return;
  try {
    await fetch(`${AUTH_BASE}/oauth/revoke`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokens.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ client_id: CLIENT_ID }),
    });
  } catch {
    // Offline sign-out still clears the browser; the token expires on its own.
  }
}

export function hasStoredSession(): boolean {
  return !!readTokens();
}
