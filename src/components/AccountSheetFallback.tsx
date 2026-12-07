// =============================================================================
// In-app Bansify Account sheet with Material 3 Expressive spring transitions.
//
// Desktop (`sm+`): OneGoogle-style anchored popover scaling smoothly from its
// trigger corner. Mobile (`< sm`): Drag-to-dismiss M3 bottom sheet with spring
// glide. Mirrors Bansify Mail's `AccountSheetFallback` and shared Accounts widget.
// =============================================================================

import React, { useEffect, useMemo, useRef } from 'react';
import { motion, type PanInfo } from 'motion/react';
import {
  Check,
  ExternalLink,
  LogIn,
  LogOut,
  Plus,
  Settings,
  User,
  X,
} from 'lucide-react';
import {
  AnimatedThemeIcon,
  BACKDROP_TRANSITION,
  M3_EMPHASIZED_DECEL,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  spawnRipple,
  staggerDelay,
} from '../motion';
import type { AccountSummary } from '../services/notesApi';
import type { AccountUser } from '../services/oauth';

export interface AccountSheetFallbackProps {
  account: AccountUser | null;
  accounts: AccountSummary[];
  activeId: string | null;
  accountsWebOrigin: string;
  accountUrl: string;
  addAccountUrl: string;
  anchorEl: HTMLElement | null;
  theme: 'light' | 'dark';
  widgetUnavailable?: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onSwitch: (account: AccountSummary) => void;
  onSignOutSlot: (id: string) => void;
  onSignOutAll: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

const AVATAR_COLORS = [
  '#4B46C8',
  '#0b57d0',
  '#0d652d',
  '#9334a6',
  '#00639b',
  '#b06000',
  '#7627bb',
];

function avatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function initialsOf(entry: {
  firstName?: string;
  lastName?: string;
  name?: string | null;
  username?: string;
}): string {
  const source =
    `${entry.firstName || ''} ${entry.lastName || ''}`.trim() ||
    entry.name ||
    entry.username ||
    '?';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  return ((parts.length >= 2 ? parts[0][0] + parts[1][0] : source.slice(0, 2)) || '?').toUpperCase();
}

function rowRadius(index: number, total: number): string {
  if (total <= 1) return 'rounded-[20px]';
  if (index === 0) return 'rounded-t-[20px] rounded-b-[4px]';
  if (index === total - 1) return 'rounded-t-[4px] rounded-b-[20px]';
  return 'rounded-[4px]';
}

export const AccountSheetFallback: React.FC<AccountSheetFallbackProps> = ({
  account,
  accounts,
  activeId,
  accountsWebOrigin,
  accountUrl,
  addAccountUrl,
  anchorEl,
  theme,
  widgetUnavailable = false,
  onClose,
  onSignIn,
  onSwitch,
  onSignOutSlot,
  onSignOutAll,
  onToggleTheme,
  onOpenSettings,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<Element | null>(null);

  useEffect(() => {
    returnFocusRef.current = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      const prev = returnFocusRef.current;
      if (prev instanceof HTMLElement) prev.focus();
    };
  }, []);

  const displayAccounts = useMemo<AccountSummary[]>(() => {
    if (!account) return [];
    const list: AccountSummary[] =
      accounts.length > 0
        ? [...accounts]
        : [
            {
              id: activeId || 'a',
              authuser: 0,
              username: account.username || account.sub,
              name: account.name || null,
              firstName: '',
              lastName: '',
              email: account.email || `${account.username || account.sub}@bansify.com`,
              avatarUrl: account.picture ?? null,
              accountUrl,
              lastUsedAt: null,
            },
          ];

    const idx = list.findIndex(
      (a) => a.id === activeId || (account.username && a.username === account.username),
    );
    if (idx > 0) {
      return [list[idx], ...list.filter((_, i) => i !== idx)];
    }
    return list;
  }, [account, accounts, activeId, accountUrl]);

  const isDesktopViewport = typeof window !== 'undefined' && window.innerWidth >= 640;

  const anchorMeta = useMemo<{
    style?: React.CSSProperties;
    origin: string;
    initialY: number;
  }>(() => {
    if (!isDesktopViewport || !anchorEl || !anchorEl.isConnected) {
      return {
        style: undefined,
        origin: isDesktopViewport ? 'center center' : 'bottom center',
        initialY: isDesktopViewport ? 12 : 48,
      };
    }
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return { style: undefined, origin: 'center center', initialY: 12 };
    }
    const width = 372;
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fromBottom = rect.top > vh * 0.55;
    const fromLeft = rect.left < vw * 0.45;

    const style: React.CSSProperties = { position: 'fixed', width };
    if (fromLeft) {
      style.left = Math.max(margin, Math.min(rect.left, vw - width - margin));
    } else {
      style.right = Math.max(margin, vw - rect.right);
    }
    if (fromBottom) {
      style.bottom = Math.max(margin, vh - rect.top + 8);
    } else {
      style.top = Math.max(margin, rect.bottom + 8);
    }
    return {
      style,
      origin: `${fromBottom ? 'bottom' : 'top'} ${fromLeft ? 'left' : 'right'}`,
      initialY: fromBottom ? 10 : -10,
    };
  }, [anchorEl, isDesktopViewport]);

  const origin = (accountsWebOrigin || 'https://accounts.bansify.com').replace(/\/+$/, '');
  const hasMultiple = displayAccounts.length > 1;
  const isDark = theme === 'dark';

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  };

  const handleSheetDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 420) {
      onClose();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={BACKDROP_TRANSITION}
      className="fixed inset-0 z-50 flex select-none items-end justify-center bg-black/50 sm:bg-black/20 sm:backdrop-blur-[1px]"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        role="dialog"
        aria-modal="true"
        aria-label="Bansify Accounts menu"
        drag={isDesktopViewport ? false : 'y'}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.04, bottom: 0.45 }}
        onDragEnd={isDesktopViewport ? undefined : handleSheetDragEnd}
        initial={
          isDesktopViewport
            ? { opacity: 0, scale: 0.92, y: anchorMeta.initialY }
            : { opacity: 0.6, y: '100%' }
        }
        animate={
          isDesktopViewport
            ? { opacity: 1, scale: 1, y: 0 }
            : { opacity: 1, y: 0 }
        }
        exit={
          isDesktopViewport
            ? { opacity: 0, scale: 0.94, y: anchorMeta.initialY * 0.6, transition: { duration: 0.14 } }
            : { opacity: 0, y: '100%', transition: { duration: 0.22, ease: [0.3, 0, 0.8, 0.15] } }
        }
        transition={isDesktopViewport ? SPRING_SNAPPY : SPRING_GENTLE}
        style={{
          ...anchorMeta.style,
          transformOrigin: anchorMeta.origin,
        }}
        className={`relative z-10 w-full max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[28px] sm:rounded-[28px] bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl outline-none ${
          anchorMeta.style ? '' : 'sm:max-w-[372px] sm:my-auto'
        }`}
      >
        {/* Mobile M3 drag handle pill */}
        <div className="sm:hidden flex justify-center pb-2.5 -mt-1" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-light-outline-variant dark:bg-dark-outline-variant" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-1 pb-3">
          <h2 className="text-[15px] font-semibold text-light-on-surface dark:text-dark-on-surface">
            Bansify Accounts
          </h2>
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            transition={SPRING_SNAPPY}
            onClick={onClose}
            aria-label="Close account menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </motion.button>
        </div>

        {account && widgetUnavailable && (
          <p className="mb-2.5 rounded-2xl bg-card-peach/60 dark:bg-card-peach/15 px-3 py-2 text-[11px] leading-snug text-on-card-peach dark:text-card-peach">
            Using Notes&apos; built-in account menu while offline or reconnecting.
          </p>
        )}

        {/* Signed-in accounts list OR signed-out status */}
        {account ? (
          <>
            <ul className="flex flex-col gap-[2px]" aria-label="Signed-in accounts">
              {displayAccounts.map((entry, idx) => {
                const isActive =
                  entry.id === activeId ||
                  (account.username !== undefined && entry.username === account.username);
                const radius = rowRadius(idx, displayAccounts.length);
                return (
                  <motion.li
                    key={entry.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: staggerDelay(idx, 0.03, 6),
                      ease: M3_EMPHASIZED_DECEL,
                    }}
                    className={`m3-ripple flex items-center gap-1.5 bg-light-surface-container-lowest dark:bg-dark-surface-container px-2.5 py-1.5 transition-colors hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high ${radius}`}
                  >
                    <button
                      type="button"
                      onPointerDown={spawnRipple}
                      onClick={() => (isActive ? onClose() : onSwitch(entry))}
                      aria-current={isActive ? 'true' : undefined}
                      className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-semibold text-white"
                        style={{ backgroundColor: avatarColor(entry.username || entry.email) }}
                      >
                        {entry.avatarUrl ? (
                          <img
                            src={entry.avatarUrl}
                            alt=""
                            className="h-full w-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          initialsOf(entry)
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold text-light-on-surface dark:text-dark-on-surface">
                          {entry.name || entry.username}
                        </span>
                        <span className="block truncate text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {entry.email}
                        </span>
                      </span>
                      {isActive && (
                        <Check
                          className="h-4 w-4 shrink-0 text-light-primary dark:text-dark-primary"
                          strokeWidth={2.4}
                          aria-label="Active account"
                        />
                      )}
                    </button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.86 }}
                      onClick={() => onSignOutSlot(entry.id)}
                      aria-label={`Sign out of ${entry.email}`}
                      title={`Sign out of ${entry.email}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-highest hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" strokeWidth={1.9} />
                    </motion.button>
                  </motion.li>
                );
              })}
            </ul>

            {/* Primary account actions (matches shared widget pills) */}
            <div className="mt-2.5 flex flex-col gap-2">
              <a
                href={accountUrl}
                target="_blank"
                rel="noopener noreferrer"
                onPointerDown={spawnRipple}
                className="m3-ripple flex min-h-[44px] items-center justify-between gap-3 rounded-full border border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 text-[13px] font-semibold text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high active:scale-[0.985] transition-all"
              >
                <span>Manage your Bansify Account</span>
                <ExternalLink className="h-3.5 w-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
              </a>

              <a
                href={addAccountUrl}
                onPointerDown={spawnRipple}
                className="m3-ripple flex min-h-[44px] items-center gap-3 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 text-[13px] font-semibold text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high active:scale-[0.985] transition-all"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-dashed border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                </span>
                <span>Add another account</span>
              </a>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-3 rounded-[20px] bg-light-surface-container-lowest dark:bg-dark-surface-container p-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card-purple text-on-card-purple">
                <User className="h-5 w-5" strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Not signed in
                </p>
                <p className="text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Sign in to sync notes across devices
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={SPRING_SNAPPY}
              onPointerDown={spawnRipple}
              onClick={() => {
                onClose();
                onSignIn();
              }}
              className="m3-ripple flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-light-primary-container dark:bg-dark-primary-container px-4 text-[13px] font-semibold text-white hover:opacity-95 shadow-sm transition-opacity cursor-pointer"
            >
              <LogIn className="h-4 w-4" strokeWidth={2} />
              <span>Sign in with Bansify Account</span>
            </motion.button>

            <a
              href={origin}
              target="_blank"
              rel="noopener noreferrer"
              onPointerDown={spawnRipple}
              className="m3-ripple flex min-h-[42px] items-center justify-between gap-2 rounded-full border border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 text-[13px] font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high active:scale-[0.985] transition-all"
            >
              <span>Manage your Bansify Account</span>
              <ExternalLink className="h-3.5 w-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
            </a>
          </div>
        )}

        {/* Extra actions (matches Mail's extraActions group) */}
        <div className="mt-3 flex flex-col gap-[2px]">
          <button
            type="button"
            onPointerDown={spawnRipple}
            onClick={onOpenSettings}
            className="m3-ripple flex min-h-[44px] w-full items-center gap-3 rounded-t-[18px] rounded-b-[4px] bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 text-[13px] font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high active:scale-[0.99] transition-all cursor-pointer"
          >
            <Settings
              className="h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0"
              strokeWidth={1.9}
            />
            <span>Notes settings</span>
          </button>
          <button
            type="button"
            onPointerDown={spawnRipple}
            onClick={onToggleTheme}
            className="m3-ripple flex min-h-[44px] w-full items-center gap-3 rounded-t-[4px] rounded-b-[18px] bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 text-[13px] font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high active:scale-[0.99] transition-all cursor-pointer"
          >
            <AnimatedThemeIcon
              isDark={isDark}
              className="h-4 w-4 shrink-0"
              sunClassName="text-card-peach"
              moonClassName="text-light-primary"
            />
            <span>Switch to {isDark ? 'light' : 'dark'} theme</span>
          </button>
        </div>

        {/* Sign out all (when signed in with multiple accounts) */}
        {account && hasMultiple && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onPointerDown={spawnRipple}
            onClick={onSignOutAll}
            className="m3-ripple mt-2.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-light-error-container/60 dark:bg-dark-error-container/40 px-4 text-[13px] font-semibold text-light-error dark:text-dark-error hover:opacity-90 transition-opacity cursor-pointer"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.9} />
            <span>Sign out of all accounts</span>
          </motion.button>
        )}

        {/* Footer links (matches shared Accounts widget footer) */}
        <footer className="mt-3 flex items-center justify-center gap-2 pt-1 text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <a
            href={`${origin}/privacy`}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            Privacy policy
          </a>
          <span aria-hidden="true">&bull;</span>
          <a
            href={`${origin}/terms`}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            Terms of Service
          </a>
        </footer>
      </motion.div>
    </motion.div>
  );
};
