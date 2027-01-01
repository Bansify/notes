/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  LayoutGroup,
  MotionConfig,
  motion,
  type PanInfo,
} from 'motion/react';
import {
  CheckCircle2,
  Columns2,
  LayoutGrid,
  List,
  Menu,
  Plus,
  Search,
  StickyNote,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  BACKDROP_TRANSITION,
  M3_EMPHASIZED,
  M3_EMPHASIZED_ACCEL,
  M3_EMPHASIZED_DECEL,
  SCREEN_TRANSITION,
  SPRING_BOUNCY,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  spawnRipple,
} from './motion';
import { AccountAvatarButton } from './components/AccountAvatarButton';
import { AccountSheet } from './components/AccountSheet';
import { NoteCard } from './components/NoteCard';
import { NoteEditor } from './components/NoteEditor';
import { ScallopedBadge, ScallopedWatermark } from './components/ScallopedBadge';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { VoiceRecorderModal } from './components/VoiceRecorderModal';
import {
  CATEGORY_DEFAULT_COLOR,
  CATEGORY_ICONS,
  INITIAL_NOTES,
  isUnmodifiedSeedNote,
  type FilterTab,
  type Note,
  type NoteCategory,
  type SyncState,
} from './types';
import {
  completeSignIn,
  fetchUserInfo,
  getAccessToken,
  hasStoredSession,
  signOut as signOutOAuth,
  startSignIn,
  type AccountUser,
} from './services/oauth';
import {
  NotesApiError,
  buildReauthUrl,
  emptyTrash as emptyTrashRemote,
  getSessionMeta,
  getSettings,
  signOutAccount as signOutAccountRemote,
  signOutAllAccounts as signOutAllAccountsRemote,
  switchAccount as switchAccountRemote,
  updateSettings as updateSettingsRemote,
  type AccountSummary,
  type NotesSettings,
  type SessionInfo,
} from './services/notesApi';
import { navigateToAccount, onUrlAccountChange } from './services/authuser';
import { manageHrefFor } from './services/accountMenu';
import { preloadAccountWidget } from './services/accountWidget';
import { requestIdentity, resetSessionRequests } from './services/sessionClient';
import { applyPlan, queuePending, setCursor, setSyncScope, syncNow } from './services/sync';

const STORAGE_KEY = 'bansify_notes_vault_v1';
const THEME_STORAGE_KEY = 'bansify_notes_theme_v1';
const SPLIT_STORAGE_KEY = 'bansify_notes_split_v1';
const GRID_STORAGE_KEY = 'bansify_notes_grid_v1';
const EPOCH_CURSOR = '1970-01-01T00:00:00.000Z';
const PUSH_DEBOUNCE_MS = 1200;

const FILTER_TITLES: Record<FilterTab, string> = {
  All: 'All notes',
  Pinned: 'Pinned',
  Product: 'Product',
  Design: 'Design',
  Personal: 'Personal',
  Dev: 'Dev',
  Reading: 'Reading',
  Travel: 'Travel',
  Archived: 'Archive',
  Trash: 'Trash',
};

function toAccountUser(session: SessionInfo): AccountUser {
  return {
    sub: session.user.username,
    username: session.user.username,
    name: session.user.name || undefined,
    email: session.user.email,
    picture: session.user.avatarUrl,
  };
}

function readStoredNotes(key: string, fallback: Note[]): Note[] {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function groupedRowRadius(index: number, total: number): string {
  if (total <= 1) return 'rounded-[20px]';
  if (index === 0) return 'rounded-t-[20px] rounded-b-[4px]';
  if (index === total - 1) return 'rounded-t-[4px] rounded-b-[20px]';
  return 'rounded-[4px]';
}

export default function App() {
  const [notes, setNotes] = useState<Note[]>(() => {
    const existing = readStoredNotes(STORAGE_KEY, INITIAL_NOTES);
    return existing.length > 0 ? existing : INITIAL_NOTES;
  });

  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const [isGridView, setIsGridView] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(GRID_STORAGE_KEY);
      return saved ? saved === 'grid' : true;
    } catch {
      return true;
    }
  });

  const [isSplitView, setIsSplitView] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SPLIT_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [activeFilter, setActiveFilter] = useState<FilterTab>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState<boolean>(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState<boolean>(false);
  const [accountAnchor, setAccountAnchor] = useState<HTMLElement | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [account, setAccount] = useState<AccountUser | null>(null);
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState<number>(0);
  const [syncState, setSyncState] = useState<SyncState>('signed-out');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [syncPrefs, setSyncPrefs] = useState<NotesSettings | null>(null);
  const [quota, setQuota] = useState<{
    usedBytes: number;
    quotaBytes: number;
    remainingBytes: number;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const hydratedRef = useRef(false);
  const notesRef = useRef<Note[]>(notes);
  notesRef.current = notes;
  const syncPrefsRef = useRef<NotesSettings | null>(null);
  syncPrefsRef.current = syncPrefs;

  const storageKey = account?.username ? `${STORAGE_KEY}:${account.username}` : STORAGE_KEY;

  // Persist notes cleanly for current context.
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(notes));
      if (!account) localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // ignore quota errors
    }
  }, [notes, storageKey, account]);

  // Apply light/dark theme + browser theme-color with smooth one-shot surface blend.
  const firstThemePaintRef = useRef(true);
  useEffect(() => {
    const root = document.documentElement;
    let cleanupTimer: number | undefined;
    if (!firstThemePaintRef.current) {
      root.classList.add('theme-transitioning');
      cleanupTimer = window.setTimeout(() => root.classList.remove('theme-transitioning'), 280);
    }
    firstThemePaintRef.current = false;
    root.classList.toggle('dark', isDarkMode);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = isDarkMode ? '#121118' : '#F7F5FA';
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDarkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
    return () => {
      if (cleanupTimer !== undefined) window.clearTimeout(cleanupTimer);
    };
  }, [isDarkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(GRID_STORAGE_KEY, isGridView ? 'grid' : 'list');
    } catch {
      // ignore
    }
  }, [isGridView]);

  useEffect(() => {
    try {
      localStorage.setItem(SPLIT_STORAGE_KEY, isSplitView ? '1' : '0');
    } catch {
      // ignore
    }
  }, [isSplitView]);

  // Ensure the full header and sidebar always render even when embedded.
  useEffect(() => {
    delete document.documentElement.dataset.embed;
  }, []);

  const showToast = useCallback((msg: string) => setToastMessage(msg), []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const openAccountSheet = useCallback((anchor: HTMLElement | null) => {
    setAccountAnchor(anchor);
    setAccountSheetOpen(true);
  }, []);

  // ---------------------------------------------------------------------------
  // Bansify Account session + two-way sync
  // ---------------------------------------------------------------------------
  const syncErrorState = (err: unknown): SyncState => {
    if (!navigator.onLine) return 'offline';
    return err instanceof NotesApiError && err.status === 401 ? 'signed-out' : 'error';
  };

  const runSync = useCallback(async (snapshot: Note[]) => {
    const prefs = syncPrefsRef.current;
    if (prefs && prefs.syncEnabled === false) return;
    setSyncState('syncing');
    try {
      const { summary, plan } = await syncNow(snapshot);
      setNotes((prev) => {
        const merged = applyPlan(prev, plan);
        if (summary.pushed > 0 || plan.toUpsert.length > 0 || plan.toDelete.length > 0) {
          return merged.filter((n) => !isUnmodifiedSeedNote(n));
        }
        return merged;
      });
      setLastSyncedAt(new Date().toISOString());
      setSyncState(navigator.onLine ? 'synced' : 'offline');
      setSyncError(null);
      return summary;
    } catch (err) {
      setSyncState(syncErrorState(err));
      setSyncError(
        err instanceof NotesApiError
          ? `[${err.status} ${err.code}] ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Sync failed',
      );
      throw err;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    hydratedRef.current = false;

    const restoreViaUserinfo = async (): Promise<AccountUser | null> => {
      const token = await getAccessToken();
      if (!token) return null;
      try {
        return await fetchUserInfo(token);
      } catch {
        return null;
      }
    };

    const run = async () => {
      try {
        let fromCallback: AccountUser | null = null;
        if (sessionEpoch === 0) {
          try {
            fromCallback = await completeSignIn();
            if (fromCallback) {
              window.history.replaceState({}, '', window.location.pathname);
            }
          } catch (callbackErr) {
            // A failed callback used to be a console.warn only: the person landed
            // back on the app with no idea why they were still signed out.
            const detail = callbackErr instanceof Error ? callbackErr.message : 'Sign-in did not complete.';
            setToastMessage(`Sign-in failed: ${detail}`);
            // Drop ?code=&state= so a reload does not replay a spent code.
            window.history.replaceState({}, '', window.location.pathname);
            console.warn('signin_callback_failed', detail);
          }
        }

        let session: SessionInfo | null = null;
        let identityUnavailable = false;
        try {
          const shared = requestIdentity();
          session = await shared.promise;
          shared.release();
        } catch (err) {
          session = null;
          // 401 is "signed out"; a network failure or 5xx is "not right now".
          const status = typeof (err as { status?: unknown })?.status;
          identityUnavailable = typeof status !== 'number' || status === 0 || status >= 500;
        }
        if (session && (!session.user || typeof session.user.username !== 'string')) {
          session = null;
        }
        if (cancelled) return;

        let user: AccountUser | null = null;
        if (session) user = toAccountUser(session);
        else if (fromCallback) user = fromCallback;
        else if (hasStoredSession()) user = await restoreViaUserinfo();
        if (cancelled) return;

        if (!user) {
          // This browser had a session, so a failing Accounts is an outage, not a
          // sign-out. Keep the cached notes on screen and say we are offline
          // instead of dropping the person into the signed-out demo notes.
          if (identityUnavailable && hasStoredSession()) {
            hydratedRef.current = true;
            setSyncState('offline');
            return;
          }
          setSyncScope(null);
          setAccount(null);
          setSessionInfo(null);
          setSyncPrefs(null);
          setQuota(null);
          hydratedRef.current = true;
          setSyncState('signed-out');
          return;
        }

        // Load account-scoped notes if we switched accounts; on first boot keep
        // any legacy local notes under STORAGE_KEY so nothing is lost.
        setSyncScope(user.username ?? null);
        let initialSnapshot = notesRef.current;
        if (user.username) {
          const scoped = readStoredNotes(`${STORAGE_KEY}:${user.username}`, []);
          if (sessionEpoch > 0) {
            initialSnapshot = scoped;
            setNotes(scoped);
            notesRef.current = scoped;
          } else if (scoped.length > 0) {
            initialSnapshot = scoped;
            setNotes(scoped);
            notesRef.current = scoped;
          }
        }

        setAccount(user);
        setSessionInfo(session);
        if (session?.accountsWebOrigin) {
          preloadAccountWidget(session.accountsWebOrigin);
        }
        if (fromCallback) {
          showToast(`Signed in as ${user.name || user.username || 'Bansify Account'}`);
        }

        // Deferred metadata (non-blocking, like Mail).
        try {
          const meta = await getSessionMeta();
          if (cancelled) return;
          setSyncPrefs(meta.settings);
          setQuota(meta.quota);
        } catch {
          try {
            const settings = await getSettings();
            if (cancelled) return;
            setSyncPrefs(settings.settings);
            setQuota(settings.quota);
          } catch {
            // keep local defaults
          }
        }

        setSyncState('syncing');
        try {
          await runSync(initialSnapshot);
        } catch {
          // error already recorded
        } finally {
          hydratedRef.current = true;
        }
      } catch {
        if (cancelled) return;
        hydratedRef.current = true;
        setSyncState('signed-out');
        setSyncError(null);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [runSync, sessionEpoch, showToast]);

  // Follow browser Back/Forward between /u/0/ and /u/1/.
  useEffect(() => {
    return onUrlAccountChange(() => {
      setSyncScope(null);
      setCursor(EPOCH_CURSOR);
      resetSessionRequests();
      setSelectedNoteId(null);
      setSessionEpoch((n) => n + 1);
    });
  }, []);

  // Debounced auto-sync after edits.
  useEffect(() => {
    if (!account || !hydratedRef.current) return;
    const prefs = syncPrefsRef.current;
    if (prefs && (prefs.syncEnabled === false || prefs.autoSync === false)) return;
    if (!navigator.onLine) {
      setSyncState('offline');
      return;
    }
    let cancelled = false;
    setSyncState('syncing');

    const timer = window.setTimeout(async () => {
      try {
        await runSync(notesRef.current);
      } catch {
        if (cancelled) return;
      }
    }, PUSH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [notes, account, runSync]);

  // Online/offline listeners.
  useEffect(() => {
    const onOffline = () => {
      setIsOffline(true);
      setSyncState((prev) => (prev === 'signed-out' ? prev : 'offline'));
    };
    const onOnline = () => {
      setIsOffline(false);
      if (account && hydratedRef.current) {
        void runSync(notesRef.current).catch(() => undefined);
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [account, runSync]);

  // Account actions (exact Mail-style multi-account switching & sign-out).
  const handleSignIn = useCallback(() => {
    void startSignIn(window.location.pathname + window.location.hash);
  }, []);

  const clearSignedInState = useCallback(() => {
    setCursor(EPOCH_CURSOR);
    resetSessionRequests();
    setAccount(null);
    setSessionInfo(null);
    setSyncPrefs(null);
    setQuota(null);
    setSyncState('signed-out');
    setLastSyncedAt(null);
    setSyncError(null);
    setSelectedNoteId(null);
    const localNotes = readStoredNotes(STORAGE_KEY, INITIAL_NOTES);
    setNotes(localNotes.length > 0 ? localNotes : INITIAL_NOTES);
  }, []);

  /** Set while an account switch is in flight, so auto-sync stands down. */
  const isSwitchingRef = useRef(false);

  const handleSwitchAccount = useCallback(
    async (target: AccountSummary) => {
      if (sessionInfo?.activeId === target.id) return;
      if (isSwitchingRef.current) return;
      isSwitchingRef.current = true;

      try {
        // Ask Accounts FIRST. Changing the URL before this resolved meant any
        // in-flight sync read the new /u/<slot>/ while notesRef still held the
        // previous account's notes, and pushed them into the target mailbox.
        if (sessionInfo?.source === 'cookie') {
          await switchAccountRemote({ id: target.id });
        }
        navigateToAccount(target.authuser);
        setCursor(EPOCH_CURSOR);
        resetSessionRequests();
        setSelectedNoteId(null);
        setSessionEpoch((n) => n + 1);
        showToast(`Switched to ${target.email}`);
      } catch (err) {
        if (err instanceof NotesApiError && err.status === 409) {
          const url =
            err.reauthUrl ||
            (sessionInfo?.accountsWebOrigin
              ? buildReauthUrl(sessionInfo.accountsWebOrigin, target.authuser, target.username)
              : '');
          if (url) {
            window.location.assign(url);
            return;
          }
        }
        showToast(err instanceof Error ? err.message : 'Could not switch account');
      } finally {
        isSwitchingRef.current = false;
      }
    },
    [sessionInfo, showToast],
  );

  const handleSignOutSlot = useCallback(
    async (slotId: string) => {
      if (sessionInfo?.source === 'cookie') {
        try {
          const info = await signOutAccountRemote(slotId);
          if (info.signedOutAll || info.accounts.length === 0) {
            await signOutOAuth();
            clearSignedInState();
            showToast('Signed out of Bansify');
            return;
          }
          if (slotId === sessionInfo.activeId) {
            const next = info.accounts.find((a) => a.id === info.activeId) ?? info.accounts[0];
            navigateToAccount(next.authuser);
            setCursor(EPOCH_CURSOR);
            resetSessionRequests();
            setSelectedNoteId(null);
          }
          setSessionEpoch((n) => n + 1);
          showToast('Signed out account');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Could not sign out account');
        }
        return;
      }

      await signOutOAuth();
      clearSignedInState();
      showToast('Signed out of Bansify');
    },
    [sessionInfo, clearSignedInState, showToast],
  );

  const handleSignOutAll = useCallback(async () => {
    if (sessionInfo?.source === 'cookie') {
      try {
        await signOutAllAccountsRemote();
      } catch {
        // still clear local bearer session below
      }
    }
    await signOutOAuth();
    clearSignedInState();
    showToast('Signed out of Bansify');
  }, [sessionInfo, clearSignedInState, showToast]);

  const handleSyncNow = useCallback(async () => {
    if (!account) return;
    try {
      await runSync(notesRef.current);
      showToast('Notes synced');
    } catch {
      showToast('Sync failed - will retry when online');
    }
  }, [account, runSync, showToast]);

  const handleUpdateSyncPrefs = useCallback(
    async (patch: Partial<NotesSettings>) => {
      setSyncPrefs((prev) => (prev ? { ...prev, ...patch } : prev));
      try {
        const updated = await updateSettingsRemote(patch);
        setSyncPrefs(updated);
        showToast('Preferences saved');
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Could not save preferences');
      }
    },
    [showToast],
  );

  // ---------------------------------------------------------------------------
  // Note queries & mutations
  // ---------------------------------------------------------------------------
  const activeNotes = useMemo(
    () => notes.filter((n) => !n.trashed && !n.archived),
    [notes],
  );

  const counts = useMemo(() => {
    const byCategory: Record<NoteCategory, number> = {
      Product: 0,
      Design: 0,
      Personal: 0,
      Dev: 0,
      Reading: 0,
      Travel: 0,
    };
    let pinned = 0;
    for (const note of activeNotes) {
      if (note.pinned) pinned += 1;
      if (note.category in byCategory) byCategory[note.category] += 1;
    }
    return {
      all: activeNotes.length,
      pinned,
      archived: notes.filter((n) => n.archived && !n.trashed).length,
      trash: notes.filter((n) => n.trashed).length,
      byCategory,
    };
  }, [activeNotes, notes]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes
      .filter((note) => {
        if (activeFilter === 'Trash') return note.trashed;
        if (activeFilter === 'Archived') return note.archived && !note.trashed;
        if (note.trashed || note.archived) return false;
        if (activeFilter === 'Pinned') return note.pinned;
        if (activeFilter !== 'All') return note.category === activeFilter;
        return true;
      })
      .filter((note) => {
        if (!q) return true;
        return (
          note.title.toLowerCase().includes(q) ||
          note.body.toLowerCase().includes(q) ||
          note.category.toLowerCase().includes(q) ||
          note.tags.some((t) => t.toLowerCase().includes(q)) ||
          note.checklist.some((c) => c.text.toLowerCase().includes(q)) ||
          note.callouts.some(
            (c) => c.label.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
          )
        );
      })
      .sort((a, b) => b.updatedTimestamp - a.updatedTimestamp);
  }, [notes, activeFilter, searchQuery]);

  const pinnedNotes = useMemo(
    () =>
      activeFilter === 'Trash' || activeFilter === 'Archived'
        ? []
        : filteredNotes.filter((n) => n.pinned),
    [filteredNotes, activeFilter],
  );

  const otherNotes = useMemo(
    () =>
      activeFilter === 'Pinned'
        ? []
        : activeFilter === 'Trash' || activeFilter === 'Archived'
          ? filteredNotes
          : filteredNotes.filter((n) => !n.pinned),
    [filteredNotes, activeFilter],
  );

  const selectedNote = useMemo(
    () => (selectedNoteId ? notes.find((n) => n.id === selectedNoteId) ?? null : null),
    [notes, selectedNoteId],
  );

  const handleCreateNote = useCallback(() => {
    const isLabel =
      activeFilter !== 'All' &&
      activeFilter !== 'Pinned' &&
      activeFilter !== 'Archived' &&
      activeFilter !== 'Trash';
    const category: NoteCategory = isLabel ? (activeFilter as NoteCategory) : 'Personal';

    const newNote: Note = {
      id: `note-${Date.now()}`,
      title: '',
      category,
      color: CATEGORY_DEFAULT_COLOR[category] || 'purple',
      icon: CATEGORY_ICONS[category] || 'description',
      pinned: activeFilter === 'Pinned',
      archived: false,
      trashed: false,
      locked: false,
      checklistTitle: 'Checklist',
      checklist: [],
      body: '',
      callouts: [],
      tags: [],
      attachments: [],
      voiceMemos: [],
      updatedAt: 'Just now',
      updatedTimestamp: Date.now(),
    };

    if (activeFilter === 'Archived' || activeFilter === 'Trash') {
      setActiveFilter('All');
    }
    setIsSettingsOpen(false);
    setNotes((prev) => [newNote, ...prev]);
    setSelectedNoteId(newNote.id);
  }, [activeFilter]);

  const handleUpdateNote = useCallback((updated: Note) => {
    setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
  }, []);

  const handleTogglePin = useCallback((e: React.MouseEvent, noteId: string) => {
    e.stopPropagation();
    setNotes((prev) =>
      prev.map((n) =>
        n.id === noteId
          ? { ...n, pinned: !n.pinned, updatedAt: 'Just now', updatedTimestamp: Date.now() }
          : n,
      ),
    );
  }, []);

  const handleToggleCheckItemOnCard = useCallback(
    (e: React.MouseEvent, noteId: string, itemId: string) => {
      e.stopPropagation();
      setNotes((prev) =>
        prev.map((n) =>
          n.id === noteId
            ? {
                ...n,
                checklist: n.checklist.map((item) =>
                  item.id === itemId ? { ...item, checked: !item.checked } : item,
                ),
                updatedAt: 'Just now',
                updatedTimestamp: Date.now(),
              }
            : n,
        ),
      );
    },
    [],
  );

  const handleDeleteNote = useCallback(
    (noteId: string) => {
      const target = notesRef.current.find((n) => n.id === noteId);
      if (!target) return;

      if (target.trashed) {
        setNotes((prev) => prev.filter((n) => n.id !== noteId));
        queuePending([noteId]);
        setSelectedNoteId((cur) => (cur === noteId ? null : cur));
        showToast('Deleted permanently');
      } else {
        setNotes((prev) =>
          prev.map((n) =>
            n.id === noteId
              ? {
                  ...n,
                  trashed: true,
                  pinned: false,
                  updatedAt: 'Just now',
                  updatedTimestamp: Date.now(),
                }
              : n,
          ),
        );
        setSelectedNoteId((cur) => (cur === noteId ? null : cur));
        showToast('Moved to Trash');
      }
    },
    [showToast],
  );

  const handleRestoreNote = useCallback(
    (noteId: string) => {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === noteId
            ? { ...n, trashed: false, updatedAt: 'Just now', updatedTimestamp: Date.now() }
            : n,
        ),
      );
      showToast('Note restored');
    },
    [showToast],
  );

  const handleDuplicateNote = useCallback(
    (note: Note) => {
      const copy: Note = {
        ...note,
        id: `note-${Date.now()}`,
        title: note.title ? `${note.title} (Copy)` : 'Untitled note (Copy)',
        updatedAt: 'Just now',
        updatedTimestamp: Date.now(),
      };
      setNotes((prev) => [copy, ...prev]);
      setSelectedNoteId(copy.id);
      showToast('Duplicated note');
    },
    [showToast],
  );

  const handleSaveVoiceMemo = useCallback(
    (transcript: string, durationSec: number) => {
      if (!selectedNote) return;
      handleUpdateNote({
        ...selectedNote,
        voiceMemos: [
          ...selectedNote.voiceMemos,
          { id: `vm-${Date.now()}`, durationSec, transcript, timestamp: 'Just now' },
        ],
        body: selectedNote.body ? `${selectedNote.body}\n\n${transcript}` : transcript,
        updatedAt: 'Just now',
        updatedTimestamp: Date.now(),
      });
      showToast('Voice note added');
    },
    [selectedNote, handleUpdateNote, showToast],
  );

  const handleExportAllNotes = useCallback(() => {
    const blob = new Blob([JSON.stringify(notesRef.current, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bansify-notes-backup.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup exported');
  }, [showToast]);

  const handleImportNotes = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '[]'));
          const incoming: Note[] = Array.isArray(parsed) ? parsed : parsed.notes;
          if (!Array.isArray(incoming) || incoming.length === 0) {
            showToast('No notes found in file');
            return;
          }
          setNotes((prev) => {
            const byId = new Map(prev.map((n) => [n.id, n]));
            let added = 0;
            for (const raw of incoming) {
              if (!raw || typeof raw.id !== 'string') continue;
              const note: Note = {
                id: raw.id,
                title: typeof raw.title === 'string' ? raw.title : '',
                category: typeof raw.category === 'string' ? raw.category : 'Personal',
                color: raw.color || 'blue',
                icon: raw.icon || 'file',
                pinned: Boolean(raw.pinned),
                archived: Boolean(raw.archived),
                trashed: Boolean(raw.trashed),
                locked: Boolean(raw.locked),
                checklistTitle: typeof raw.checklistTitle === 'string' ? raw.checklistTitle : '',
                checklist: Array.isArray(raw.checklist) ? raw.checklist : [],
                body: typeof raw.body === 'string' ? raw.body : '',
                callouts: Array.isArray(raw.callouts) ? raw.callouts : [],
                tags: Array.isArray(raw.tags) ? raw.tags : [],
                attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
                voiceMemos: Array.isArray(raw.voiceMemos) ? raw.voiceMemos : [],
                updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : 'Just now',
                updatedTimestamp: typeof raw.updatedTimestamp === 'number' ? raw.updatedTimestamp : Date.now(),
              };
              const existing = byId.get(note.id);
              if (!existing || (note.updatedTimestamp || 0) > (existing.updatedTimestamp || 0)) {
                byId.set(note.id, note);
                added += 1;
              }
            }
            showToast(`Imported ${added} ${added === 1 ? 'note' : 'notes'}`);
            return [...byId.values()].sort(
              (a, b) => (b.updatedTimestamp || 0) - (a.updatedTimestamp || 0),
            );
          });
        } catch {
          showToast('Invalid backup file');
        }
      };
      reader.readAsText(file);
    },
    [showToast],
  );

  const handleEmptyTrash = useCallback(async () => {
    const trashedIds = notesRef.current.filter((n) => n.trashed).map((n) => n.id);
    if (trashedIds.length === 0) return;

    if (account) {
      try {
        await emptyTrashRemote();
      } catch {
        queuePending(trashedIds);
      }
    }
    setNotes((prev) => prev.filter((n) => !n.trashed));
    setSelectedNoteId((cur) => (cur && trashedIds.includes(cur) ? null : cur));
    showToast(`Emptied Trash (${trashedIds.length})`);
  }, [account, showToast]);

  const handleResetSampleNotes = useCallback(() => {
    setNotes(INITIAL_NOTES);
    setSelectedNoteId(null);
    setActiveFilter('All');
    setSearchQuery('');
    setIsSettingsOpen(false);
    showToast('Restored sample notes');
  }, [showToast]);

  // Keyboard shortcuts (Mail parity: Shift+A account menu, / search, n new, Esc back).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (mobileNavOpen) {
          setMobileNavOpen(false);
          return;
        }
        if (accountSheetOpen || isVoiceModalOpen) return;
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
          return;
        }
        if (selectedNoteId && !isSplitView) {
          setSelectedNoteId(null);
        }
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.shiftKey && (event.key === 'A' || event.key === 'a')) {
        event.preventDefault();
        const anchor =
          (document.querySelector('button[aria-label^="Accounts ("]') as HTMLElement | null) ??
          (document.querySelector('button[aria-label="Account details"]') as HTMLElement | null) ??
          (document.querySelector(
            'button[aria-label="Sign in or open account menu"]',
          ) as HTMLElement | null);
        openAccountSheet(anchor);
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === '/') {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === 'n' || event.key === 'N') {
        event.preventDefault();
        handleCreateNote();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    mobileNavOpen,
    accountSheetOpen,
    isVoiceModalOpen,
    isSettingsOpen,
    selectedNoteId,
    isSplitView,
    openAccountSheet,
    handleCreateNote,
  ]);

  const accountCount = sessionInfo?.accounts.length ?? (account ? 1 : 0);
  const accountUrl = manageHrefFor(
    sessionInfo?.accountsWebOrigin || 'https://accounts.bansify.com',
    sessionInfo?.authuser ?? 0,
    sessionInfo?.accountUrl,
  );
  const theme: 'light' | 'dark' = isDarkMode ? 'dark' : 'light';

  const renderSidebar = (variant: 'desktop' | 'drawer') => (
    <Sidebar
      variant={variant}
      open={sidebarOpen}
      activeFilter={activeFilter}
      isSettingsOpen={isSettingsOpen}
      counts={counts}
      account={account}
      accountCount={accountCount}
      syncState={syncState}
      isDarkMode={isDarkMode}
      onToggleRail={() => setSidebarOpen((v) => !v)}
      onCloseDrawer={() => setMobileNavOpen(false)}
      onSelectFilter={(filter) => {
        setActiveFilter(filter);
        setIsSettingsOpen(false);
        if (!isSplitView) setSelectedNoteId(null);
      }}
      onCreateNote={handleCreateNote}
      onOpenSettings={() => setIsSettingsOpen(true)}
      onOpenAccountSheet={(anchor) => {
        if (variant === 'drawer') {
          setMobileNavOpen(false);
          openAccountSheet(null);
        } else {
          openAccountSheet(anchor);
        }
      }}
      onToggleTheme={() => setIsDarkMode((v) => !v)}
      onRetrySync={() => void handleSyncNow()}
    />
  );

  const handleDrawerDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.x < -75 || info.velocity.x < -380) {
        setMobileNavOpen(false);
      }
    },
    [],
  );

  const notesFeed = (compactCols: boolean) => (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-24 md:pb-8 pt-2">
      <div
        className={
          compactCols
            ? 'flex flex-col gap-5'
            : 'mx-auto w-full max-w-5xl flex flex-col gap-6'
        }
      >
        {/* Section Heading */}
        <div className="flex items-center justify-between gap-2 px-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={searchQuery.trim() ? 'search' : activeFilter}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: M3_EMPHASIZED }}
              className="flex items-baseline gap-2.5 min-w-0"
            >
              <h1 className="text-[20px] font-bold tracking-tight text-light-on-surface dark:text-dark-on-surface truncate">
                {searchQuery.trim() ? 'Search results' : FILTER_TITLES[activeFilter]}
              </h1>
              <span className="font-mono text-xs text-light-outline dark:text-dark-outline tabular-nums shrink-0">
                {filteredNotes.length}
              </span>
            </motion.div>
          </AnimatePresence>

          <div className="flex items-center gap-1.5">
            {activeFilter === 'Trash' && counts.trash > 0 && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onPointerDown={spawnRipple}
                onClick={() => void handleEmptyTrash()}
                className="m3-ripple inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-light-error-container/60 dark:bg-dark-error-container/40 text-light-error dark:text-dark-error text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Empty Trash</span>
              </motion.button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={SPRING_SNAPPY}
              onClick={() => setIsGridView((v) => !v)}
              aria-label={isGridView ? 'Switch to list view' : 'Switch to grid view'}
              title={isGridView ? 'List view' : 'Grid view'}
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={isGridView ? 'list' : 'grid'}
                  initial={{ scale: 0.6, rotate: -30, opacity: 0 }}
                  animate={{ scale: 1, rotate: 0, opacity: 1 }}
                  exit={{ scale: 0.6, rotate: 30, opacity: 0 }}
                  transition={{ duration: 0.16, ease: M3_EMPHASIZED }}
                  className="inline-flex"
                >
                  {isGridView ? <List className="w-4 h-4" /> : <LayoutGrid className="w-4 h-4" />}
                </motion.span>
              </AnimatePresence>
            </motion.button>
          </div>
        </div>

        {/* Empty State */}
        {filteredNotes.length === 0 ? (
          <motion.div
            key={`empty-${activeFilter}-${Boolean(searchQuery.trim())}`}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={SPRING_GENTLE}
            className="my-12 mx-auto max-w-sm rounded-[24px] bg-light-surface-container dark:bg-dark-surface-container p-8 flex flex-col items-center text-center gap-3"
          >
            <motion.span
              initial={{ rotate: -18, scale: 0.8 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={SPRING_BOUNCY}
              className="relative w-12 h-12 flex items-center justify-center"
            >
              <ScallopedBadge className="absolute inset-0 w-full h-full text-card-purple" />
              <StickyNote className="relative z-10 w-5 h-5 text-on-card-purple" />
            </motion.span>
            <p className="text-[15px] font-semibold">
              {searchQuery.trim()
                ? 'No matching notes'
                : activeFilter === 'Trash'
                  ? 'Trash is empty'
                  : activeFilter === 'Archived'
                    ? 'No archived notes'
                    : 'No notes here yet'}
            </p>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {searchQuery.trim()
                ? `Nothing matched "${searchQuery.trim()}".`
                : activeFilter === 'Trash' || activeFilter === 'Archived'
                  ? 'Notes you move here will appear in this folder.'
                  : 'Create your first note to get started.'}
            </p>
            {activeFilter !== 'Trash' && activeFilter !== 'Archived' && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                transition={SPRING_SNAPPY}
                onPointerDown={spawnRipple}
                onClick={() => {
                  setSearchQuery('');
                  handleCreateNote();
                }}
                className="m3-ripple mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-card-mint text-on-card-mint text-xs font-semibold cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>New note</span>
              </motion.button>
            )}
          </motion.div>
        ) : (
          <LayoutGroup id="notes-feed">
            {/* Pinned Notes */}
            <AnimatePresence initial={false}>
              {pinnedNotes.length > 0 && (
                <motion.section
                  key="pinned-section"
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
                  transition={SPRING_GENTLE}
                  className="flex flex-col gap-2.5"
                  aria-labelledby="pinned-heading"
                >
                  <h2
                    id="pinned-heading"
                    className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-amber-700 dark:text-card-peach"
                  >
                    Pinned
                  </h2>
                  {isGridView ? (
                    <div
                      className={
                        compactCols
                          ? 'grid grid-cols-1 xl:grid-cols-2 gap-3'
                          : 'grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 gap-3'
                      }
                    >
                      <AnimatePresence mode="popLayout">
                        {pinnedNotes.map((note, idx) => (
                          <NoteCard
                            key={note.id}
                            note={note}
                            index={idx}
                            variant="pastel-pinned"
                            isSelected={selectedNoteId === note.id}
                            onSelect={setSelectedNoteId}
                            onTogglePin={handleTogglePin}
                            onToggleCheckItem={handleToggleCheckItemOnCard}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-[2px]">
                      <AnimatePresence mode="popLayout">
                        {pinnedNotes.map((note, idx) => (
                          <NoteCard
                            key={note.id}
                            note={note}
                            index={idx}
                            variant="list"
                            radiusClass={groupedRowRadius(idx, pinnedNotes.length)}
                            isSelected={selectedNoteId === note.id}
                            onSelect={setSelectedNoteId}
                            onTogglePin={handleTogglePin}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  )}
                </motion.section>
              )}
            </AnimatePresence>

            {/* Other Notes */}
            <AnimatePresence initial={false}>
              {otherNotes.length > 0 && (
                <motion.section
                  key="other-section"
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
                  transition={SPRING_GENTLE}
                  className="flex flex-col gap-2.5"
                  aria-labelledby="other-notes-heading"
                >
                  {pinnedNotes.length > 0 && (
                    <h2
                      id="other-notes-heading"
                      className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Others
                    </h2>
                  )}
                  {isGridView ? (
                    <div
                      className={
                        compactCols
                          ? 'grid grid-cols-1 xl:grid-cols-2 gap-3'
                          : 'grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 gap-3'
                      }
                    >
                      <AnimatePresence mode="popLayout">
                        {otherNotes.map((note, idx) => (
                          <NoteCard
                            key={note.id}
                            note={note}
                            index={idx}
                            variant="tonal-bento"
                            isSelected={selectedNoteId === note.id}
                            onSelect={setSelectedNoteId}
                            onTogglePin={handleTogglePin}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-[2px]">
                      <AnimatePresence mode="popLayout">
                        {otherNotes.map((note, idx) => (
                          <NoteCard
                            key={note.id}
                            note={note}
                            index={idx}
                            variant="list"
                            radiusClass={groupedRowRadius(idx, otherNotes.length)}
                            isSelected={selectedNoteId === note.id}
                            onSelect={setSelectedNoteId}
                            onTogglePin={handleTogglePin}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  )}
                </motion.section>
              )}
            </AnimatePresence>
          </LayoutGroup>
        )}
      </div>
    </div>
  );

  const mainScreenKey = isSettingsOpen
    ? 'settings'
    : isSplitView
      ? 'split'
      : selectedNote
        ? `editor-${selectedNote.id}`
        : 'feed';

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-[100dvh] w-full flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
        <div className="flex flex-1 min-h-0">
          {/* Desktop Collapsible Sidebar (md+) */}
          <div className="hidden md:block shrink-0">
            {renderSidebar('desktop')}
          </div>

          {/* Mobile Slide-Over Sidebar Drawer (<md) with swipe-to-close */}
          <AnimatePresence>
            {mobileNavOpen && (
              <div className="fixed inset-0 z-50 md:hidden">
                <motion.button
                  type="button"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={BACKDROP_TRANSITION}
                  aria-label="Close navigation"
                  onClick={() => setMobileNavOpen(false)}
                  className="absolute inset-0 bg-black/55 backdrop-blur-[1.5px] cursor-default"
                />
                <motion.div
                  initial={{ x: '-100%' }}
                  animate={{ x: 0 }}
                  exit={{
                    x: '-100%',
                    transition: { duration: 0.22, ease: M3_EMPHASIZED_ACCEL },
                  }}
                  transition={{ duration: 0.32, ease: M3_EMPHASIZED_DECEL }}
                  drag="x"
                  dragConstraints={{ left: -340, right: 0 }}
                  dragElastic={{ left: 0.1, right: 0.04 }}
                  onDragEnd={handleDrawerDragEnd}
                  className="absolute left-0 top-0 bottom-0"
                >
                  {renderSidebar('drawer')}
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Main Workspace Column */}
          <div className="relative flex flex-1 min-w-0 flex-col bg-light-surface dark:bg-dark-surface overflow-hidden">
            <ScallopedWatermark className="-top-8 -right-10 w-52 h-52 z-0" />

            {/* Mobile Search Header (hidden inside editor & settings, exact MailShell pattern) */}
            {!selectedNote && !isSettingsOpen && (
              <div
               
                className="relative z-10 flex md:hidden items-center gap-2 px-4 pt-3 pb-1.5 shrink-0"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCY}
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="Open sidebar"
                  className="scallop-btn relative inline-flex items-center justify-center w-10 h-10 shrink-0 text-light-on-surface dark:text-dark-on-surface cursor-pointer"
                >
                  <ScallopedBadge className="scallop-bg absolute inset-0 w-full h-full text-light-surface-container-high dark:text-dark-surface-container-high" />
                  <Menu className="relative z-10 w-5 h-5" strokeWidth={1.9} />
                </motion.button>

                <div className="flex-1 min-w-0 flex items-center gap-2.5 h-11 px-4 rounded-full bg-light-surface-container dark:bg-dark-surface-container focus-within:bg-light-surface-container-lowest dark:focus-within:bg-dark-surface-container-high focus-within:ring-2 focus-within:ring-light-primary dark:focus-within:ring-dark-primary focus-within:shadow-sm transition-all duration-200">
                  <Search
                    className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0"
                    strokeWidth={1.9}
                  />
                  <input
                    type="search"
                    aria-label="Search notes"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setSearchQuery('');
                    }}
                    placeholder="Search notes"
                    className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant"
                  />
                  <AnimatePresence>
                    {searchQuery && (
                      <motion.button
                        type="button"
                        initial={{ scale: 0.6, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.6, opacity: 0 }}
                        whileTap={{ scale: 0.84 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </motion.button>
                    )}
                  </AnimatePresence>
                </div>

                <AccountAvatarButton
                  account={account}
                  accountCount={accountCount}
                  syncState={syncState}
                  compact
                  onOpen={openAccountSheet}
                />
              </div>
            )}

            {/* Desktop Header Bar (hidden inside Settings) */}
            {!isSettingsOpen && (
              <div
                data-browser-chrome
                className="relative z-10 hidden md:flex items-center justify-between gap-3 px-6 pt-3 pb-2 shrink-0"
              >
                <div className="flex-1 min-w-0 max-w-xl flex items-center gap-2.5 h-11 px-4 rounded-full bg-light-surface-container dark:bg-dark-surface-container focus-within:bg-light-surface-container-lowest dark:focus-within:bg-dark-surface-container-high focus-within:ring-2 focus-within:ring-light-primary dark:focus-within:ring-dark-primary focus-within:shadow-sm transition-all duration-200">
                  <Search
                    className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0"
                    strokeWidth={1.9}
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    aria-label="Search notes"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setSearchQuery('');
                    }}
                    placeholder="Search notes"
                    className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant"
                  />
                  <AnimatePresence>
                    {searchQuery && (
                      <motion.button
                        type="button"
                        initial={{ scale: 0.6, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.6, opacity: 0 }}
                        whileTap={{ scale: 0.84 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </motion.button>
                    )}
                  </AnimatePresence>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.88 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => setIsGridView((v) => !v)}
                    aria-label={isGridView ? 'Switch to list view' : 'Switch to grid view'}
                    title={isGridView ? 'List view' : 'Grid view'}
                    className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={isGridView ? 'list' : 'grid'}
                        initial={{ scale: 0.6, rotate: -30, opacity: 0 }}
                        animate={{ scale: 1, rotate: 0, opacity: 1 }}
                        exit={{ scale: 0.6, rotate: 30, opacity: 0 }}
                        transition={{ duration: 0.16, ease: M3_EMPHASIZED }}
                        className="inline-flex"
                      >
                        {isGridView ? (
                          <List className="w-4 h-4" />
                        ) : (
                          <LayoutGrid className="w-4 h-4" />
                        )}
                      </motion.span>
                    </AnimatePresence>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.88 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => setIsSplitView((v) => !v)}
                    aria-label={isSplitView ? 'Close split view' : 'Open split view'}
                    title={isSplitView ? 'Single-pane view' : 'Split editor pane'}
                    className={`hidden lg:inline-flex items-center justify-center w-10 h-10 rounded-full transition-colors duration-200 cursor-pointer ${
                      isSplitView
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-white shadow-sm'
                        : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                    }`}
                  >
                    <Columns2 className="w-4 h-4" />
                  </motion.button>

                  <AccountAvatarButton
                    account={account}
                    accountCount={accountCount}
                    syncState={syncState}
                    compact
                    onOpen={openAccountSheet}
                  />
                </div>
              </div>
            )}

            {/* Main Content Area with Google M3 Shared-Axis / Container transitions */}
            <main className="relative z-10 flex flex-1 min-h-0 flex-col overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                {isSettingsOpen ? (
                  <motion.div
                    key={mainScreenKey}
                    initial={{ opacity: 0, y: 16, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.99, transition: { duration: 0.15 } }}
                    transition={SCREEN_TRANSITION}
                    className="flex h-full min-h-0 flex-1 flex-col overflow-hidden"
                  >
                    <SettingsView
                      onBack={() => setIsSettingsOpen(false)}
                      account={account}
                      accountCount={accountCount}
                      accountUrl={accountUrl}
                      syncState={syncState}
                      lastSyncedAt={lastSyncedAt}
                      syncError={syncError}
                      syncPrefs={syncPrefs}
                      quota={quota}
                      trashCount={counts.trash}
                      isDarkMode={isDarkMode}
                      isGridView={isGridView}
                      isSplitView={isSplitView}
                      onToggleTheme={() => setIsDarkMode((v) => !v)}
                      onToggleGridView={() => setIsGridView((v) => !v)}
                      onToggleSplitView={() => setIsSplitView((v) => !v)}
                      onSignIn={handleSignIn}
                      onSignOut={() =>
                        void (sessionInfo?.activeId
                          ? handleSignOutSlot(sessionInfo.activeId)
                          : handleSignOutAll())
                      }
                      onOpenAccountSheet={openAccountSheet}
                      onSyncNow={() => void handleSyncNow()}
                      onUpdateSyncPrefs={(patch) => void handleUpdateSyncPrefs(patch)}
                      onExportAllNotes={handleExportAllNotes}
                      onImportNotes={handleImportNotes}
                      onEmptyTrash={() => void handleEmptyTrash()}
                      onResetSampleNotes={handleResetSampleNotes}
                    />
                  </motion.div>
                ) : isSplitView ? (
                  <motion.div
                    key={mainScreenKey}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.14 } }}
                    transition={{ duration: 0.2, ease: M3_EMPHASIZED }}
                    className="flex h-full w-full min-h-0 flex-1 overflow-hidden"
                  >
                    <div
                      className={`h-full min-h-0 w-full lg:w-[42%] xl:w-[44%] flex flex-col overflow-hidden lg:border-r lg:border-light-outline-variant/50 lg:dark:border-dark-outline-variant/40 ${
                        selectedNote ? 'hidden lg:flex' : 'flex'
                      }`}
                    >
                      {notesFeed(true)}
                    </div>
                    <div
                      className={`h-full min-h-0 flex-1 flex-col overflow-hidden ${
                        selectedNote ? 'flex' : 'hidden lg:flex'
                      }`}
                    >
                      <AnimatePresence mode="wait" initial={false}>
                        {selectedNote ? (
                          <motion.div
                            key={selectedNote.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
                            transition={{ duration: 0.22, ease: M3_EMPHASIZED_DECEL }}
                            className="flex h-full min-h-0 flex-1 flex-col overflow-hidden"
                          >
                            <NoteEditor
                              note={selectedNote}
                              showBackButton
                              onBack={() => setSelectedNoteId(null)}
                              onUpdateNote={handleUpdateNote}
                              onDeleteNote={handleDeleteNote}
                              onRestoreNote={handleRestoreNote}
                              onDuplicateNote={handleDuplicateNote}
                              onOpenVoiceModal={() => setIsVoiceModalOpen(true)}
                              onShowToast={showToast}
                            />
                          </motion.div>
                        ) : (
                          <motion.div
                            key="split-placeholder"
                            initial={{ opacity: 0, scale: 0.96 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, transition: { duration: 0.12 } }}
                            transition={SCREEN_TRANSITION}
                            className="flex h-full select-none flex-col items-center justify-center gap-2 p-6 text-center text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          >
                            <span className="relative w-12 h-12 flex items-center justify-center mb-1">
                              <ScallopedBadge className="absolute inset-0 w-full h-full text-card-purple" />
                              <StickyNote className="relative z-10 w-5 h-5 text-on-card-purple" />
                            </span>
                            <p className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                              Select a note to edit
                            </p>
                            <p className="text-xs">Or press N to start a new one.</p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                ) : selectedNote ? (
                  <motion.div
                    key={mainScreenKey}
                    initial={{ opacity: 0, scale: 0.965, y: 14 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{
                      opacity: 0,
                      scale: 0.975,
                      y: 8,
                      transition: { duration: 0.15, ease: M3_EMPHASIZED_ACCEL },
                    }}
                    transition={SCREEN_TRANSITION}
                    className="flex h-full min-h-0 flex-1 flex-col overflow-hidden"
                  >
                    <NoteEditor
                      note={selectedNote}
                      showBackButton
                      onBack={() => setSelectedNoteId(null)}
                      onUpdateNote={handleUpdateNote}
                      onDeleteNote={handleDeleteNote}
                      onRestoreNote={handleRestoreNote}
                      onDuplicateNote={handleDuplicateNote}
                      onOpenVoiceModal={() => setIsVoiceModalOpen(true)}
                      onShowToast={showToast}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key={mainScreenKey}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.13 } }}
                    transition={SCREEN_TRANSITION}
                    className="flex h-full min-h-0 flex-1 flex-col overflow-hidden"
                  >
                    {notesFeed(false)}
                  </motion.div>
                )}
              </AnimatePresence>
            </main>

            {/* Mobile Floating New Note Pill FAB (Google M3 Expressive spring entrance) */}
            <AnimatePresence>
              {!selectedNote && !isSettingsOpen && activeFilter !== 'Trash' && (
                <motion.div
                  key="mobile-fab"
                  initial={{ opacity: 0, scale: 0.78, y: 24 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.8, y: 18, transition: { duration: 0.15 } }}
                  transition={SPRING_BOUNCY}
                  className="md:hidden fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 z-20"
                >
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.04 }}
                    whileTap={{ scale: 0.91 }}
                    transition={SPRING_BOUNCY}
                    onPointerDown={spawnRipple}
                    onClick={handleCreateNote}
                    className="group m3-ripple inline-flex items-center gap-2 px-5 py-3.5 rounded-full bg-card-mint text-on-card-mint font-semibold shadow-lg hover:shadow-xl transition-shadow cursor-pointer"
                  >
                    <Plus
                      className="relative z-10 w-4 h-4 transition-transform duration-300 group-hover:rotate-90"
                      strokeWidth={2.4}
                    />
                    <span className="relative z-10 text-[14px]">New note</span>
                  </motion.button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Offline Banner */}
        <AnimatePresence>
          {isOffline && (
            <motion.div
              key="offline-banner"
              initial={{ opacity: 0, y: -24, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.94, transition: { duration: 0.16 } }}
              transition={SPRING_SNAPPY}
              role="status"
              className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm px-4 py-2 rounded-full bg-card-peach text-on-card-peach text-xs font-semibold shadow-lg flex items-center justify-center gap-2 text-center"
            >
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Offline - notes saved locally</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Shared Bansify Account Sheet (identical to Bansify Mail) */}
        <AccountSheet
          isOpen={accountSheetOpen}
          anchorEl={accountAnchor}
          account={account}
          sessionInfo={sessionInfo}
          theme={theme}
          onClose={() => setAccountSheetOpen(false)}
          onSignIn={handleSignIn}
          onSwitchAccount={handleSwitchAccount}
          onSignOutSlot={handleSignOutSlot}
          onSignOutAll={handleSignOutAll}
          onToggleTheme={() => setIsDarkMode((v) => !v)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onError={showToast}
        />

        {/* Voice Note Modal */}
        <VoiceRecorderModal
          isOpen={isVoiceModalOpen}
          onClose={() => setIsVoiceModalOpen(false)}
          onSaveVoiceMemo={handleSaveVoiceMemo}
        />

        {/* Animated Google-style Snackbar Toast */}
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              key={toastMessage}
              initial={{ opacity: 0, y: 24, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.94, transition: { duration: 0.16 } }}
              transition={SPRING_SNAPPY}
              role="status"
              className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface text-xs font-semibold shadow-xl flex items-center gap-2 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-card-mint dark:text-emerald-600 shrink-0" />
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
