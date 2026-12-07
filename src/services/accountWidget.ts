// =============================================================================
// Loader for the shared Bansify account widget (hosted once by Accounts).
//
// Exact same pattern as Bansify Mail (`src/services/accountWidget.ts`):
// Accounts publishes an ES module at `${accountsWebOrigin}/widget/account-menu.js`
// exporting `open / update / close / isOpen` under `BansifyAccountMenu` or the
// live wire name `GothwadAccountMenu`. Reading both and loading via dynamic ES
// module import ensures the exact same OneGoogle-style account sheet renders in
// Notes, Mail, Store and Accounts.
// =============================================================================

export interface AccountWidget {
  open?: (state?: unknown, opts?: unknown) => void;
  update?: (state?: unknown, opts?: unknown) => void;
  close?: () => void;
  isOpen?: () => boolean;
}

export const WIDGET_PATH = '/widget/account-menu.js';
const LOAD_TIMEOUT_MS = 5000;

let loaded: AccountWidget | null = null;
let inFlight: { url: string; promise: Promise<AccountWidget | null> } | null = null;
let lastError: string | null = null;

type WidgetGlobal = {
  BansifyAccountMenu?: AccountWidget;
  GothwadAccountMenu?: AccountWidget;
  window?: WidgetGlobal;
};

const menuGlobal = (): WidgetGlobal =>
  (globalThis as WidgetGlobal).window ?? (globalThis as WidgetGlobal);

export const WIDGET_GLOBAL_KEYS = ['BansifyAccountMenu', 'GothwadAccountMenu'] as const;

export function pickAccountWidget(source: WidgetGlobal | null | undefined): AccountWidget | null {
  if (!source) return null;
  for (const key of WIDGET_GLOBAL_KEYS) {
    const candidate = source[key];
    if (candidate && typeof candidate === 'object') return candidate;
  }
  return null;
}

function normalizeOrigin(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '');
}

export function accountWidgetUrl(accountsWebOrigin: string): string {
  const origin = normalizeOrigin(accountsWebOrigin);
  if (!origin) return WIDGET_PATH;
  const page = (globalThis as { location?: { host?: string } }).location;
  try {
    return page?.host && new URL(origin).host === page.host
      ? WIDGET_PATH
      : `${origin}${WIDGET_PATH}`;
  } catch {
    return `${origin}${WIDGET_PATH}`;
  }
}

export function loadedAccountWidget(): AccountWidget | null {
  if (loaded) return loaded;
  return pickAccountWidget(menuGlobal());
}

export function accountWidgetError(): string | null {
  return lastError;
}

function usable(mod: unknown): AccountWidget | null {
  return pickAccountWidget(mod as WidgetGlobal | null) ?? pickAccountWidget(menuGlobal());
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function loadAccountWidget(accountsWebOrigin: string): Promise<AccountWidget | null> {
  const already = loadedAccountWidget();
  if (already) {
    loaded = already;
    return Promise.resolve(already);
  }

  const url = accountWidgetUrl(accountsWebOrigin);
  if (inFlight && inFlight.url === url) return inFlight.promise;

  lastError = null;
  const promise = withTimeout(import(/* @vite-ignore */ url), LOAD_TIMEOUT_MS)
    .then((mod) => {
      const api = usable(mod);
      if (!api) {
        lastError = 'The account widget loaded but exported no menu.';
        return null;
      }
      loaded = api;
      return api;
    })
    .catch((err: unknown) => {
      lastError = err instanceof Error ? err.message : 'The account widget could not be loaded.';
      return null;
    })
    .finally(() => {
      inFlight = null;
    });

  inFlight = { url, promise };
  return promise;
}

/** Warms the module in the background once we know who is signed in. */
export function preloadAccountWidget(accountsWebOrigin: string): void {
  if (typeof window === 'undefined' || !normalizeOrigin(accountsWebOrigin)) return;
  const start = () => void loadAccountWidget(accountsWebOrigin);
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: unknown) => number })
    .requestIdleCallback;
  if (typeof idle === 'function') idle(start, { timeout: 2000 });
  else setTimeout(start, 600);
}

export type OpenAccountWidgetResult =
  | { ok: true }
  | { ok: false; reason: 'not_loaded' | 'no_open'; message: string };

export async function openAccountWidget(
  accountsWebOrigin: string,
  state: unknown,
  opts: unknown,
): Promise<OpenAccountWidgetResult> {
  const api = await loadAccountWidget(accountsWebOrigin);
  if (!api) {
    return {
      ok: false,
      reason: 'not_loaded',
      message: lastError ?? 'The account widget is unavailable.',
    };
  }
  if (typeof api.open !== 'function') {
    return {
      ok: false,
      reason: 'no_open',
      message: 'The account widget has no open() method.',
    };
  }
  api.open(state, opts);
  return { ok: true };
}

export function updateAccountWidget(state: unknown, opts: unknown): void {
  const api = loadedAccountWidget();
  if (!api || typeof api.update !== 'function') return;
  api.update(state, opts);
}

export function closeAccountWidget(): void {
  const api = loadedAccountWidget();
  if (api && typeof api.close === 'function') api.close();
}
