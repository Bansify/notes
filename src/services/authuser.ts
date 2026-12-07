// =============================================================================
// Per-tab account selector (`authuser`) for the web app.
//
// Same contract as Bansify Mail (src/services/authuser.ts):
//   /u/0/, /u/1/ ...            canonical (0..5)
//   /notes/u/1/                 alias
//   /?authuser=1, /?u=1         query fallback
//
// Each tab owns one account, and every API call carries the selector so the
// Worker asks Accounts for THAT slot without touching the browser-wide cookie.
// =============================================================================

export const MAX_AUTHUSER = 5;

const INDEX_RE = /^\d$/;
const SLOT_RE = /^[a-f]$/;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Normalises a selector to "0".."5", a slot letter, or a username. */
export function normalizeAuthUser(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (INDEX_RE.test(value)) return Number(value) <= MAX_AUTHUSER ? value : null;
  if (SLOT_RE.test(value)) return value;
  const local = value.includes('@') ? value.split('@')[0] : value;
  return USERNAME_RE.test(local) ? local : null;
}

/** `/u/2/` or `/notes/u/2/` -> "2". Null when the path carries no index. */
function selectorFromPath(pathname: string): string | null {
  const match = /^\/(?:notes\/)?u\/(\d)(?:\/|$)/.exec(pathname);
  return match ? normalizeAuthUser(match[1]) : null;
}

/** The selector for this tab: `/u/<n>/` in the path, else `?authuser=` / `?u=`, else "0". */
export function currentAuthUser(): string {
  try {
    const fromPath = selectorFromPath(window.location.pathname);
    if (fromPath !== null) return fromPath;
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
export function authUserHeaders(selector = currentAuthUser()): Record<string, string> {
  return {
    'X-Gothwad-Authuser': selector,
    'X-Bansify-Authuser': selector,
  };
}

/** Canonical path for an account slot (`/u/0/`, `/u/1/`, ...). */
export function authUserPath(index: number): string {
  const clamped = Number.isInteger(index) ? Math.min(Math.max(index, 0), MAX_AUTHUSER) : 0;
  return `/u/${clamped}/`;
}

/** Account change in the same tab: pushes a history entry so Back works. */
export function navigateToAccount(index: number): void {
  const next = `${authUserPath(index)}${window.location.hash}`;
  if (`${window.location.pathname}${window.location.hash}` !== next) {
    window.history.pushState({ authuser: index }, '', next);
  }
}

/** Listen for Back/Forward between `/u/0/` and `/u/1/`. */
export function onUrlAccountChange(handler: (selector: string) => void): () => void {
  const listener = () => handler(currentAuthUser());
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}
