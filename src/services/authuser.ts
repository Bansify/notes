// =============================================================================
// Per-tab account selector (`authuser`) for the web app.
//
// Google's Gmail puts the account in the URL: /u/0/, /u/1/ ... Each tab owns
// one account, and every API call carries the selector so the Worker can ask
// Accounts for THAT slot without touching the browser-wide active cookie.
// Same contract as Bansify Mail (src/services/authuser.ts).
// =============================================================================

const INDEX_RE = /^\d$/;
const SLOT_RE = /^[a-f]$/;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Normalises a selector to "0".."5", a slot letter, or a username. */
export function normalizeAuthUser(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (INDEX_RE.test(value)) return Number(value) <= 5 ? value : null;
  if (SLOT_RE.test(value)) return value;
  const local = value.includes('@') ? value.split('@')[0] : value;
  return USERNAME_RE.test(local) ? local : null;
}

/** The selector for this tab: ?authuser= / ?u= in the URL, else "0". */
export function currentAuthUser(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return (
      normalizeAuthUser(params.get('authuser')) ??
      normalizeAuthUser(params.get('u')) ??
      '0'
    );
  } catch {
    return '0';
  }
}

/** Headers the Worker forwards to Accounts (both spellings, like Mail). */
export function authUserHeaders(): Record<string, string> {
  const selector = currentAuthUser();
  return {
    'X-Gothwad-Authuser': selector,
    'X-Bansify-Authuser': selector,
  };
}
