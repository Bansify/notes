// =============================================================================
// Shared Bansify account sheet host (mirrors Bansify Mail's AccountSheet.tsx).
//
// When signed in and `accountsWebOrigin` is provided by the session, opens the
// universal Accounts-hosted widget (`window.GothwadAccountMenu` /
// `window.BansifyAccountMenu`). Pushes live updates while open (theme, accounts)
// and falls back seamlessly to `AccountSheetFallback` whenever the widget
// cannot load or when the user is browsing locally (signed out).
// =============================================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import type { AccountSummary, SessionInfo } from '../services/notesApi';
import type { AccountUser } from '../services/oauth';
import {
  addAccountHrefFor,
  buildAccountMenu,
  manageHrefFor,
  type AccountMenuInput,
} from '../services/accountMenu';
import {
  closeAccountWidget,
  openAccountWidget,
  updateAccountWidget,
} from '../services/accountWidget';
import { AccountSheetFallback } from './AccountSheetFallback';

export interface AccountSheetProps {
  isOpen: boolean;
  anchorEl: HTMLElement | null;
  account: AccountUser | null;
  sessionInfo: SessionInfo | null;
  theme: 'light' | 'dark';
  onClose: () => void;
  onSignIn: () => void;
  onSwitchAccount: (account: AccountSummary) => Promise<void> | void;
  onSignOutSlot: (slotId: string) => Promise<void> | void;
  onSignOutAll: () => Promise<void> | void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onError: (message: string) => void;
}

const DEFAULT_ACCOUNTS_ORIGIN = 'https://accounts.bansify.com';

export const AccountSheet: React.FC<AccountSheetProps> = ({
  isOpen,
  anchorEl,
  account,
  sessionInfo,
  theme,
  onClose,
  onSignIn,
  onSwitchAccount,
  onSignOutSlot,
  onSignOutAll,
  onToggleTheme,
  onOpenSettings,
  onError,
}) => {
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);

  const accountsWebOrigin = sessionInfo?.accountsWebOrigin || '';
  const authuser = sessionInfo?.authuser ?? 0;
  const activeId = sessionInfo?.activeId ?? null;
  const accounts = sessionInfo?.accounts ?? [];
  const accountUrl = manageHrefFor(
    accountsWebOrigin || DEFAULT_ACCOUNTS_ORIGIN,
    authuser,
    sessionInfo?.accountUrl,
  );
  const addAccountUrl = addAccountHrefFor(
    accountsWebOrigin || DEFAULT_ACCOUNTS_ORIGIN,
    accounts.length,
    typeof window !== 'undefined' ? window.location.href : 'https://notes.bansify.com/',
  );

  const safeAnchor = anchorEl?.isConnected ? anchorEl : null;
  const canUseWidget = Boolean(account && accountsWebOrigin);

  const build = useCallback((): AccountMenuInput | null => {
    if (!account) return null;
    const username = sessionInfo?.user.username || account.username || account.sub;
    return buildAccountMenu({
      user: {
        username,
        name: sessionInfo?.user.name ?? account.name ?? null,
        firstName: sessionInfo?.user.firstName ?? '',
        lastName: sessionInfo?.user.lastName ?? '',
        email: sessionInfo?.user.email || account.email || `${username}@bansify.com`,
        avatarUrl: sessionInfo?.user.avatarUrl ?? account.picture ?? null,
      },
      accounts,
      activeId,
      authuser,
      theme,
      accountsWebOrigin,
      accountUrl,
      href: window.location.href,
      anchorEl: safeAnchor,
      extras: [
        {
          label: 'Notes settings',
          onClick: () => {
            onClose();
            onOpenSettings();
          },
        },
        {
          label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
          onClick: onToggleTheme,
        },
      ],
      handlers: {
        onSwitchAccount: (target) => {
          onClose();
          void onSwitchAccount(target);
        },
        onSignOutAccount: (slotId) => {
          onClose();
          void onSignOutSlot(slotId);
        },
        onSignOutAll: () => {
          onClose();
          void onSignOutAll();
        },
        onError,
        onClose,
      },
    });
  }, [
    account,
    accountUrl,
    accounts,
    accountsWebOrigin,
    activeId,
    authuser,
    onClose,
    onError,
    onOpenSettings,
    onSignOutAll,
    onSignOutSlot,
    onSwitchAccount,
    onToggleTheme,
    safeAnchor,
    sessionInfo,
    theme,
  ]);

  const buildRef = useRef(build);
  useEffect(() => {
    buildRef.current = build;
  }, [build]);

  useEffect(() => {
    if (!isOpen || !canUseWidget) return;
    let cancelled = false;
    setFallbackReason(null);
    const payload = buildRef.current();
    if (!payload) return;

    void openAccountWidget(accountsWebOrigin, payload.state, payload.opts).then((result) => {
      if (cancelled) {
        if (result.ok) closeAccountWidget();
        return;
      }
      if (!result.ok) setFallbackReason(result.message);
    });

    return () => {
      cancelled = true;
      closeAccountWidget();
    };
  }, [isOpen, canUseWidget, accountsWebOrigin]);

  // Keep open widget in sync when theme or accounts change.
  useEffect(() => {
    if (!isOpen || !canUseWidget || fallbackReason) return;
    const payload = buildRef.current();
    if (!payload) return;
    updateAccountWidget(payload.state, payload.opts);
  }, [isOpen, canUseWidget, fallbackReason, accounts, theme, activeId, authuser, accountUrl]);

  const showFallback = isOpen && (!canUseWidget || Boolean(fallbackReason));

  return (
    <AnimatePresence>
      {showFallback && (
        <AccountSheetFallback
          key="account-sheet-fallback"
          account={account}
          accounts={accounts}
          activeId={activeId}
          accountsWebOrigin={accountsWebOrigin || DEFAULT_ACCOUNTS_ORIGIN}
          accountUrl={accountUrl}
          addAccountUrl={addAccountUrl}
          anchorEl={safeAnchor}
          theme={theme}
          widgetUnavailable={Boolean(account && fallbackReason)}
          onClose={onClose}
          onSignIn={onSignIn}
          onSwitch={(target) => {
            onClose();
            void onSwitchAccount(target);
          }}
          onSignOutSlot={(slotId) => {
            onClose();
            void onSignOutSlot(slotId);
          }}
          onSignOutAll={() => {
            onClose();
            void onSignOutAll();
          }}
          onToggleTheme={onToggleTheme}
          onOpenSettings={() => {
            onClose();
            onOpenSettings();
          }}
        />
      )}
    </AnimatePresence>
  );
};
