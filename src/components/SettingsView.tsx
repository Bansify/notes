// =============================================================================
// Full-pane Settings view inside the shell (mirrors Bansify Mail's SettingsModal)
// with Google Material 3 Expressive spring switches & staggered section reveals.
// =============================================================================

import React, { useRef } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Cloud,
  CloudOff,
  Columns2,
  Download,
  ExternalLink,
  HardDrive,
  Info,
  LayoutGrid,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  User,
  Users,
} from 'lucide-react';
import {
  AnimatedThemeIcon,
  M3_EMPHASIZED_DECEL,
  SPRING_BOUNCY,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  spawnRipple,
} from '../motion';
import type { NotesSettings } from '../services/notesApi';
import type { AccountUser } from '../services/oauth';
import type { SyncState } from '../types';
import { ScallopedBadge, ScallopedWatermark } from './ScallopedBadge';
import { getAccountInitials } from './AccountAvatarButton';

export interface SettingsViewProps {
  onBack: () => void;
  account: AccountUser | null;
  accountCount: number;
  accountUrl: string;
  syncState: SyncState;
  lastSyncedAt: string | null;
  syncError: string | null;
  syncPrefs: NotesSettings | null;
  quota: { usedBytes: number; quotaBytes: number; remainingBytes: number } | null;
  trashCount: number;
  isDarkMode: boolean;
  isGridView: boolean;
  isSplitView: boolean;
  onToggleTheme: () => void;
  onToggleGridView: () => void;
  onToggleSplitView: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAccountSheet: (anchor: HTMLElement) => void;
  onSyncNow: () => void;
  onUpdateSyncPrefs: (patch: Partial<NotesSettings>) => void;
  onExportAllNotes: () => void;
  onImportNotes: (file: File) => void;
  onEmptyTrash: () => void;
  onResetSampleNotes: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function timeAgo(iso: string | null): string {
  if (!iso) return 'not synced yet';
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return 'not synced yet';
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Expressive Material 3 spring toggle switch (thumb glides & scales on toggle). */
const PillSwitch: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    aria-hidden="true"
    className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors duration-200 shrink-0 ${
      checked
        ? 'bg-light-primary dark:bg-dark-primary justify-end'
        : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest justify-start'
    }`}
  >
    <motion.span
      layout
      transition={SPRING_SNAPPY}
      animate={{ scale: checked ? 1.05 : 0.85 }}
      className={`w-5 h-5 rounded-full shadow-xs ${
        checked ? 'bg-white dark:bg-dark-on-primary' : 'bg-light-outline dark:bg-dark-outline'
      }`}
    />
  </span>
);

const sectionMotion = (delay: number) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.28, delay, ease: M3_EMPHASIZED_DECEL },
});

export const SettingsView: React.FC<SettingsViewProps> = ({
  onBack,
  account,
  accountCount,
  accountUrl,
  syncState,
  lastSyncedAt,
  syncError,
  syncPrefs,
  quota,
  trashCount,
  isDarkMode,
  isGridView,
  isSplitView,
  onToggleTheme,
  onToggleGridView,
  onToggleSplitView,
  onSignIn,
  onSignOut,
  onOpenAccountSheet,
  onSyncNow,
  onUpdateSyncPrefs,
  onExportAllNotes,
  onImportNotes,
  onEmptyTrash,
  onResetSampleNotes,
}) => {
  const importRef = useRef<HTMLInputElement>(null);
  const initials = getAccountInitials(account?.name, account?.username);
  const quotaPct =
    quota && quota.quotaBytes > 0
      ? Math.min(100, Math.round((quota.usedBytes / quota.quotaBytes) * 100))
      : 0;

  return (
    <div className="relative flex h-full w-full flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface overflow-hidden select-none">
      <ScallopedWatermark className="-top-10 -right-12 w-56 h-56" />

      {/* Top Bar (mirrors Bansify Mail SettingsModal) */}
      <header className="relative z-10 px-4 sm:px-6 pt-3 pb-2 flex items-center gap-2.5 max-w-2xl w-full mx-auto shrink-0">
        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          transition={SPRING_BOUNCY}
          onClick={onBack}
          aria-label="Back to notes"
          title="Back to notes"
          className="scallop-btn relative inline-flex items-center justify-center w-11 h-11 shrink-0 text-light-on-surface dark:text-dark-on-surface cursor-pointer"
        >
          <ScallopedBadge className="scallop-bg absolute inset-0 w-full h-full text-light-surface-container-high dark:text-dark-surface-container-high" />
          <ArrowLeft className="relative z-10 w-5 h-5" strokeWidth={2} />
        </motion.button>

        <div className="relative flex-1 min-w-0 h-12 px-5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-between overflow-hidden">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="text-[18px] font-bold tracking-tight truncate">Settings</h1>
            <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
              Bansify Notes
            </span>
          </div>
          <ScallopedBadge className="w-7 h-7 text-light-outline-variant dark:text-dark-outline-variant opacity-45 shrink-0" />
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          transition={SPRING_BOUNCY}
          onClick={onToggleTheme}
          aria-label={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          className="scallop-btn relative inline-flex items-center justify-center w-11 h-11 shrink-0 cursor-pointer"
        >
          <ScallopedBadge className="scallop-bg absolute inset-0 w-full h-full text-light-surface-container-high dark:text-dark-surface-container-high" />
          <span className="relative z-10">
            <AnimatedThemeIcon
              isDark={isDarkMode}
              className="w-5 h-5"
              sunClassName="text-card-peach"
              moonClassName="text-light-primary"
              strokeWidth={2}
            />
          </span>
        </motion.button>
      </header>

      {/* Scrollable Body */}
      <div className="relative z-10 flex-1 overflow-y-auto overscroll-contain no-scrollbar px-4 sm:px-6 pb-12 pt-3">
        <div className="max-w-2xl w-full mx-auto space-y-6">
          {/* ACCOUNT (exact Mail layout) */}
          <motion.section {...sectionMotion(0.02)} className="space-y-2.5">
            <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-light-primary dark:text-dark-primary">
              Account
            </h2>

            <div className="relative overflow-hidden rounded-[24px] bg-light-surface-container dark:bg-dark-surface-container p-4 sm:p-5 space-y-4">
              <ScallopedWatermark className="-right-10 -bottom-10 w-44 h-44" />

              <div className="relative z-10 flex items-center gap-3.5">
                <span className="w-14 h-14 rounded-full overflow-hidden bg-light-primary-container dark:bg-dark-primary-container text-white flex items-center justify-center text-lg font-bold shrink-0 ring-2 ring-light-primary/20 dark:ring-dark-primary/30">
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
                    <User className="w-6 h-6" strokeWidth={2} />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-light-on-surface dark:text-dark-on-surface truncate">
                    {account ? account.name || account.username : 'Not signed in'}
                  </p>
                  <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {account ? account.email || account.username : 'Notes stay on this device'}
                  </p>
                  <p
                    className={`mt-1 inline-flex items-center gap-1.5 text-xs font-medium tabular-nums ${
                      account
                        ? syncState === 'error'
                          ? 'text-light-error dark:text-card-rose'
                          : 'text-emerald-700 dark:text-card-mint'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    {account ? (
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <CloudOff className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {account
                        ? syncState === 'syncing'
                          ? 'Syncing with Bansify Accounts…'
                          : syncState === 'offline'
                            ? 'Offline · changes saved locally'
                            : `Synced with Bansify Accounts · ${timeAgo(lastSyncedAt)}`
                        : 'Local only · sign in to sync across devices'}
                    </span>
                  </p>
                </div>
              </div>

              {account && syncError && (
                <p className="relative z-10 rounded-xl bg-light-error-container/60 dark:bg-dark-error-container/40 px-3 py-2 font-mono text-[11px] text-light-error dark:text-dark-error break-words">
                  {syncError}
                </p>
              )}

              {account ? (
                <div className="relative z-10 flex flex-wrap gap-2.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onPointerDown={spawnRipple}
                    onClick={onSyncNow}
                    className="m3-ripple flex-1 min-w-[120px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    <span>Sync now</span>
                  </motion.button>

                  {accountCount > 1 && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onPointerDown={spawnRipple}
                      onClick={(e) => onOpenAccountSheet(e.currentTarget)}
                      className="m3-ripple flex-1 min-w-[120px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Switch account</span>
                    </motion.button>
                  )}

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onPointerDown={spawnRipple}
                    onClick={onSignOut}
                    className="m3-ripple flex-1 min-w-[120px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-xs font-semibold hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </motion.button>
                </div>
              ) : (
                <div className="relative z-10">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onPointerDown={spawnRipple}
                    onClick={onSignIn}
                    className="m3-ripple w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-white text-xs font-semibold hover:opacity-95 shadow-sm transition-opacity cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Sign in with Bansify Account</span>
                  </motion.button>
                </div>
              )}

              <div className="relative z-10 pt-1 text-center">
                <a
                  href={accountUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-light-primary dark:text-dark-primary hover:underline"
                >
                  <span>Manage your Bansify Account</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </motion.section>

          {/* APPEARANCE & DISPLAY */}
          <motion.section {...sectionMotion(0.06)} className="space-y-2.5">
            <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-light-primary dark:text-dark-primary">
              Appearance &amp; Display
            </h2>

            <div className="rounded-[20px] overflow-hidden flex flex-col gap-[2px]">
              <button
                type="button"
                onPointerDown={spawnRipple}
                onClick={onToggleTheme}
                className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-t-[20px] rounded-b-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-card-rose text-on-card-rose flex items-center justify-center shrink-0">
                  <AnimatedThemeIcon isDark={isDarkMode} className="w-5 h-5" strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Dark theme</span>
                  <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {isDarkMode ? 'Obsidian dark surface active' : 'Soft lavender light surface active'}
                  </span>
                </span>
                <PillSwitch checked={isDarkMode} />
              </button>

              <button
                type="button"
                onPointerDown={spawnRipple}
                onClick={onToggleGridView}
                className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-card-purple text-on-card-purple flex items-center justify-center shrink-0">
                  <LayoutGrid className="w-5 h-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Grid view</span>
                  <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {isGridView ? 'Multi-column Bento cards' : 'Single-column list'}
                  </span>
                </span>
                <PillSwitch checked={isGridView} />
              </button>

              <button
                type="button"
                onPointerDown={spawnRipple}
                onClick={onToggleSplitView}
                className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-t-[4px] rounded-b-[20px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-card-blue text-on-card-blue flex items-center justify-center shrink-0">
                  <Columns2 className="w-5 h-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Split editor pane (Desktop)</span>
                  <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {isSplitView ? 'Editor stays open on the right' : 'Full-width notes view'}
                  </span>
                </span>
                <PillSwitch checked={isSplitView} />
              </button>
            </div>
          </motion.section>

          {/* SYNC & BACKUP */}
          <motion.section {...sectionMotion(0.1)} className="space-y-2.5">
            <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-light-primary dark:text-dark-primary">
              {account ? 'Sync, Storage & Backup' : 'Backup & Data'}
            </h2>

            <div className="rounded-[20px] overflow-hidden flex flex-col gap-[2px]">
              {account && syncPrefs && (
                <>
                  <button
                    type="button"
                    onPointerDown={spawnRipple}
                    onClick={() => onUpdateSyncPrefs({ syncEnabled: !syncPrefs.syncEnabled })}
                    className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
                  >
                    <span className="w-10 h-10 rounded-xl bg-card-mint text-on-card-mint flex items-center justify-center shrink-0">
                      <Cloud className="w-5 h-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">Sync notes</span>
                      <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Keep notes updated across devices
                      </span>
                    </span>
                    <PillSwitch checked={syncPrefs.syncEnabled} />
                  </button>

                  <button
                    type="button"
                    onPointerDown={spawnRipple}
                    onClick={() => onUpdateSyncPrefs({ autoSync: !syncPrefs.autoSync })}
                    className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
                  >
                    <span className="w-10 h-10 rounded-xl bg-card-cyan text-on-card-cyan flex items-center justify-center shrink-0">
                      <RefreshCw className="w-5 h-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">Auto-sync</span>
                      <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Sync shortly after you finish typing
                      </span>
                    </span>
                    <PillSwitch checked={syncPrefs.autoSync} />
                  </button>

                  <div className="flex items-center justify-between gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-card-peach text-on-card-peach flex items-center justify-center shrink-0">
                        <Trash2 className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">Trash retention</p>
                        <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          Auto-clear deleted notes after
                        </p>
                      </div>
                    </div>
                    <select
                      aria-label="Trash retention"
                      value={syncPrefs.retentionDays}
                      onChange={(e) => onUpdateSyncPrefs({ retentionDays: Number(e.target.value) })}
                      className="px-3 py-1.5 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest text-xs font-semibold cursor-pointer"
                    >
                      <option value={7}>7 days</option>
                      <option value={30}>30 days</option>
                      <option value={90}>90 days</option>
                    </select>
                  </div>

                  {quota && (
                    <div className="p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container space-y-2.5">
                      <div className="flex items-center gap-3.5">
                        <span className="w-10 h-10 rounded-xl bg-card-blue text-on-card-blue flex items-center justify-center shrink-0">
                          <HardDrive className="w-5 h-5" />
                        </span>
                        <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">Storage</span>
                          <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                            {formatBytes(quota.usedBytes)} / {formatBytes(quota.quotaBytes)}
                          </span>
                        </div>
                      </div>
                      <div className="h-2 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${quotaPct}%` }}
                          transition={SPRING_GENTLE}
                          className="h-full rounded-full bg-card-mint"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              <button
                type="button"
                onPointerDown={spawnRipple}
                onClick={onExportAllNotes}
                className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-card-blue text-on-card-blue flex items-center justify-center shrink-0">
                  <Download className="w-5 h-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Export backup (.json)</span>
                  <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Download all notes to your device
                  </span>
                </span>
              </button>

              <button
                type="button"
                onPointerDown={spawnRipple}
                onClick={() => importRef.current?.click()}
                className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-card-mint text-on-card-mint flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Import backup (.json)</span>
                  <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Merge notes from a saved backup file
                  </span>
                </span>
              </button>
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="Import backup"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportNotes(file);
                  e.target.value = '';
                }}
              />

              {trashCount > 0 && (
                <button
                  type="button"
                  onPointerDown={spawnRipple}
                  onClick={onEmptyTrash}
                  className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
                >
                  <span className="w-10 h-10 rounded-xl bg-card-rose text-on-card-rose flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-light-error dark:text-card-rose">
                      Empty Trash ({trashCount})
                    </span>
                    <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Permanently delete trashed notes
                    </span>
                  </span>
                </button>
              )}

              {!account && (
                <button
                  type="button"
                  onPointerDown={spawnRipple}
                  onClick={onResetSampleNotes}
                  className="m3-ripple w-full text-left flex items-center gap-3.5 p-4 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.995] transition-all cursor-pointer"
                >
                  <span className="w-10 h-10 rounded-xl bg-card-peach text-on-card-peach flex items-center justify-center shrink-0">
                    <RotateCcw className="w-5 h-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Restore sample notes</span>
                    <span className="block text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Reset local notes back to defaults
                    </span>
                  </span>
                </button>
              )}
            </div>
          </motion.section>

          {/* ABOUT */}
          <motion.section {...sectionMotion(0.14)} className="space-y-2.5">
            <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-light-primary dark:text-dark-primary">
              About
            </h2>

            <div className="flex items-center gap-3.5 p-4 rounded-[20px] bg-light-surface-container dark:bg-dark-surface-container">
              <span className="w-10 h-10 rounded-xl bg-card-purple text-on-card-purple flex items-center justify-center shrink-0">
                <Info className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Bansify Notes</p>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Simple notes &amp; checklists for your Bansify Account · Cloudflare Workers &amp; D1
                </p>
              </div>
            </div>
          </motion.section>

          <p className="pt-2 text-center text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Made in India · Part of the Bansify ecosystem
          </p>
        </div>
      </div>
    </div>
  );
};
