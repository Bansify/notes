// =============================================================================
// Shared Bansify account menu (hosted by Accounts, like Mail).
//
// Mail does not draw its own account menu: it loads
// `${accountsWebOrigin}/widget/account-menu.js` from Accounts and hands it
// the session state. The same sheet appears in Accounts, Store and Mail —
// one menu everywhere, owned by Accounts. Notes does the same: this loader
// fetches the widget script from the origin the Worker returned, and App
// falls back to the local AccountModal when the widget cannot load.
// =============================================================================

export interface AccountWidgetState {
  user: {
    username: string;
    email: string;
    name: string | null;
    avatarUrl: string | null;
  };
  accounts: Array<{
    id: string;
    authuser: number;
    username: string;
    name: string | null;
    email: string;
    avatarUrl: string | null;
    accountUrl: string;
  }>;
  authuser: number;
  accountUrl: string;
}

interface WidgetHandle {
  open: (state: AccountWidgetState, opts?: Record<string, unknown>) => void;
  close?: () => void;
}

declare global {
  interface Window {
    BansifyAccountMenu?: WidgetHandle;
  }
}

const loaded = new Map<string, Promise<WidgetHandle | null>>();

/**
 * Loads the Accounts-hosted account menu script. Resolves null when the
 * widget cannot load (offline, Accounts down) — callers use the local modal.
 */
export function loadAccountWidget(accountsWebOrigin: string): Promise<WidgetHandle | null> {
  const origin = accountsWebOrigin.replace(/\/+$/, '');
  const existing = loaded.get(origin);
  if (existing) return existing;

  const promise = new Promise<WidgetHandle | null>((resolve) => {
    if (typeof window === 'undefined') {
      resolve(null);
      return;
    }
    if (window.BansifyAccountMenu) {
      resolve(window.BansifyAccountMenu);
      return;
    }
    const script = document.createElement('script');
    script.src = `${origin}/widget/account-menu.js`;
    script.async = true;
    script.onload = () => resolve(window.BansifyAccountMenu ?? null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
    // Never hang the UI on a slow widget.
    window.setTimeout(() => resolve(window.BansifyAccountMenu ?? null), 4000);
  });

  loaded.set(origin, promise);
  return promise;
}
