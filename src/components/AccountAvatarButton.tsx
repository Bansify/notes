import React from 'react';
import { motion } from 'motion/react';
import { User } from 'lucide-react';
import { ScallopedBadge } from './ScallopedBadge';
import { SPRING_BOUNCY } from '../motion';
import type { AccountUser } from '../services/oauth';
import type { SyncState } from '../types';

export function getAccountInitials(name?: string | null, username?: string | null): string {
  const source = (name || username || '').trim();
  if (!source) return '';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export interface AccountAvatarButtonProps {
  account: AccountUser | null;
  accountCount: number;
  syncState: SyncState;
  compact?: boolean;
  onOpen: (anchor: HTMLElement) => void;
}

export const AccountAvatarButton: React.FC<AccountAvatarButtonProps> = ({
  account,
  accountCount,
  syncState,
  compact = false,
  onOpen,
}) => {
  const initials = getAccountInitials(account?.name, account?.username);
  const outerSize = compact ? 'h-10 w-10' : 'h-11 w-11';
  const innerSize = compact ? 'h-7 w-7 text-[11px]' : 'h-8 w-8 text-xs';

  const label = !account
    ? 'Sign in or open account menu'
    : accountCount > 1
      ? `Accounts (${accountCount})`
      : 'Account details';

  const title = !account
    ? 'Bansify Account — sign in to sync'
    : accountCount > 1
      ? `${account.email || account.username} · Switch account (Shift+A)`
      : `${account.email || account.username} · ${syncState}`;

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.9 }}
      transition={SPRING_BOUNCY}
      onClick={(event) => onOpen(event.currentTarget)}
      className={`scallop-btn relative inline-flex shrink-0 items-center justify-center rounded-full cursor-pointer ${outerSize}`}
      aria-label={label}
      aria-haspopup="dialog"
      title={title}
    >
      <ScallopedBadge className="scallop-bg absolute inset-0 w-full h-full text-light-surface-container-high dark:text-dark-surface-container-high" />
      <span
        className={`relative z-10 ${innerSize} flex items-center justify-center overflow-hidden rounded-full bg-light-primary-container dark:bg-dark-primary-container font-bold tracking-tight text-white shadow-xs`}
      >
        {account?.picture ? (
          <img
            src={account.picture}
            alt=""
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : initials ? (
          initials
        ) : (
          <User className="w-4 h-4" strokeWidth={2.1} />
        )}
      </span>
      {account && (
        <motion.span
          key={syncState}
          initial={{ scale: 0.4 }}
          animate={{ scale: 1 }}
          transition={SPRING_BOUNCY}
          aria-hidden="true"
          className={`absolute z-20 bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full border-2 border-light-surface dark:border-dark-surface ${
            syncState === 'synced'
              ? 'bg-emerald-500 dark:bg-card-mint'
              : syncState === 'syncing'
                ? 'bg-sky-500 dark:bg-card-blue animate-pulse'
                : syncState === 'offline'
                  ? 'bg-amber-500 dark:bg-card-peach'
                  : 'bg-rose-500 dark:bg-card-rose'
          }`}
        />
      )}
    </motion.button>
  );
};
