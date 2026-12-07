/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { NoteCard } from './components/NoteCard';
import { NoteEditor } from './components/NoteEditor';
import { ScallopedBadge } from './components/ScallopedBadge';
import { VoiceRecorderModal } from './components/VoiceRecorderModal';
import {
  CATEGORY_DEFAULT_COLOR,
  CATEGORY_ICONS,
  INITIAL_NOTES,
  Note,
  NoteCategory,
  isUnmodifiedSeedNote,
} from './types';
import type { SyncState } from './components/AccountModal';
import {
  AccountUser,
  completeSignIn,
  fetchUserInfo,
  getAccessToken,
  hasStoredSession,
  signOut as signOutOfAccount,
  startSignIn,
} from './services/oauth';
import {
  NotesApiError,
  emptyTrash as emptyTrashRemote,
  getSessionMeta,
  getSettings,
  updateSettings as updateSettingsRemote,
  type NotesSettings,
  type SessionInfo,
} from './services/notesApi';
import { requestIdentity } from './services/sessionClient';
import { applyPlan, queuePending, syncNow, type SyncSummary } from './services/sync';
import { loadAccountWidget } from './services/accountWidget';

type FilterTab =
  | 'All'
  | 'Pinned'
  | 'Product'
  | 'Design'
  | 'Personal'
  | 'Dev'
  | 'Reading'
  | 'Travel'
  | 'Archived'
  | 'Trash';

const STORAGE_KEY = 'bansify_notes_vault_v1';

/**
 * Client-side id minting.
 *
 * `note-${Date.now()}` collided whenever two notes were created in the same
 * millisecond (double-click, bulk import, two tabs) and, because ids are
 * client-supplied, across accounts too. The server now keys notes by
 * (username, id) so a collision can no longer leak between accounts, but a
 * unique id is still what keeps two of *your own* notes distinct.
 */
function newNoteId(prefix = 'note'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
const THEME_STORAGE_KEY = 'bansify_notes_theme_v1';
const PUSH_DEBOUNCE_MS = 1200;

/** Desktop app rail (xl+), same idea as the Bansify Browser / Mail app dock. */
const BANSIFY_APPS = [
  { id: 'browser', label: 'Bansify Browser', href: 'https://browser.bansify.com', icon: 'language' },
  { id: 'mail', label: 'Bansify Mail', href: 'https://mail.bansify.com', icon: 'mail' },
  { id: 'drive', label: 'Bansify Drive', href: 'https://drive.bansify.com', icon: 'hard_drive_2' },
  { id: 'notes', label: 'Bansify Notes', href: '/', icon: 'edit_note' },
  { id: 'store', label: 'Bansify Store', href: 'https://store.bansify.com', icon: 'storefront' },
  { id: 'accounts', label: 'Bansify Account', href: 'https://accounts.bansify.com', icon: 'account_circle' },
];

/** Maps the Worker's session identity onto the avatar/account shape. */
function toAccountUser(session: SessionInfo): AccountUser {
  return {
    sub: session.user.username,
    username: session.user.username,
    name: session.user.name || undefined,
    email: session.user.email,
    picture: session.user.avatarUrl,
  };
}

function accountInitials(name: string | undefined): string {
  if (!name) return 'B';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'B';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

export default function App() {
  const [notes, setNotes] = useState<Note[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // fallback to INITIAL_NOTES
    }
    return INITIAL_NOTES;
  });

  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const [selectedNoteId, setSelectedNoteId] = useState<string>(
    INITIAL_NOTES[0].id
  );
  const [isMobileEditorOpen, setIsMobileEditorOpen] = useState<boolean>(false);
  const [activeFilter, setActiveFilter] = useState<FilterTab>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const [isGridView, setIsGridView] = useState<boolean>(true);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState<boolean>(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [account, setAccount] = useState<AccountUser | null>(null);
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('signed-out');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [syncPrefs, setSyncPrefs] = useState<NotesSettings | null>(null);
  const [quota, setQuota] = useState<{ usedBytes: number; quotaBytes: number; remainingBytes: number } | null>(null);
  const hydratedRef = useRef(false);
  const notesRef = useRef<Note[]>(notes);
  notesRef.current = notes;
  const syncPrefsRef = useRef<NotesSettings | null>(null);
  syncPrefsRef.current = syncPrefs;

  // Persisting the vault is the one write the product cannot lose. It used to
  // swallow every error, including QuotaExceededError: the save silently
  // stopped, the UI kept working, and everything since the last successful
  // write disappeared on reload. Now a failure is surfaced and the previous
  // good copy is preserved instead of being overwritten with a partial one.
  const [storageError, setStorageError] = useState<string | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
      setStorageError((prev) => (prev ? null : prev));
    } catch (err) {
      const quota = err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22);
      setStorageError(
        quota
          ? 'Device storage is full — remove an image attachment or export a backup. New changes are not being saved on this device.'
          : 'Changes could not be saved on this device (storage is blocked). Export a backup to keep them.',
      );
    }
  }, [notes]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDarkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDarkMode]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // ---------------------------------------------------------------------------
  // Bansify Account session + two-way sync (Mail identity-first, Browser sync)
  // ---------------------------------------------------------------------------
  const syncErrorState = (err: unknown): SyncState => {
    if (!navigator.onLine) return 'offline';
    return err instanceof NotesApiError && err.status === 401 ? 'signed-out' : 'error';
  };

  const runSync = useCallback(async (snapshot: Note[]): Promise<SyncSummary | void> => {
    const prefs = syncPrefsRef.current;
    if (prefs && prefs.syncEnabled === false) return;
    setSyncState('syncing');
    try {
      const { summary, plan } = await syncNow(snapshot);
      setNotes((prev) => {
        const merged = applyPlan(prev, plan);
        // Once anything has actually moved between this device and the
        // account, the demo seeds are no longer needed: the account is the
        // source of truth now. Seeds never uploaded (see sync.ts), so this
        // only touches local rows.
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
      // Deliberately NOT queueing the snapshot: sync pushes full state, so
      // failed syncs lose nothing. Only permanent deletes belong in the
      // tombstone queue (see handleDeleteNote).
      throw err;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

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
        // Token exchange is cross-origin and best-effort; if it fails (e.g.
        // CORS on the accounts token endpoint) the cookie session below is
        // authoritative, so a failure here must not block sign-in.
        let fromCallback: AccountUser | null = null;
        try {
          fromCallback = await completeSignIn();
          if (fromCallback) {
            // Drop ?code&state so a reload cannot replay a spent code.
            window.history.replaceState({}, '', window.location.pathname);
          }
        } catch (callbackErr) {
          console.warn(
            'signin_callback_failed',
            callbackErr instanceof Error ? callbackErr.message : callbackErr,
          );
        }

        // Identity-first (Mail rule): one Worker session call, no DB work.
        // Works for both the cookie session and the OAuth bearer token.
        let session: SessionInfo | null = null;
        try {
          const shared = requestIdentity();
          session = await shared.promise;
          shared.release();
        } catch {
          session = null;
        }
        // Defensive: never trust an unexpected payload shape.
        if (session && (!session.user || typeof session.user.username !== 'string')) {
          session = null;
        }
        if (cancelled) return;

        let user: AccountUser | null = null;
        if (session) {
          user = toAccountUser(session);
        } else if (fromCallback) {
          user = fromCallback;
        } else if (hasStoredSession()) {
          user = await restoreViaUserinfo();
        }
        if (cancelled) return;

        if (!user) {
          hydratedRef.current = true;
          setSyncState('signed-out');
          return;
        }

        setAccount(user);
        setSessionInfo(session);
        if (fromCallback) {
          showToast(`Signed in as ${user.name || user.username || 'Bansify Account'}`);
        }

        // Deferred half: counts, quota and sync prefs (non-blocking, like Mail).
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
            // Settings stay local defaults until the Worker answers.
          }
        }

        setSyncState('syncing');
        try {
          await runSync(notesRef.current);
        } catch {
          // runSync already recorded the error state.
        } finally {
          hydratedRef.current = true;
        }
      } catch (err) {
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
  }, [runSync]);

  // Debounced auto-sync: local edits land in D1 a moment after typing stops.
  // Respects the Browser-style prefs (sync on/off, auto-sync on/off).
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
        if (cancelled) return;
      } catch {
        if (cancelled) return;
      }
    }, PUSH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [notes, account, runSync]);

  // Offline/online: show the offline state, flush the queue when back.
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

  const handleSignIn = useCallback(() => {
    void startSignIn(window.location.pathname + window.location.hash);
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutOfAccount();
    setAccount(null);
    setSessionInfo(null);
    setSyncPrefs(null);
    setQuota(null);
    setSyncState('signed-out');
    setLastSyncedAt(null);
    setSyncError(null);
    showToast('Signed out of Bansify');
  }, []);

  const handleSyncNow = useCallback(async () => {
    if (!account) return;
    try {
      await runSync(notesRef.current);
      showToast('Vault synced to your Bansify Account');
    } catch {
      showToast('Sync failed — will retry when online');
    }
  }, [account, runSync]);

  const handleUpdateSyncPrefs = useCallback(
    async (patch: Partial<NotesSettings>) => {
      setSyncPrefs((prev) => (prev ? { ...prev, ...patch } : prev));
      try {
        const updated = await updateSettingsRemote(patch);
        setSyncPrefs(updated);
        showToast('Sync preferences saved');
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Could not save preferences');
      }
    },
    []
  );

  const handleImportNotes = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '[]'));
          const incoming: Note[] = Array.isArray(parsed) ? parsed : parsed.notes;
          if (!Array.isArray(incoming) || incoming.length === 0) {
            showToast('No notes found in that file');
            return;
          }
          setNotes((prev) => {
            const byId = new Map(prev.map((n) => [n.id, n]));
            let added = 0;
            for (const note of incoming) {
              if (!note || typeof note.id !== 'string') continue;
              const existing = byId.get(note.id);
              if (!existing || (note.updatedTimestamp || 0) > (existing.updatedTimestamp || 0)) {
                byId.set(note.id, note);
                added += 1;
              }
            }
            showToast(`Imported ${added} note${added === 1 ? '' : 's'}`);
            return [...byId.values()].sort((a, b) => (b.updatedTimestamp || 0) - (a.updatedTimestamp || 0));
          });
        } catch {
          showToast('Import failed — not a valid Notes backup');
        }
      };
      reader.readAsText(file);
    },
    []
  );

  const handleEmptyTrash = useCallback(async () => {
    try {
      const deleted = await emptyTrashRemote();
      setNotes((prev) => prev.filter((n) => !n.trashed));
      showToast(deleted > 0 ? `Emptied Trash (${deleted} deleted)` : 'Trash is already empty');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Could not empty Trash');
    }
  }, []);

  const handleOpenAccount = useCallback(async () => {
    // Prefer the shared Accounts-hosted menu (like Mail); fall back to the
    // local sheet when the widget cannot load.
    if (sessionInfo?.accountsWebOrigin) {
      const widget = await loadAccountWidget(sessionInfo.accountsWebOrigin);
      if (widget) {
        widget.open({
          user: {
            username: sessionInfo.user.username,
            email: sessionInfo.user.email,
            name: sessionInfo.user.name,
            avatarUrl: sessionInfo.user.avatarUrl,
          },
          accounts: sessionInfo.accounts,
          authuser: sessionInfo.authuser,
          accountUrl: sessionInfo.accountUrl,
        });
        return;
      }
    }
    setIsAccountModalOpen(true);
  }, [sessionInfo]);

  const activeNotes = useMemo(
    () => notes.filter((n) => !n.trashed && !n.archived),
    [notes]
  );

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
        const inTitle = note.title.toLowerCase().includes(q);
        const inBody = note.body.toLowerCase().includes(q);
        const inCategory = note.category.toLowerCase().includes(q);
        const inTags = note.tags.some((t) => t.toLowerCase().includes(q));
        const inChecklist = note.checklist.some((c) =>
          c.text.toLowerCase().includes(q)
        );
        const inCallouts = note.callouts.some(
          (c) =>
            c.label.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q)
        );
        return (
          inTitle ||
          inBody ||
          inCategory ||
          inTags ||
          inChecklist ||
          inCallouts
        );
      })
      .sort((a, b) => b.updatedTimestamp - a.updatedTimestamp);
  }, [notes, activeFilter, searchQuery]);

  const pinnedNotes = useMemo(
    () => filteredNotes.filter((n) => n.pinned),
    [filteredNotes]
  );

  const recentNotes = useMemo(
    () =>
      activeFilter === 'Pinned'
        ? []
        : filteredNotes.filter((n) => !n.pinned),
    [filteredNotes, activeFilter]
  );

  const selectedNote = useMemo(
    () =>
      notes.find((n) => n.id === selectedNoteId) ||
      filteredNotes[0] ||
      notes[0],
    [notes, selectedNoteId, filteredNotes]
  );

  const handleSelectNote = (noteId: string) => {
    setSelectedNoteId(noteId);
    setIsMobileEditorOpen(true);
  };

  const handleUpdateNote = (updatedNote: Note) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === updatedNote.id ? updatedNote : n))
    );
  };

  const handleTogglePin = (e: React.MouseEvent, noteId: string) => {
    e.stopPropagation();
    setNotes((prev) =>
      prev.map((n) =>
        n.id === noteId
          ? {
              ...n,
              pinned: !n.pinned,
              updatedAt: 'Just now',
              updatedTimestamp: Date.now(),
            }
          : n
      )
    );
  };

  const handleToggleCheckItemOnCard = (
    e: React.MouseEvent,
    noteId: string,
    itemId: string
  ) => {
    e.stopPropagation();
    setNotes((prev) =>
      prev.map((n) => {
        if (n.id !== noteId) return n;
        return {
          ...n,
          checklist: n.checklist.map((item) =>
            item.id === itemId ? { ...item, checked: !item.checked } : item
          ),
          updatedAt: 'Just now',
          updatedTimestamp: Date.now(),
        };
      })
    );
  };

  const handleCreateNote = (withChecklist = false) => {
    const defaultCat: NoteCategory =
      activeFilter !== 'All' &&
      activeFilter !== 'Pinned' &&
      activeFilter !== 'Archived' &&
      activeFilter !== 'Trash'
        ? (activeFilter as NoteCategory)
        : 'Product';

    const newNote: Note = {
      id: newNoteId('note'),
      title: withChecklist ? 'New Launch Checklist' : 'Untitled Note',
      category: defaultCat,
      color: CATEGORY_DEFAULT_COLOR[defaultCat] || 'mint',
      icon: withChecklist ? 'checklist' : CATEGORY_ICONS[defaultCat],
      pinned: activeFilter === 'Pinned',
      archived: false,
      trashed: false,
      locked: false,
      checklistTitle: 'Action milestones',
      checklist: withChecklist
        ? [
            { id: `chk-${Date.now()}-1`, text: 'Draft initial specification', checked: false },
            { id: `chk-${Date.now()}-2`, text: 'Review design tokens', checked: false },
          ]
        : [],
      body: '',
      callouts: [],
      tags: [defaultCat.toLowerCase()],
      attachments: [],
      voiceMemos: [],
      updatedAt: 'Just now',
      updatedTimestamp: Date.now(),
    };

    setNotes((prev) => [newNote, ...prev]);
    setSelectedNoteId(newNote.id);
    setIsMobileEditorOpen(true);
    showToast(withChecklist ? 'Created new checklist' : 'Created new note');
  };

  const handleDeleteNote = (noteId: string) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;

    if (target.trashed) {
      const remaining = notes.filter((n) => n.id !== noteId);
      setNotes(remaining);
      // The local row is gone for good — queue the tombstone so the server
      // (and every other device) removes it on the next successful sync.
      queuePending([noteId]);
      if (remaining.length > 0) {
        setSelectedNoteId(remaining[0].id);
      }
      showToast('Permanently deleted note');
    } else {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === noteId ? { ...n, trashed: true, pinned: false } : n
        )
      );
      const nextNote = notes.find((n) => n.id !== noteId && !n.trashed);
      if (nextNote) setSelectedNoteId(nextNote.id);
      setIsMobileEditorOpen(false);
      showToast('Moved note to Trash');
    }
  };

  const handleDuplicateNote = (note: Note) => {
    const copy: Note = {
      ...note,
      id: newNoteId('note'),
      title: `${note.title} (Copy)`,
      updatedAt: 'Just now',
      updatedTimestamp: Date.now(),
    };
    setNotes((prev) => [copy, ...prev]);
    setSelectedNoteId(copy.id);
    showToast('Duplicated note');
  };

  const handleSaveVoiceMemo = (transcript: string, durationSec: number) => {
    if (!selectedNote) return;
    const newMemo = {
      id: newNoteId('vm'),
      durationSec,
      transcript,
      timestamp: 'Just now',
    };
    const updated: Note = {
      ...selectedNote,
      voiceMemos: [...selectedNote.voiceMemos, newMemo],
      body: selectedNote.body
        ? `${selectedNote.body}\n\n${transcript}`
        : transcript,
      updatedAt: 'Just now',
      updatedTimestamp: Date.now(),
    };
    handleUpdateNote(updated);
    showToast('Voice note transcribed & attached');
  };

  const handleExportAllNotes = () => {
    const blob = new Blob([JSON.stringify(notes, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bansify-notes-vault-backup.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported Bansify Vault backup');
  };

  const handleResetSampleNotes = () => {
    setNotes(INITIAL_NOTES);
    setSelectedNoteId(INITIAL_NOTES[0].id);
    setActiveFilter('All');
    setSearchQuery('');
    showToast('Restored default Bansify Notes');
  };

  const completedTasksCount = useMemo(
    () =>
      activeNotes.reduce(
        (acc, n) => acc + n.checklist.filter((c) => c.checked).length,
        0
      ),
    [activeNotes]
  );

  const filterChips: { id: FilterTab; label: string; count?: number }[] = [
    { id: 'All', label: 'All', count: activeNotes.length },
    {
      id: 'Pinned',
      label: 'Pinned',
      count: activeNotes.filter((n) => n.pinned).length,
    },
    { id: 'Product', label: 'Product' },
    { id: 'Design', label: 'Design' },
    { id: 'Personal', label: 'Personal' },
    { id: 'Dev', label: 'Dev' },
    { id: 'Reading', label: 'Reading' },
    { id: 'Travel', label: 'Travel' },
    {
      id: 'Archived',
      label: 'Archive',
      count: notes.filter((n) => n.archived && !n.trashed).length,
    },
    {
      id: 'Trash',
      label: 'Trash',
      count: notes.filter((n) => n.trashed).length,
    },
  ];

  return (
    <div className="h-[100dvh] w-full bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased selection:bg-dark-primary selection:text-dark-on-primary transition-colors duration-200 overflow-hidden flex flex-col">
      {/* Full-viewport app shell (Bansify Browser style): feed + editor + Bansify apps dock */}
      <div className="mx-auto w-full max-w-[1760px] h-full flex items-stretch relative">
        <div className="flex-1 min-w-0 h-full flex flex-col lg:grid lg:grid-cols-12 lg:gap-4 xl:gap-6 lg:p-4 lg:px-5 xl:px-6">
        {/* LEFT COLUMN: All Notes Bento Feed (Full width on mobile when editor closed, 5 cols on desktop) */}
        <div
          className={`lg:col-span-5 xl:col-span-4 2xl:col-span-4 flex flex-col bg-light-surface dark:bg-dark-surface relative overflow-hidden h-full min-h-0 lg:rounded-[28px] lg:border lg:border-light-outline-variant/40 lg:dark:border-dark-outline-variant/40 ${
            isMobileEditorOpen ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Top-Right Subtle Scalloped Watermark */}
          <ScallopedBadge
            variant="watermark"
            className="absolute -top-8 -right-10 w-56 h-56 text-light-on-surface dark:text-dark-on-surface opacity-5"
          />

          {/* Expressive Brand Header & Search */}
          <header className="relative z-10 px-4 sm:px-5 pt-4 pb-2 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
                  <ScallopedBadge className="absolute inset-0 w-full h-full text-card-purple" />
                  <span
                    className="material-symbols-outlined icon-md text-on-card-purple relative z-10"
                    aria-hidden="true"
                  >
                    edit_note
                  </span>
                </div>
                <div className="flex flex-col">
                  <h1 className="font-headline text-[22px] leading-[28px] tracking-[-0.15px] font-medium text-light-on-surface dark:text-dark-on-surface">
                    Bansify <span className="text-on-card-purple dark:text-card-purple">Notes</span>
                  </h1>
                  <span className="font-body text-[13px] leading-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Capture thoughts, checklists &amp; specs
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {/* Theme Toggle */}
                <button
                  type="button"
                  onClick={() => setIsDarkMode(!isDarkMode)}
                  aria-label="Toggle dark or light surface"
                  title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    {isDarkMode ? 'light_mode' : 'dark_mode'}
                  </span>
                </button>

                {/* Grid / List View Toggle */}
                <button
                  type="button"
                  onClick={() => setIsGridView(!isGridView)}
                  aria-label="Toggle grid view"
                  title={isGridView ? 'Switch to List View' : 'Switch to Bento Grid View'}
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    {isGridView ? 'grid_view' : 'view_agenda'}
                  </span>
                </button>

                {/* Bansify Account scalloped avatar */}
                <button
                  type="button"
                  onClick={() => void handleOpenAccount()}
                  aria-label={account ? `${account.name || account.username} account` : 'Bansify Account'}
                  title={
                    account
                      ? `${account.name || account.username} · ${syncState === 'synced' ? 'synced' : syncState}`
                      : 'Sign in to sync your vault'
                  }
                  className="relative inline-flex items-center justify-center w-10 h-10 hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <ScallopedBadge className="absolute inset-0 w-full h-full text-light-surface-container dark:text-dark-surface-container" />
                  {account?.picture ? (
                    <img
                      src={account.picture}
                      alt=""
                      className="relative z-10 w-7 h-7 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="relative z-10 w-7 h-7 rounded-full bg-dark-primary-container text-dark-on-primary-container flex items-center justify-center">
                      <span className="font-label text-xs font-semibold">
                        {accountInitials(account?.name || account?.username)}
                      </span>
                    </span>
                  )}
                  <span
                    aria-hidden="true"
                    className={`absolute z-20 -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-light-surface dark:border-dark-surface ${
                      syncState === 'synced'
                        ? 'bg-card-mint'
                        : syncState === 'syncing'
                          ? 'bg-card-blue'
                          : syncState === 'error'
                            ? 'bg-card-rose'
                            : 'bg-light-outline-variant dark:bg-dark-outline-variant'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Search Pill */}
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className="w-full flex items-center gap-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container px-2 py-1 focus-within:ring-2 focus-within:ring-light-primary dark:focus-within:ring-dark-primary transition-all"
            >
              <span className="w-9 h-9 rounded-full bg-card-purple text-on-card-purple flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined icon-md" aria-hidden="true">
                  search
                </span>
              </span>
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search notes, tags and checklists"
                placeholder="Search notes, tags & checklists"
                className="w-full bg-transparent border-0 p-0 font-body text-[14px] leading-[20px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:outline-none focus:ring-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                >
                  <span className="material-symbols-outlined icon-sm">close</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsVoiceModalOpen(true)}
                aria-label="Voice note"
                title="Dictate voice note"
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface shrink-0 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined icon-md" aria-hidden="true">
                  mic
                </span>
              </button>
            </form>

            {/* Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {filterChips.map((chip) => {
                if (
                  (chip.id === 'Archived' || chip.id === 'Trash') &&
                  chip.count === 0 &&
                  activeFilter !== chip.id
                ) {
                  return null;
                }
                const isActive = activeFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setActiveFilter(chip.id)}
                    className={`px-3 py-1 rounded-full shrink-0 transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-card-mint text-on-card-mint'
                        : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                    }`}
                  >
                    <span className="font-label text-[12px] leading-[16px] font-semibold tabular-nums">
                      {chip.label}
                      {typeof chip.count === 'number' ? ` ${chip.count}` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </header>

          {/* Main Notes Feed Content */}
          <main className="relative z-10 flex-1 px-4 sm:px-5 pt-1 pb-24 flex flex-col gap-6 overflow-y-auto">
            {filteredNotes.length === 0 ? (
              <div className="my-auto py-12 px-4 rounded-[24px] bg-light-surface-container dark:bg-dark-surface-container flex flex-col items-center justify-center text-center gap-3">
                <div className="relative w-12 h-12 flex items-center justify-center">
                  <ScallopedBadge className="absolute inset-0 w-full h-full text-card-purple" />
                  <span className="material-symbols-outlined icon-md text-on-card-purple relative z-10">
                    note_stack
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <h2 className="font-headline text-base font-medium">
                    No notes match this view
                  </h2>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xs">
                    {searchQuery
                      ? `Nothing found for "${searchQuery}". Try another keyword or create a fresh note.`
                      : 'Capture a new thought, checklist, or technical specification.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    handleCreateNote(false);
                  }}
                  className="mt-1 px-4 py-2 rounded-full bg-card-mint text-on-card-mint font-label text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined icon-sm">add</span>
                  <span>Create note</span>
                </button>
              </div>
            ) : (
              <>
                {/* Pinned Expressive Pastel Cards */}
                {pinnedNotes.length > 0 && (
                  <section
                    className="flex flex-col gap-2"
                    aria-labelledby="pinned-heading"
                  >
                    <div className="flex items-center justify-between px-1">
                      <h2
                        id="pinned-heading"
                        className="font-headline text-[14px] leading-[20px] font-semibold text-on-card-peach dark:text-card-peach"
                      >
                        Pinned
                      </h2>
                      <span className="font-mono text-[12px] leading-[16px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        {pinnedNotes.length}{' '}
                        {pinnedNotes.length === 1 ? 'note' : 'notes'}
                      </span>
                    </div>

                    <div
                      className={
                        isGridView
                          ? 'grid grid-cols-1 min-[420px]:grid-cols-2 items-stretch gap-2.5'
                          : 'flex flex-col gap-2.5'
                      }
                    >
                      {pinnedNotes.map((note) => (
                        <NoteCard
                          key={note.id}
                          note={note}
                          variant="pastel-pinned"
                          isSelected={selectedNote?.id === note.id}
                          onSelect={handleSelectNote}
                          onTogglePin={handleTogglePin}
                          onToggleCheckItem={handleToggleCheckItemOnCard}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* All Notes Tonal Bento Grid */}
                {recentNotes.length > 0 && (
                  <section
                    className="flex flex-col gap-2"
                    aria-labelledby="all-notes-heading"
                  >
                    <div className="flex items-center justify-between px-1">
                      <h2
                        id="all-notes-heading"
                        className="font-headline text-[14px] leading-[20px] font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        {activeFilter === 'Trash'
                          ? 'Trashed notes'
                          : activeFilter === 'Archived'
                          ? 'Archived notes'
                          : 'Recent notes'}
                      </h2>
                      <span className="font-mono text-[12px] leading-[16px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        {recentNotes.length} more
                      </span>
                    </div>

                    <div
                      className={
                        isGridView
                          ? 'grid grid-cols-1 min-[420px]:grid-cols-2 items-stretch gap-2.5'
                          : 'flex flex-col gap-2.5'
                      }
                    >
                      {recentNotes.map((note) => (
                        <NoteCard
                          key={note.id}
                          note={note}
                          variant="tonal-bento"
                          isSelected={selectedNote?.id === note.id}
                          onSelect={handleSelectNote}
                          onTogglePin={handleTogglePin}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </main>

          {/* Floating Quick Create Dock */}
          <div className="hidden lg:flex absolute bottom-4 right-4 z-20 items-center gap-2">
            <button
              type="button"
              onClick={() => handleCreateNote(true)}
              aria-label="New checklist"
              title="New checklist note"
              className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest shadow-lg transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                check_box
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleCreateNote(false)}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-full bg-card-mint text-on-card-mint hover:opacity-95 shadow-lg transition-opacity cursor-pointer"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                add
              </span>
              <span className="font-label text-[14px] leading-[20px] font-semibold">
                New note
              </span>
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: Contextual Note Editor Canvas (Full screen on mobile when open, 7 cols on desktop) */}
        <div
          className={`lg:col-span-7 xl:col-span-8 flex-col h-full min-h-0 ${
            isMobileEditorOpen ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {selectedNote ? (
            <NoteEditor
              note={selectedNote}
              onBack={() => setIsMobileEditorOpen(false)}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
              onDuplicateNote={handleDuplicateNote}
              onOpenVoiceModal={() => setIsVoiceModalOpen(true)}
              onShowToast={showToast}
            />
          ) : (
            <div className="h-full min-h-0 rounded-[28px] bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40 flex flex-col items-center justify-center p-8 text-center gap-3">
              <div className="relative w-14 h-14 flex items-center justify-center">
                <ScallopedBadge className="absolute inset-0 w-full h-full text-card-peach" />
                <span className="material-symbols-outlined icon-lg text-on-card-peach relative z-10">
                  edit_note
                </span>
              </div>
              <h2 className="font-headline text-xl font-medium">
                Select or create a Bansify Note
              </h2>
              <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-sm">
                Choose any pastel pinned card or tonal Bento note on the left, or start a fresh checklist.
              </p>
            </div>
          )}
        </div>
        </div>

        {/* Bansify apps dock — desktop rail, same idea as Bansify Browser / Mail */}
        <aside
          className="hidden xl:flex w-16 shrink-0 flex-col items-center border-l border-light-outline-variant/40 dark:border-dark-outline-variant/40 bg-light-surface-container-low dark:bg-dark-surface-container-low"
          aria-label="Bansify apps"
        >
          <div className="h-14 w-full shrink-0 flex items-center justify-center border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <button
              type="button"
              onClick={() => void handleOpenAccount()}
              aria-label="Bansify Account"
              title="Bansify Account"
              className="relative inline-flex items-center justify-center w-10 h-10 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <ScallopedBadge className="absolute inset-0 w-full h-full text-light-surface-container dark:text-dark-surface-container" />
              {account?.picture ? (
                <img src={account.picture} alt="" className="relative z-10 w-7 h-7 rounded-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span className="relative z-10 w-7 h-7 rounded-full bg-dark-primary-container text-dark-on-primary-container flex items-center justify-center">
                  <span className="font-label text-[10px] font-semibold">{accountInitials(account?.name || account?.username)}</span>
                </span>
              )}
            </button>
          </div>
          <nav className="flex flex-1 flex-col items-center gap-1.5 py-3" aria-label="Bansify apps">
            {BANSIFY_APPS.map((app) => (
              <React.Fragment key={app.id}>
                <a
                  href={app.href}
                  target={app.id === 'notes' ? undefined : '_blank'}
                  rel={app.id === 'notes' ? undefined : 'noopener noreferrer'}
                  aria-label={app.label}
                  title={app.label}
                  aria-current={app.id === 'notes' ? 'page' : undefined}
                  className={`relative flex items-center justify-center w-11 h-11 rounded-2xl transition-colors cursor-pointer ${
                    app.id === 'notes'
                      ? 'bg-[#4B46C8] text-white shadow-lg'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                  }`}
                >
                  <span
                    className="material-symbols-outlined text-[22px]"
                    style={app.id === 'notes' ? { fontVariationSettings: '"FILL" 1, "wght" 500, "GRAD" 0, "opsz" 24' } : undefined}
                    aria-hidden="true"
                  >
                    {app.icon}
                  </span>
                </a>
                <div className="w-5 h-px bg-light-outline-variant/50 dark:bg-dark-outline-variant/50" aria-hidden="true" />
              </React.Fragment>
            ))}
          </nav>
        </aside>
      </div>

      {/* Mobile quick dock (<lg) — Bansify Browser style bottom bar */}
      {!isMobileEditorOpen && (
        <nav
          aria-label="Quick actions"
          className="lg:hidden fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex justify-center px-4 pointer-events-none"
        >
          <div className="pointer-events-auto flex items-center justify-between gap-1 w-full max-w-md h-16 px-2 rounded-[28px] border border-light-outline-variant/50 dark:border-dark-outline-variant/60 bg-light-surface-container dark:bg-dark-surface-container shadow-2xl">
            <button
              type="button"
              onClick={() => {
                setActiveFilter('All');
                setSearchQuery('');
                setIsMobileEditorOpen(false);
              }}
              aria-label="All notes"
              aria-current={activeFilter === 'All' && !searchQuery ? 'page' : undefined}
              className={`flex-1 h-12 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                activeFilter === 'All' && !searchQuery
                  ? 'text-on-card-mint'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <span className={`material-symbols-outlined text-[22px] ${activeFilter === 'All' && !searchQuery ? 'text-on-card-mint' : ''}`} aria-hidden="true">grid_view</span>
              <span className="font-label text-[10px] leading-none font-semibold">Notes</span>
            </button>
            <button
              type="button"
              onClick={() => searchInputRef.current?.focus()}
              aria-label="Search notes"
              className="flex-1 h-12 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">search</span>
              <span className="font-label text-[10px] leading-none font-semibold">Search</span>
            </button>
            <button
              type="button"
              onClick={() => handleCreateNote(false)}
              aria-label="New note"
              className="flex-1 h-12 rounded-2xl flex flex-col items-center justify-center gap-0.5 cursor-pointer"
            >
              <span className="w-9 h-9 rounded-full bg-card-mint text-on-card-mint flex items-center justify-center shadow">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>
              </span>
              <span className="font-label text-[10px] leading-none font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">New</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenAccount()}
              aria-label="Bansify Account"
              className="flex-1 h-12 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                {account ? 'account_circle' : 'person_outline'}
              </span>
              <span className="font-label text-[10px] leading-none font-semibold">
                {account ? 'Account' : 'Sign in'}
              </span>
            </button>
          </div>
        </nav>
      )}

      {/* Voice Note Dictation Modal */}
      <VoiceRecorderModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        onSaveVoiceMemo={handleSaveVoiceMemo}
      />

      {/* Storage failure banner — takes priority over offline: being offline
          loses nothing (localStorage still works), a failed local write does. */}
      {storageError && (
        <div
          role="alert"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-1.5rem)] max-w-md px-4 py-2 rounded-2xl bg-card-rose text-on-card-rose font-label text-xs font-semibold shadow-xl flex items-center justify-center gap-2 text-center flex-wrap animate-fade-in"
        >
          <span className="material-symbols-outlined text-[16px]">error</span>
          <span>{storageError}</span>
        </div>
      )}

      {/* Offline banner (Mail-style: never claim a number we cannot back up) */}
      {!storageError && isOffline && (
        <div
          role="status"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-1.5rem)] max-w-md px-4 py-2 rounded-2xl bg-card-peach text-on-card-peach font-label text-xs font-semibold shadow-xl flex items-center justify-center gap-2 text-center flex-wrap animate-fade-in"
        >
          <span className="material-symbols-outlined text-[16px]">wifi_off</span>
          <span>Offline — notes save on this device and sync when you reconnect</span>
        </div>
      )}

      {/* Account & Vault Settings Modal */}
      <AccountModal
        isOpen={isAccountModalOpen}
        onClose={() => setIsAccountModalOpen(false)}
        isDarkMode={isDarkMode}
        onToggleTheme={() => setIsDarkMode(!isDarkMode)}
        totalNotes={activeNotes.length}
        pinnedCount={activeNotes.filter((n) => n.pinned).length}
        completedTasksCount={completedTasksCount}
        onExportAllNotes={handleExportAllNotes}
        onResetSampleNotes={handleResetSampleNotes}
        account={account}
        syncState={syncState}
        lastSyncedAt={lastSyncedAt}
        syncError={syncError}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onSyncNow={handleSyncNow}
        syncPrefs={syncPrefs}
        quota={quota}
        onUpdateSyncPrefs={handleUpdateSyncPrefs}
        onImportNotes={handleImportNotes}
        onEmptyTrash={handleEmptyTrash}
      />

      {/* Tactile Toast Feedback Banner */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface font-label text-xs font-semibold shadow-xl flex items-center gap-2 animate-fade-in"
        >
          <span className="material-symbols-outlined text-[16px] text-card-mint">
            check_circle
          </span>
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
