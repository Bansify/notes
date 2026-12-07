// =============================================================================
// Browser client for the Bansify Notes Worker API.
//
// Why same-origin /api first: in production the Worker can be routed on
// notes.bansify.com/api/* (exactly like Mail's mail.bansify.com/api/*), so
// the browser stays on one origin and the Accounts session cookie is sent.
// In dev, Vite proxies /api to the local Worker (`npm run worker:dev`).
// Either way the browser keeps calling same-origin /api, just like Mail.
// When no same-origin route exists, the client falls back to the Worker's
// custom domain (api.notes.bansify.com) with credentials included.
//
// The browser never sees D1 and never picks the user id: every call is
// scoped by the Accounts session (cookie or OAuth bearer) on the Worker.
// =============================================================================

import type { Note } from '../types';
import { getAccessToken } from './oauth';
import { authUserHeaders } from './authuser';

// The browser prefers same-origin /api. When Notes is deployed on a host where
// Pages cannot route /api to the Worker (the SPA shell answers everything with
// 200 + text/html), every JSON call silently broke — session included — which
// is exactly how "Cannot read properties of undefined (reading 'username')"
// happened. So the client detects a non-JSON /api answer at runtime and falls
// back to the Worker's custom domain ONCE per page load, then remembers it.
// The fallback INCLUDES the /api prefix — the Worker's routes live under /api.
const PRODUCTION_FALLBACK_BASE = 'https://api.notes.bansify.com/api';

function resolveApiBase(): string {
  const fromEnv = (import.meta.env.VITE_API_BASE as string | undefined)?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return '/api';
  if (host.endsWith('.bansify.com')) return '/api';
  return PRODUCTION_FALLBACK_BASE;
}

export const API_BASE = resolveApiBase();

/** Set once the runtime fallback kicks in; never points back. */
let effectiveBase: string | null = null;

function isJsonResponse(res: Response): boolean {
  return (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
}

async function doFetch(base: string, path: string, init: RequestInit, headers: Record<string, string>): Promise<Response> {
  return fetch(`${base}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });
}

export class NotesApiError extends Error {
  status: number;
  code: string;
  signinUrl?: string;
  reauthUrl?: string;

  constructor(
    status: number,
    code: string,
    signinUrl?: string,
    humanMessage?: string,
    reauthUrl?: string,
  ) {
    super(humanMessage || code);
    this.name = 'NotesApiError';
    this.status = status;
    this.code = code;
    this.signinUrl = signinUrl;
    this.reauthUrl = reauthUrl;
  }
}

interface ErrorPayload {
  ok?: boolean;
  error?: string;
  message?: string;
  signinUrl?: string;
  reauthUrl?: string;
}

/**
 * One fetch with transparent fallback: if the same-origin /api answers with
 * anything that is not JSON (i.e. the Pages SPA shell), retry against the
 * Worker's custom domain and remember the working base for this page load.
 */
async function fetchWithRuntimeFallback(
  path: string,
  init: RequestInit,
  headers: Record<string, string>,
): Promise<Response> {
  const base = effectiveBase ?? API_BASE;
  const response = await doFetch(base, path, init, headers);

  if (
    base === '/api' &&
    !isJsonResponse(response) &&
    typeof window !== 'undefined' &&
    window.location.hostname.endsWith('.bansify.com')
  ) {
    const retry = await doFetch(PRODUCTION_FALLBACK_BASE, path, init, headers);
    if (isJsonResponse(retry)) {
      effectiveBase = PRODUCTION_FALLBACK_BASE;
    }
    return retry;
  }
  return response;
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken().catch(() => null);
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
    ...authUserHeaders(),
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetchWithRuntimeFallback(path, init, headers);

  if (response.status === 401) {
    const payload = (await response.json().catch(() => ({}))) as ErrorPayload;
    throw new NotesApiError(401, payload.error || 'unauthenticated', payload.signinUrl);
  }
  return response;
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

function throwIfFailed(response: Response, payload: Record<string, unknown>, fallback: string): void {
  if (!response.ok || payload.ok !== true) {
    const err = payload as ErrorPayload;
    // Keep the server's human-readable message (it is curated, safe to show)
    // so the sync UI can say what actually happened instead of a bare code.
    throw new NotesApiError(
      response.status,
      err.error || fallback,
      err.signinUrl,
      err.message,
      err.reauthUrl,
    );
  }
}

// ---------------------------------------------------------------------------
// Session (identity-first startup, like Mail)
// ---------------------------------------------------------------------------

export interface SessionUser {
  username: string;
  email: string;
  name: string | null;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

export interface AccountSummary {
  id: string;
  authuser: number;
  username: string;
  name: string | null;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
  accountUrl: string;
  lastUsedAt: string | null;
}

export interface SessionInfo {
  user: SessionUser;
  authuser: number;
  activeId: string | null;
  accounts: AccountSummary[];
  accountUrl: string;
  accountsWebOrigin?: string;
  source: 'cookie' | 'bearer' | 'dev';
  signinUrl?: string;
}

export interface VaultCounts {
  total: number;
  trashed: number;
  archived: number;
  pinned: number;
  bytes: number;
}

export interface NotesSettings {
  syncEnabled: boolean;
  autoSync: boolean;
  retentionDays: number;
  quotaBytes: number;
  updatedAt: string | null;
}

export interface SessionMeta {
  authuser: number;
  counts: VaultCounts;
  settings: NotesSettings;
  quota: { usedBytes: number; quotaBytes: number; remainingBytes: number };
}

/** Identity only: one Accounts verification, no database work. */
export async function getSessionIdentity(signal?: AbortSignal): Promise<SessionInfo> {
  const response = await apiFetch('/session?meta=0', { signal });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'session_failed');
  // Never trust the shape blindly: a foreign payload (e.g. an HTML error page
  // served as 200 somewhere) must surface as a clean "not signed in", not a
  // TypeError deep in the app.
  const user = payload.user as Record<string, unknown> | undefined;
  if (!user || typeof user.username !== 'string' || user.username.trim() === '') {
    throw new NotesApiError(response.status, 'session_unexpected_response');
  }
  return payload as unknown as SessionInfo;
}

/** Deferred half: counts, quota and settings (non-blocking, like Mail). */
export async function getSessionMeta(signal?: AbortSignal): Promise<SessionMeta> {
  const response = await apiFetch('/session/meta', { signal });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'session_meta_failed');
  if (!payload.settings || !payload.counts) {
    throw new NotesApiError(response.status, 'session_meta_failed');
  }
  return payload as unknown as SessionMeta;
}

// ---------------------------------------------------------------------------
// Multi-account switcher (mirrors Bansify Mail `/api/mail/accounts*`)
// ---------------------------------------------------------------------------

export interface AccountsInfo {
  activeId: string | null;
  authuser: number | null;
  accounts: AccountSummary[];
  unsupported?: boolean;
}

export async function getAccounts(): Promise<AccountsInfo> {
  const response = await apiFetch('/accounts');
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'accounts_failed');
  return payload as unknown as AccountsInfo;
}

export async function switchAccount(target: { id?: string; authuser?: number }): Promise<AccountsInfo> {
  const response = await apiFetch('/accounts/switch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(target),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'account_switch_failed');
  return payload as unknown as AccountsInfo;
}

export async function signOutAccount(id: string): Promise<AccountsInfo & { signedOutAll: boolean }> {
  const response = await apiFetch('/accounts/signout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'account_signout_failed');
  return payload as unknown as AccountsInfo & { signedOutAll: boolean };
}

export async function signOutAllAccounts(): Promise<{ ok: true; signedOutAll: true }> {
  const response = await apiFetch('/accounts/signout-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'account_signout_all_failed');
  return { ok: true, signedOutAll: true };
}

export function buildReauthUrl(accountsWebOrigin: string, authuser: number, username?: string): string {
  const origin = accountsWebOrigin.replace(/\/+$/, '');
  const index = Math.min(Math.max(authuser, 0), 5);
  const qs = new URLSearchParams({
    login: '1',
    authuser: String(index),
    next: `${window.location.origin}/u/${index}/`,
  });
  if (username) qs.set('username', username);
  return `${origin}/signin?${qs.toString()}`;
}

// ---------------------------------------------------------------------------
// Notes CRUD (one row per note on the Worker)
// ---------------------------------------------------------------------------

export type NoteFilter = 'all' | 'pinned' | 'archived' | 'trash' | NoteCategoryFilter;
export type NoteCategoryFilter = 'Product' | 'Design' | 'Personal' | 'Dev' | 'Reading' | 'Travel';

export interface ListNotesResult {
  notes: Note[];
  nextCursor: string | null;
}

export async function listNotes(params: {
  filter?: string;
  q?: string;
  limit?: number;
  before?: string | null;
  signal?: AbortSignal;
}): Promise<ListNotesResult> {
  const search = new URLSearchParams();
  if (params.filter) search.set('filter', params.filter);
  if (params.q) search.set('q', params.q);
  if (params.limit) search.set('limit', String(params.limit));
  if (params.before) search.set('before', params.before);
  const query = search.toString();
  const response = await apiFetch(`/notes${query ? `?${query}` : ''}`, { signal: params.signal });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'list_failed');
  return {
    notes: (payload.notes as Note[]) || [],
    nextCursor: (payload.nextCursor as string | null) ?? null,
  };
}

export async function getNote(id: string): Promise<Note> {
  const response = await apiFetch(`/notes/${encodeURIComponent(id)}`);
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'get_note_failed');
  return payload.note as Note;
}

export async function createNote(note: Note): Promise<Note> {
  const response = await apiFetch('/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note }),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'create_failed');
  return payload.note as Note;
}

export async function updateNote(id: string, patch: Partial<Note>): Promise<Note> {
  const response = await apiFetch(`/notes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: patch }),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'update_failed');
  return payload.note as Note;
}

/** Trash a note, or tombstone it when already trashed. */
export async function deleteNote(id: string): Promise<{ trashed?: boolean; deleted?: boolean }> {
  const response = await apiFetch(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'delete_failed');
  return { trashed: payload.trashed as boolean, deleted: payload.deleted as boolean };
}

export async function restoreNote(id: string): Promise<Note> {
  const response = await apiFetch(`/notes/${encodeURIComponent(id)}/restore`, { method: 'POST' });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'restore_failed');
  return payload.note as Note;
}

export type BatchAction = 'pin' | 'archive' | 'unarchive' | 'trash' | 'restore' | 'delete';

export async function batchNotes(ids: string[], action: BatchAction): Promise<number> {
  const response = await apiFetch('/notes/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, action }),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'batch_failed');
  return Number(payload.updated || 0);
}

/** Permanently tombstones everything in Trash. */
export async function emptyTrash(): Promise<number> {
  const response = await apiFetch('/notes/trash', { method: 'DELETE' });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'empty_trash_failed');
  return Number(payload.deleted || 0);
}

// ---------------------------------------------------------------------------
// Settings (sync prefs + retention + quota)
// ---------------------------------------------------------------------------

export async function getSettings(): Promise<{ settings: NotesSettings; quota: SessionMeta['quota'] }> {
  const response = await apiFetch('/settings');
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'settings_failed');
  return payload as unknown as { settings: NotesSettings; quota: SessionMeta['quota'] };
}

export async function updateSettings(patch: Partial<NotesSettings>): Promise<NotesSettings> {
  const response = await apiFetch('/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'settings_update_failed');
  return payload.settings as NotesSettings;
}

// ---------------------------------------------------------------------------
// Two-way sync (Browser-style push/pull with cursor + tombstones)
// ---------------------------------------------------------------------------

export interface SyncDevice {
  id: string;
  name: string;
  platform: string;
}

export async function syncPush(device: SyncDevice, notes: Note[], deletedIds: string[]): Promise<{ pushed: number; cursor: string }> {
  const response = await apiFetch('/sync/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device, notes, deletedIds }),
  });
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'sync_push_failed');
  return { pushed: Number(payload.pushed || 0), cursor: String(payload.cursor || '') };
}

export async function syncPull(since: string, limit = 200): Promise<{ notes: Note[]; deletedIds: string[]; cursor: string; hasMore: boolean }> {
  const response = await apiFetch(`/sync/pull?since=${encodeURIComponent(since)}&limit=${limit}`);
  const payload = await readJson(response);
  throwIfFailed(response, payload, 'sync_pull_failed');
  return {
    notes: (payload.notes as Note[]) || [],
    deletedIds: (payload.deletedIds as string[]) || [],
    cursor: String(payload.cursor || since),
    hasMore: Boolean(payload.hasMore),
  };
}

// ---------------------------------------------------------------------------
// Legacy whole-vault endpoints (compat shim; the Worker backs them with the
// per-note table, so old and new clients share one truth).
// ---------------------------------------------------------------------------

export interface RemoteVault {
  notes: Note[];
  updatedAt: string | null;
}

export async function pullVault(): Promise<RemoteVault | null> {
  const response = await apiFetch('/vault');
  const payload = (await readJson(response)) as {
    ok?: boolean;
    vault?: { notes?: Note[] } | null;
    updatedAt?: string | null;
    error?: string;
  };
  if (!response.ok || !payload.ok) {
    throw new NotesApiError(response.status, payload.error || 'pull_failed');
  }
  if (!payload.vault || !Array.isArray(payload.vault.notes)) return null;
  return { notes: payload.vault.notes, updatedAt: payload.updatedAt ?? null };
}

export async function pushVault(notes: Note[]): Promise<string | null> {
  const response = await apiFetch('/vault', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes }),
  });
  const payload = (await readJson(response)) as { ok?: boolean; updatedAt?: string; error?: string };
  if (!response.ok || !payload.ok) {
    throw new NotesApiError(response.status, payload.error || 'push_failed');
  }
  return payload.updatedAt ?? null;
}

/** Drops the remote copy (tombstones every note). The local vault is untouched. */
export async function deleteRemoteVault(): Promise<void> {
  const response = await apiFetch('/vault', { method: 'DELETE' });
  if (!response.ok) throw new NotesApiError(response.status, 'delete_failed');
}

export async function health(): Promise<{ ok: boolean; db?: string } | null> {
  try {
    const response = await fetch(`${API_BASE}/health`, { headers: { Accept: 'application/json' } });
    return (await response.json()) as { ok: boolean; db?: string };
  } catch {
    return null;
  }
}
