import React, { useRef } from 'react';
import { ScallopedBadge } from './ScallopedBadge';
import type { AccountUser } from '../services/oauth';
import type { NotesSettings } from '../services/notesApi';

export type SyncState = 'signed-out' | 'syncing' | 'synced' | 'offline' | 'error';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
  totalNotes: number;
  pinnedCount: number;
  completedTasksCount: number;
  onExportAllNotes: () => void;
  onResetSampleNotes: () => void;
  /** Signed-in Bansify Account, or null when the vault is local-only. */
  account: AccountUser | null;
  syncState: SyncState;
  lastSyncedAt: string | null;
  syncError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  /** Browser-style sync preferences (null until the Worker answers). */
  syncPrefs: NotesSettings | null;
  quota: { usedBytes: number; quotaBytes: number; remainingBytes: number } | null;
  onUpdateSyncPrefs: (patch: Partial<NotesSettings>) => void;
  onImportNotes: (file: File) => void;
  onEmptyTrash: () => void;
}

function initials(name: string | undefined): string {
  if (!name) return 'B';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'B';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return 'never';
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

const SYNC_COPY: Record<SyncState, { label: string; tone: string; icon: string }> = {
  'signed-out': {
    label: 'Local only',
    tone: 'text-light-on-surface-variant dark:text-dark-on-surface-variant',
    icon: 'cloud_off',
  },
  syncing: { label: 'Syncing…', tone: 'text-card-blue', icon: 'cloud_sync' },
  synced: { label: 'Synced', tone: 'text-on-card-mint dark:text-card-mint', icon: 'cloud_done' },
  offline: { label: 'Offline', tone: 'text-card-peach', icon: 'wifi_off' },
  error: { label: 'Sync failed', tone: 'text-card-rose', icon: 'cloud_alert' },
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  onClose,
  isDarkMode,
  onToggleTheme,
  totalNotes,
  pinnedCount,
  completedTasksCount,
  onExportAllNotes,
  onResetSampleNotes,
  account,
  syncState,
  lastSyncedAt,
  syncError,
  onSignIn,
  onSignOut,
  onSyncNow,
  syncPrefs,
  quota,
  onUpdateSyncPrefs,
  onImportNotes,
  onEmptyTrash,
}) => {
  const importRef = useRef<HTMLInputElement>(null);
  if (!isOpen) return null;

  const sync = SYNC_COPY[syncState];
  const displayName = account?.name || account?.username || 'Bansify Account';
  const displayEmail = account?.email || account?.username || 'Not signed in';
  const quotaPct = quota && quota.quotaBytes > 0
    ? Math.min(100, Math.round((quota.usedBytes / quota.quotaBytes) * 100))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="relative w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-[28px] bg-light-surface-container-low dark:bg-dark-surface-container p-4 min-[420px]:p-6 text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant/40 dark:border-dark-outline-variant/50 shadow-2xl">
        <ScallopedBadge
          variant="watermark"
          className="absolute -top-8 -right-8 w-44 h-44 text-card-peach opacity-10"
        />

        <div className="relative z-10 flex flex-col gap-5">
          {/* Header Profile */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="relative w-12 h-12 flex items-center justify-center">
                <ScallopedBadge className="absolute inset-0 w-full h-full text-card-purple" />
                {account?.picture ? (
                  <img
                    src={account.picture}
                    alt=""
                    className="relative z-10 w-8 h-8 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="relative z-10 w-8 h-8 rounded-full bg-dark-primary-container text-dark-on-primary-container flex items-center justify-center font-label text-sm font-semibold">
                    {initials(account?.name || account?.username)}
                  </span>
                )}
              </div>
              <div>
                <h2 id="account-modal-title" className="font-headline text-base min-[420px]:text-lg font-medium leading-snug break-words">
                  {displayName}
                </h2>
                <p className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {displayEmail}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close account modal"
              className="w-9 h-9 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              <span className="material-symbols-outlined icon-sm">close</span>
            </button>
          </div>

          {/* Vault Metrics Bento */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-card-peach text-on-card-peach p-3 flex flex-col justify-between">
              <span className="font-label text-xs font-semibold opacity-80">Active Notes</span>
              <span className="font-headline text-xl min-[420px]:text-2xl font-semibold tabular-nums mt-1">
                {totalNotes}
              </span>
            </div>
            <div className="rounded-2xl bg-card-purple text-on-card-purple p-3 flex flex-col justify-between">
              <span className="font-label text-xs font-semibold opacity-80">Pinned</span>
              <span className="font-headline text-xl min-[420px]:text-2xl font-semibold tabular-nums mt-1">
                {pinnedCount}
              </span>
            </div>
            <div className="rounded-2xl bg-card-mint text-on-card-mint p-3 flex flex-col justify-between">
              <span className="font-label text-xs font-semibold opacity-80">Tasks Done</span>
              <span className="font-headline text-xl min-[420px]:text-2xl font-semibold tabular-nums mt-1">
                {completedTasksCount}
              </span>
            </div>
          </div>

          {/* Account session + sync state */}
          <div className="rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high p-3.5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-card-cyan text-on-card-cyan flex items-center justify-center">
                  <span className="material-symbols-outlined icon-sm">
                    {account ? 'shield_person' : 'cloud_off'}
                  </span>
                </span>
                <div>
                  <div className="font-label text-xs font-semibold">
                    {account ? 'Bansify Account SSO' : 'Not signed in'}
                  </div>
                  <div className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {account ? 'OAuth 2.0 + PKCE (S256)' : 'Notes stay on this device'}
                  </div>
                </div>
              </div>
              <span className={`font-mono text-xs font-semibold ${sync.tone}`}>{sync.label}</span>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 pt-3">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-card-mint text-on-card-mint flex items-center justify-center">
                  <span className="material-symbols-outlined icon-sm">{sync.icon}</span>
                </span>
                <div>
                  <div className="font-label text-xs font-semibold">Vault sync</div>
                  <div className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {account ? `Last sync ${timeAgo(lastSyncedAt)}` : 'Sign in to sync across devices'}
                  </div>
                </div>
              </div>
              {account && (
                <button
                  type="button"
                  onClick={onSyncNow}
                  className="px-3 py-1.5 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest font-label text-[11px] font-semibold hover:opacity-80 transition-opacity cursor-pointer"
                >
                  Sync now
                </button>
              )}
            </div>

            {account && syncError && (
              <p className="font-mono text-[11px] text-card-rose leading-relaxed break-words">{syncError}</p>
            )}

            {/* Browser-style sync preferences */}
            {account && syncPrefs && (
              <div className="flex flex-col gap-2.5 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 pt-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-card-blue text-on-card-blue flex items-center justify-center">
                      <span className="material-symbols-outlined icon-sm">cloud_sync</span>
                    </span>
                    <span>
                      <span className="block font-label text-xs font-semibold">Sync notes</span>
                      <span className="block font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Push + pull across devices
                      </span>
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={syncPrefs.syncEnabled}
                    onChange={(e) => onUpdateSyncPrefs({ syncEnabled: e.target.checked })}
                    className="w-5 h-5 accent-[#4B46C8] cursor-pointer"
                    aria-label="Sync notes"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-card-purple text-on-card-purple flex items-center justify-center">
                      <span className="material-symbols-outlined icon-sm">autorenew</span>
                    </span>
                    <span>
                      <span className="block font-label text-xs font-semibold">Auto-sync</span>
                      <span className="block font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Sync a moment after you type
                      </span>
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={syncPrefs.autoSync}
                    onChange={(e) => onUpdateSyncPrefs({ autoSync: e.target.checked })}
                    className="w-5 h-5 accent-[#4B46C8] cursor-pointer"
                    aria-label="Auto-sync"
                  />
                </label>

                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-card-peach text-on-card-peach flex items-center justify-center">
                      <span className="material-symbols-outlined icon-sm">history</span>
                    </span>
                    <span>
                      <span className="block font-label text-xs font-semibold">Trash retention</span>
                      <span className="block font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Deleted notes are kept this long
                      </span>
                    </span>
                  </span>
                  <select
                    value={syncPrefs.retentionDays}
                    onChange={(e) => onUpdateSyncPrefs({ retentionDays: Number(e.target.value) })}
                    className="px-2 py-1.5 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest font-label text-[11px] font-semibold cursor-pointer"
                    aria-label="Trash retention"
                  >
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                    <option value={90}>90 days</option>
                  </select>
                </div>

                {quota && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-label text-xs font-semibold">Storage</span>
                      <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {formatBytes(quota.usedBytes)} of {formatBytes(quota.quotaBytes)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest overflow-hidden">
                      <div
                        className="h-full rounded-full bg-card-mint transition-all"
                        style={{ width: `${quotaPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2">
            {account ? (
              <button
                type="button"
                onClick={onSignOut}
                className="w-full px-4 py-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-highest flex items-center justify-between transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined icon-md text-card-rose">logout</span>
                  <span className="font-label text-sm font-medium">Sign out of Bansify</span>
                </div>
                <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {account.username || 'this device'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="w-full px-4 py-3 rounded-2xl bg-card-purple text-on-card-purple hover:opacity-90 flex items-center justify-between transition-opacity cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined icon-md">passkey</span>
                  <span className="font-label text-sm font-semibold">
                    Sign in with Bansify Account
                  </span>
                </div>
                <span className="material-symbols-outlined icon-sm">chevron_right</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              className="w-full px-4 py-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-highest flex items-center justify-between transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined icon-md text-card-purple">
                  {isDarkMode ? 'light_mode' : 'dark_mode'}
                </span>
                <span className="font-label text-sm font-medium">Appearance Mode</span>
              </div>
              <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {isDarkMode ? 'Dark Surface (#121118)' : 'Light Surface (#F7F5FA)'}
              </span>
            </button>

            <button
              type="button"
              onClick={onExportAllNotes}
              className="w-full px-4 py-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-highest flex items-center justify-between transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined icon-md text-card-blue">download</span>
                <span className="font-label text-sm font-medium">Export Vault Backup (.json)</span>
              </div>
              <span className="material-symbols-outlined icon-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                chevron_right
              </span>
            </button>

            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="w-full px-4 py-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-highest flex items-center justify-between transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined icon-md text-card-mint">upload</span>
                <span className="font-label text-sm font-medium">Import Vault Backup (.json)</span>
              </div>
              <span className="material-symbols-outlined icon-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                chevron_right
              </span>
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label="Import vault backup"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportNotes(file);
                e.target.value = '';
              }}
            />

            {account && (
              <button
                type="button"
                onClick={onEmptyTrash}
                className="w-full px-4 py-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-highest flex items-center justify-between transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined icon-md text-card-rose">delete_sweep</span>
                  <span className="font-label text-sm font-medium">Empty Trash (permanent)</span>
                </div>
                <span className="material-symbols-outlined icon-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  chevron_right
                </span>
              </button>
            )}

            {!account && (
              <button
                type="button"
                onClick={() => {
                  onResetSampleNotes();
                  onClose();
                }}
                className="w-full px-4 py-3 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-highest flex items-center justify-between transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined icon-md text-card-peach">restart_alt</span>
                  <span className="font-label text-sm font-medium">Restore Default Bansify Notes</span>
                </div>
                <span className="material-symbols-outlined icon-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  chevron_right
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
