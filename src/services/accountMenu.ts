// =============================================================================
// Maps Notes' state onto the shared Bansify account widget's `open(state, opts)`.
// Mirrors Bansify Mail (`src/services/accountMenu.ts`).
// =============================================================================

import type { AccountSummary } from './notesApi';

export interface MenuUser {
  username: string;
  name: string | null;
  firstName?: string;
  lastName?: string;
  email: string;
  avatarUrl?: string | null;
}

export interface MenuExtraAction {
  label: string;
  onClick: () => void;
}

export interface BuildMenuArgs {
  user: MenuUser;
  accounts: AccountSummary[];
  activeId: string | null;
  authuser: number;
  theme: 'light' | 'dark';
  accountsWebOrigin: string;
  accountUrl: string;
  href: string;
  anchorEl: HTMLElement | null;
  extras?: MenuExtraAction[];
  handlers: {
    onSwitchAccount: (account: AccountSummary) => void;
    onSignOutAccount: (slotId: string) => void;
    onSignOutAll: () => void;
    onError: (message: string) => void;
    onClose: () => void;
  };
}

export interface AccountMenuInput {
  state: Record<string, unknown>;
  opts: Record<string, unknown>;
}

function trimOrigin(raw: string): string {
  return (raw || '').trim().replace(/\/+$/, '');
}

export function accountHrefFor(account: Pick<AccountSummary, 'authuser'>): string {
  const index = Number.isInteger(account.authuser)
    ? Math.min(Math.max(account.authuser, 0), 5)
    : 0;
  return `/u/${index}/`;
}

export function manageHrefFor(
  accountsWebOrigin: string,
  authuser: number,
  accountUrl?: string,
): string {
  if (accountUrl && /^https?:\/\//i.test(accountUrl)) return accountUrl;
  const origin = trimOrigin(accountsWebOrigin) || 'https://accounts.bansify.com';
  const index = Number.isInteger(authuser) ? Math.min(Math.max(authuser, 0), 5) : 0;
  return `${origin}/u/${index}/me`;
}

export function addAccountHrefFor(
  accountsWebOrigin: string,
  nextIndex: number,
  href: string,
): string {
  const origin = trimOrigin(accountsWebOrigin) || 'https://accounts.bansify.com';
  const clamped = Number.isInteger(nextIndex) ? Math.min(Math.max(nextIndex, 0), 5) : 0;
  const qs = new URLSearchParams({
    choose: '1',
    add: '1',
    authuser: String(clamped),
    next: href,
  });
  return `${origin}/signin?${qs.toString()}`;
}

export function buildAccountMenu(args: BuildMenuArgs): AccountMenuInput {
  const origin = trimOrigin(args.accountsWebOrigin);

  const state = {
    user: {
      username: args.user.username,
      name: args.user.name,
      firstName: args.user.firstName ?? '',
      lastName: args.user.lastName ?? '',
      email: args.user.email,
      avatarUrl: args.user.avatarUrl ?? null,
    },
    accounts: args.accounts,
    activeId: args.activeId,
    authuser: args.authuser,
  };

  const opts = {
    anchorEl: args.anchorEl,
    theme: args.theme,
    accountHref: accountHrefFor,
    nextUrl: args.href,
    manageAccountHref: manageHrefFor(origin, args.authuser, args.accountUrl),
    ...(origin ? { accountsWebOrigin: origin } : {}),
    ecosystemName: 'Bansify',
    extraActions: args.extras ?? [],
    onSwitchAccount: args.handlers.onSwitchAccount,
    onSignOutAccount: args.handlers.onSignOutAccount,
    onSignOutAll: args.handlers.onSignOutAll,
    onError: args.handlers.onError,
    onClose: args.handlers.onClose,
  };

  return { state, opts };
}
