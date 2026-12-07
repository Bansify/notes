import React from 'react';
import { motion } from 'motion/react';
import {
  Archive,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Code2,
  NotebookPen,
  Palette,
  Pin,
  Plane,
  Plus,
  Rocket,
  Settings,
  StickyNote,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { FilterTab, NoteCategory, SyncState } from '../types';
import type { AccountUser } from '../services/oauth';
import {
  AnimatedThemeIcon,
  SPRING_BOUNCY,
  SPRING_EXPRESSIVE,
  SPRING_SNAPPY,
  spawnRipple,
} from '../motion';
import { ScallopedBadge, ScallopedWatermark } from './ScallopedBadge';
import { getAccountInitials } from './AccountAvatarButton';

const PRIMARY_ITEMS: Array<{
  id: FilterTab;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  accentClass: string;
}> = [
  { id: 'All', label: 'All notes', icon: StickyNote, accentClass: 'text-light-primary dark:text-card-purple' },
  { id: 'Pinned', label: 'Pinned', icon: Pin, accentClass: 'text-amber-600 dark:text-card-peach' },
  { id: 'Archived', label: 'Archive', icon: Archive, accentClass: 'text-cyan-700 dark:text-card-cyan' },
  { id: 'Trash', label: 'Trash', icon: Trash2, accentClass: 'text-rose-700 dark:text-card-rose' },
];

export const CATEGORY_META: Array<{
  id: NoteCategory;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  dotClass: string;
}> = [
  { id: 'Product', label: 'Product', icon: Rocket, dotClass: 'bg-card-peach' },
  { id: 'Design', label: 'Design', icon: Palette, dotClass: 'bg-card-purple' },
  { id: 'Personal', label: 'Personal', icon: User, dotClass: 'bg-card-mint' },
  { id: 'Dev', label: 'Dev', icon: Code2, dotClass: 'bg-card-blue' },
  { id: 'Reading', label: 'Reading', icon: BookOpen, dotClass: 'bg-card-rose' },
  { id: 'Travel', label: 'Travel', icon: Plane, dotClass: 'bg-card-cyan' },
];

export interface SidebarProps {
  variant: 'desktop' | 'drawer';
  open: boolean;
  activeFilter: FilterTab;
  isSettingsOpen: boolean;
  counts: {
    all: number;
    pinned: number;
    archived: number;
    trash: number;
    byCategory: Record<NoteCategory, number>;
  };
  account: AccountUser | null;
  accountCount: number;
  syncState: SyncState;
  isDarkMode: boolean;
  onToggleRail: () => void;
  onCloseDrawer: () => void;
  onSelectFilter: (filter: FilterTab) => void;
  onCreateNote: () => void;
  onOpenSettings: () => void;
  onOpenAccountSheet: (anchor: HTMLElement) => void;
  onToggleTheme: () => void;
  onRetrySync: () => void;
}

const BrandMark: React.FC = () => (
  <span className="relative w-10 h-10 flex items-center justify-center shrink-0">
    <ScallopedBadge className="scallop-bg absolute inset-0 w-full h-full text-card-purple" />
    <NotebookPen className="relative z-10 w-5 h-5 text-on-card-purple" strokeWidth={2.1} />
  </span>
);

export const Sidebar: React.FC<SidebarProps> = ({
  variant,
  open,
  activeFilter,
  isSettingsOpen,
  counts,
  account,
  accountCount,
  syncState,
  isDarkMode,
  onToggleRail,
  onCloseDrawer,
  onSelectFilter,
  onCreateNote,
  onOpenSettings,
  onOpenAccountSheet,
  onToggleTheme,
  onRetrySync,
}) => {
  const isOpen = variant === 'drawer' ? true : open;
  const pillLayoutId = `sidebar-active-pill-${variant}`;
  const initials = getAccountInitials(account?.name, account?.username);
  const accountAriaLabel = !account
    ? 'Sign in or open account menu'
    : accountCount > 1
      ? `Accounts (${accountCount})`
      : 'Account details';

  const countForPrimary = (id: FilterTab): number => {
    if (id === 'All') return counts.all;
    if (id === 'Pinned') return counts.pinned;
    if (id === 'Archived') return counts.archived;
    if (id === 'Trash') return counts.trash;
    return 0;
  };

  return (
    <aside
      aria-label="Notes navigation"
      className={`relative flex h-full flex-col justify-between overflow-hidden bg-light-surface-container-low dark:bg-dark-surface-container-low border-r border-light-outline-variant/60 dark:border-dark-outline-variant/40 select-none transition-[width,padding] duration-300 ease-[cubic-bezier(0.2,0,0,1)] ${
        variant === 'drawer'
          ? 'w-80 max-w-[86vw] rounded-r-[24px] p-4 shadow-2xl'
          : isOpen
            ? 'w-[268px] p-3.5'
            : 'w-[72px] py-3.5 px-2 items-center'
      }`}
    >
      <ScallopedWatermark className="-top-8 -right-10 w-44 h-44" />

      <div
        className={`relative z-10 flex flex-col gap-4 flex-1 min-h-0 ${
          isOpen ? 'w-full' : 'items-center w-full'
        }`}
      >
        {/* Brand Header */}
        <div
          className={`flex items-center shrink-0 ${
            isOpen ? 'justify-between gap-2' : 'justify-center'
          }`}
        >
          {isOpen ? (
            <>
              <button
                type="button"
                onClick={variant === 'drawer' ? onCloseDrawer : onToggleRail}
                title={variant === 'drawer' ? 'Close navigation' : 'Collapse sidebar'}
                aria-label={variant === 'drawer' ? 'Close navigation' : 'Collapse sidebar'}
                className="scallop-btn flex items-center gap-2.5 rounded-full cursor-pointer text-left shrink-0"
              >
                <BrandMark />
                <span className="text-[19px] font-bold tracking-tight text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
                  Bansify <span className="text-light-primary dark:text-card-purple">Notes</span>
                </span>
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={SPRING_SNAPPY}
                onClick={variant === 'drawer' ? onCloseDrawer : onToggleRail}
                title={variant === 'drawer' ? 'Close sidebar' : 'Collapse sidebar'}
                aria-label={variant === 'drawer' ? 'Close sidebar' : 'Collapse sidebar'}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer shrink-0"
              >
                {variant === 'drawer' ? (
                  <X className="w-4 h-4" strokeWidth={2} />
                ) : (
                  <ChevronLeft className="w-4 h-4" strokeWidth={2} />
                )}
              </motion.button>
            </>
          ) : (
            <button
              type="button"
              onClick={onToggleRail}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="scallop-btn rounded-full cursor-pointer"
            >
              <BrandMark />
            </button>
          )}
        </div>

        {/* Primary New Note Pill */}
        <div className={isOpen ? 'w-full' : 'flex justify-center'}>
          <motion.button
            type="button"
            whileHover={{ scale: 1.015 }}
            whileTap={{ scale: 0.95 }}
            transition={SPRING_SNAPPY}
            onPointerDown={spawnRipple}
            onClick={() => {
              onCreateNote();
              if (variant === 'drawer') onCloseDrawer();
            }}
            title="New note (N)"
            aria-label="New note"
            className={`group m3-ripple inline-flex items-center justify-center gap-2 rounded-full bg-card-mint text-on-card-mint font-semibold hover:shadow-md transition-shadow cursor-pointer shadow-xs ${
              isOpen ? 'w-full px-4 py-3 text-[14px]' : 'w-11 h-11'
            }`}
          >
            <Plus
              className="relative z-10 w-[18px] h-[18px] shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.34,1.4,0.64,1)] group-hover:rotate-90"
              strokeWidth={2.3}
            />
            {isOpen && <span className="relative z-10 whitespace-nowrap">New note</span>}
          </motion.button>
        </div>

        {/* Folders + Labels Navigation with gliding M3 active pill */}
        <nav
          aria-label="Folders and labels"
          className={`flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col gap-1 ${
            isOpen ? 'w-full' : 'items-center w-full'
          }`}
        >
          {PRIMARY_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = !isSettingsOpen && activeFilter === item.id;
            const badge = countForPrimary(item.id);
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_SNAPPY}
                onPointerDown={spawnRipple}
                onClick={() => {
                  onSelectFilter(item.id);
                  if (variant === 'drawer') onCloseDrawer();
                }}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`group m3-ripple relative flex items-center rounded-full cursor-pointer transition-colors ${
                  isOpen ? 'w-full px-3.5 py-2.5 gap-3' : 'w-11 h-11 justify-center'
                } ${
                  active
                    ? 'text-white'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={pillLayoutId}
                    transition={SPRING_EXPRESSIVE}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container shadow-sm"
                  />
                )}
                <Icon
                  className={`relative z-10 w-[18px] h-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                    active ? 'text-white' : item.accentClass
                  }`}
                  strokeWidth={1.9}
                />
                {isOpen && (
                  <>
                    <span
                      className={`relative z-10 truncate text-[14px] ${
                        active ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      {item.label}
                    </span>
                    {badge > 0 && (
                      <motion.span
                        key={`${item.id}-${badge}`}
                        initial={{ scale: 0.8, opacity: 0.7 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={SPRING_BOUNCY}
                        className={`relative z-10 ml-auto text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        {badge}
                      </motion.span>
                    )}
                  </>
                )}
              </motion.button>
            );
          })}

          {/* Labels */}
          <div
            className={`my-2 border-t border-light-outline-variant/50 dark:border-dark-outline-variant/40 ${
              isOpen ? 'mx-2' : 'w-6'
            }`}
          />
          {isOpen && (
            <p className="px-3.5 pb-1 text-[11px] font-bold uppercase tracking-[0.12em] text-light-outline dark:text-dark-outline">
              Labels
            </p>
          )}
          {CATEGORY_META.map((cat) => {
            const Icon = cat.icon;
            const active = !isSettingsOpen && activeFilter === cat.id;
            const count = counts.byCategory[cat.id] || 0;
            return (
              <motion.button
                key={cat.id}
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_SNAPPY}
                onPointerDown={spawnRipple}
                onClick={() => {
                  onSelectFilter(cat.id);
                  if (variant === 'drawer') onCloseDrawer();
                }}
                title={cat.label}
                aria-label={cat.label}
                aria-current={active ? 'page' : undefined}
                className={`group m3-ripple relative flex items-center rounded-full cursor-pointer transition-colors ${
                  isOpen ? 'w-full px-3.5 py-2 gap-3' : 'w-10 h-10 justify-center'
                } ${
                  active
                    ? 'text-white'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={pillLayoutId}
                    transition={SPRING_EXPRESSIVE}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container shadow-sm"
                  />
                )}
                {isOpen ? (
                  <span
                    aria-hidden="true"
                    className={`relative z-10 w-2.5 h-2.5 rounded-full shrink-0 transition-transform duration-200 group-hover:scale-125 ${
                      active ? 'bg-white' : `${cat.dotClass} ring-1 ring-black/10 dark:ring-white/10`
                    }`}
                  />
                ) : (
                  <Icon
                    className="relative z-10 w-[17px] h-[17px] shrink-0 transition-transform duration-200 group-hover:scale-110"
                    strokeWidth={1.9}
                  />
                )}
                {isOpen && (
                  <>
                    <span
                      className={`relative z-10 truncate text-[13.5px] ${
                        active ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      {cat.label}
                    </span>
                    {count > 0 && (
                      <span
                        className={`relative z-10 ml-auto text-[11px] font-mono tabular-nums ${
                          active ? 'text-white/90' : 'text-light-outline dark:text-dark-outline'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </>
                )}
              </motion.button>
            );
          })}

          <div
            className={`my-2 border-t border-light-outline-variant/50 dark:border-dark-outline-variant/40 ${
              isOpen ? 'mx-2' : 'w-6'
            }`}
          />

          {/* Settings */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={SPRING_SNAPPY}
            onPointerDown={spawnRipple}
            onClick={() => {
              onOpenSettings();
              if (variant === 'drawer') onCloseDrawer();
            }}
            title="Settings"
            aria-label="Settings"
            aria-current={isSettingsOpen ? 'page' : undefined}
            className={`group m3-ripple relative flex items-center rounded-full cursor-pointer transition-colors ${
              isOpen ? 'w-full px-3.5 py-2.5 gap-3' : 'w-11 h-11 justify-center'
            } ${
              isSettingsOpen
                ? 'text-white'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            {isSettingsOpen && (
              <motion.span
                layoutId={pillLayoutId}
                transition={SPRING_EXPRESSIVE}
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container shadow-sm"
              />
            )}
            <Settings
              className="relative z-10 w-[18px] h-[18px] shrink-0 transition-transform duration-300 group-hover:rotate-45"
              strokeWidth={1.9}
            />
            {isOpen && (
              <span
                className={`relative z-10 truncate text-[14px] ${
                  isSettingsOpen ? 'font-semibold' : 'font-medium'
                }`}
              >
                Settings
              </span>
            )}
          </motion.button>
        </nav>
      </div>

      {/* Bottom Sync Status & Account Tile (mirrors Bansify Mail NavPanel) */}
      <div
        className={`relative z-10 shrink-0 flex flex-col gap-2 pt-2 ${
          isOpen ? 'w-full' : 'items-center'
        }`}
      >
        {isOpen && (
          <div className="px-2 flex items-center justify-between text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {syncState === 'error' ? (
              <button
                type="button"
                onClick={onRetrySync}
                className="text-left text-xs text-light-error dark:text-card-rose hover:underline cursor-pointer"
              >
                Sync failed — retry
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full transition-colors duration-200 ${
                    syncState === 'synced'
                      ? 'bg-emerald-500 dark:bg-card-mint'
                      : syncState === 'syncing'
                        ? 'bg-sky-500 dark:bg-card-blue animate-pulse'
                        : syncState === 'offline'
                          ? 'bg-amber-500 dark:bg-card-peach'
                          : 'bg-light-outline dark:bg-dark-outline'
                  }`}
                />
                {syncState === 'synced'
                  ? 'Synced with Bansify'
                  : syncState === 'syncing'
                    ? 'Syncing notes…'
                    : syncState === 'offline'
                      ? 'Offline · saved locally'
                      : `${counts.all} local ${counts.all === 1 ? 'note' : 'notes'}`}
              </span>
            )}
          </div>
        )}

        {!isOpen && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            transition={SPRING_SNAPPY}
            onClick={onToggleRail}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="w-9 h-9 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" strokeWidth={1.9} />
          </motion.button>
        )}

        <div
          className={`flex items-center justify-between gap-2 rounded-[20px] bg-light-surface-container dark:bg-dark-surface-container transition-colors ${
            isOpen ? 'p-2.5 w-full' : 'p-1.5 justify-center'
          }`}
        >
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onPointerDown={spawnRipple}
            onClick={(event) => onOpenAccountSheet(event.currentTarget)}
            title={
              account
                ? `${account.email || account.username} — switch account`
                : 'Sign in with Bansify Account'
            }
            aria-label={accountAriaLabel}
            aria-haspopup="dialog"
            className={`m3-ripple flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left cursor-pointer ${
              isOpen ? '' : 'justify-center'
            }`}
          >
            <span className="w-9 h-9 rounded-full overflow-hidden bg-light-primary-container dark:bg-dark-primary-container text-white flex items-center justify-center text-xs font-bold shrink-0">
              {account?.picture ? (
                <img
                  src={account.picture}
                  alt=""
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : initials ? (
                initials
              ) : (
                <User className="w-4 h-4" strokeWidth={2.1} />
              )}
            </span>
            {isOpen && (
              <span className="min-w-0 flex flex-col text-left">
                <span className="text-[13px] font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                  {account ? account.name || account.username : 'Bansify Account'}
                </span>
                <span className="text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {account ? account.email || account.username : 'Sign in to sync'}
                </span>
              </span>
            )}
          </motion.button>
          {isOpen && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={SPRING_BOUNCY}
              onClick={onToggleTheme}
              title={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface shrink-0 transition-colors cursor-pointer"
            >
              <AnimatedThemeIcon
                isDark={isDarkMode}
                className="w-4 h-4"
                sunClassName="text-card-peach"
                moonClassName="text-light-primary"
              />
            </motion.button>
          )}
        </div>
      </div>
    </aside>
  );
};
