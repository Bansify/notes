// =============================================================================
// Browser client for the Bansify Notes Worker (api.notes.bansify.com).
//
// Every call carries the Bansify Account access token; the Worker verifies it
// with Accounts before touching D1, so the browser never picks the user id.
// =============================================================================

import type { Note } from '../types';
import { getAccessToken } from './oauth';

const API_BASE =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:8787'
    : 'https://api.notes.bansify.com';

export class NotesApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string) {
    super(code);
    this.name = 'NotesApiError';
    this.status = status;
    this.code = code;
  }
}

async function authorizedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  if (!token) throw new NotesApiError(401, 'not_signed_in');

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (response.status === 401) throw new NotesApiError(401, 'unauthorized');
  return response;
}

export interface RemoteVault {
  notes: Note[];
  updatedAt: string | null;
}

/** The signed-in user's vault, or null when they have never synced. */
export async function pullVault(): Promise<RemoteVault | null> {
  const response = await authorizedFetch('/api/vault');
  const payload = (await response.json().catch(() => ({}))) as {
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
  const response = await authorizedFetch('/api/vault', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    updatedAt?: string;
    error?: string;
  };
  if (!response.ok || !payload.ok) {
    throw new NotesApiError(response.status, payload.error || 'push_failed');
  }
  return payload.updatedAt ?? null;
}

/** Drops the remote copy. The local vault is untouched. */
export async function deleteRemoteVault(): Promise<void> {
  const response = await authorizedFetch('/api/vault', { method: 'DELETE' });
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
