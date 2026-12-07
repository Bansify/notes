// =============================================================================
// Bansify Notes Worker config + env typing.
//
// Why: domains and URLs come from env, so moving Notes to another domain is a
// `wrangler.toml` change and not a code change. The defaults below only keep a
// bare deployment (e.g. `wrangler dev`) from breaking silently; the live
// deployment always sets the real values.
//
// Two Accounts URLs, because Accounts answers differently per host (same rule
// as Bansify Mail):
//   AUTH_HUB_URL     base for every SERVER-side Accounts call
//                    (/api/auth/me, /oauth/userinfo). It must be a host that
//                    reaches the Accounts Worker (its Custom Domain,
//                    https://api.bansify.com).
//   AUTH_SIGNIN_URL  base for browser-facing links only (sign-in redirect,
//                    accountUrl, account widget). Optional; falls back to
//                    AUTH_HUB_URL when unset.
//
// Storage is Cloudflare D1 (`[[d1_databases]] binding = "DB"`), not Supabase —
// exactly like Mail and Browser, so one Bansify Account unlocks every app with
// no vendor lock-in. No secrets live in this file; the only secret this Worker
// could ever need is none (auth is verified against Accounts, never stored).
// =============================================================================

export const NOTES_OAUTH_CLIENT_ID = 'gothwad-notes';
export const ACCEPTED_NOTES_OAUTH_CLIENT_IDS = new Set([
  'gothwad-notes',
  'bansify-notes',
]);
export const NOTES_OAUTH_SCOPE = 'notes';

const DEFAULT_APP_DOMAIN = 'bansify.com';
const DEFAULT_AUTH_HUB_URL = 'https://api.bansify.com';
const DEFAULT_NOTES_URL = 'https://notes.bansify.com';

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

function toPositiveInt(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Reads public config from the Worker env (wrangler.toml [vars]).
 * Never throws: a missing var falls back to the production default.
 */
export function readConfig(env = {}) {
  const isProduction = env.ENVIRONMENT !== 'development';
  const notesUrl = stripTrailingSlash((env.NOTES_URL || DEFAULT_NOTES_URL).trim());
  const authHubUrl = stripTrailingSlash((env.AUTH_HUB_URL || DEFAULT_AUTH_HUB_URL).trim());

  const extraOrigins = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => stripTrailingSlash(s.trim()))
    .filter(Boolean);

  return {
    appDomain: (env.APP_DOMAIN || DEFAULT_APP_DOMAIN).trim().toLowerCase(),
    authHubUrl,
    // Falls back to AUTH_HUB_URL so a deployment that only sets AUTH_HUB_URL
    // keeps working (one Accounts host for both roles).
    authSigninUrl: stripTrailingSlash(env.AUTH_SIGNIN_URL?.trim() || authHubUrl),
    notesUrl,
    allowedOrigins: [notesUrl, 'https://bansifynotes.pages.dev', ...extraOrigins],
    isProduction,
    // Per-note JSON cap. D1 rejects rows above 2 MB, so stay well under it.
    maxNoteBytes: toPositiveInt(env.MAX_NOTE_BYTES, 1_500_000),
    // Whole-vault compat cap (PUT /api/vault), 5 MB like the original Worker.
    maxVaultBytes: toPositiveInt(env.MAX_VAULT_BYTES, 5 * 1024 * 1024),
    // Fair-use quota per mailbox, 50 MB like Mail.
    quotaBytes: toPositiveInt(env.QUOTA_BYTES, 50 * 1024 * 1024),
    // Dev bypass: only ever honoured outside production.
    devAuthUsername:
      !isProduction && env.DEV_AUTH_USERNAME ? String(env.DEV_AUTH_USERNAME).trim().toLowerCase() : null,
  };
}

/**
 * Which settings this Worker instance can actually see. Booleans only — never
 * a value, never a prefix, never a length. `/health` returns this so a var a
 * deploy removed is obvious right away instead of surfacing as a 503 later.
 */
export function configStatus(env = {}) {
  return {
    d1Binding: Boolean(env.DB),
    kvBinding: Boolean(env.VAULT),
    authHubUrl: Boolean(env.AUTH_HUB_URL?.trim()),
    devAuth: Boolean(env.DEV_AUTH_USERNAME?.trim()),
  };
}
