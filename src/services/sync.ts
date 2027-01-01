// =============================================================================
// Notes sync engine - two-way, local-first, Browser-style.
//
// The vault stays in localStorage (the source of truth on this device). When
// signed in, the engine pushes the full local state and pulls what changed
// since the last cursor, exactly like Bansify Browser's SyncEngine:
//
//   * Last-write-wins per note on `updatedTimestamp`. A stale push never
//     overwrites a newer server row; a stale pull never resurrects a note
//     that was deleted elsewhere (tombstones sync like any other row).
//   * The cursor is the max `updated_at` seen (ISO string). It lives in
//     localStorage so a reload resumes instead of re-downloading everything.
//   * A stable device id identifies this browser in push payloads.
//   * Notes edited offline need no queue: the next sync pushes full local
//     state, so a dropped network costs nothing. The queue in localStorage
//     holds ONLY tombstones (notes permanently deleted on this device) until
//     the push carrying them succeeds.
//
// The engine is pure about storage: App.tsx owns the notes state and hands
// the engine snapshots; the engine returns merge results for App to apply.
// =============================================================================

import type { Note } from '../types';
import { syncPull, syncPush, type SyncDevice } from './notesApi';
import { isUnmodifiedSeedNote } from '../types';

const DEVICE_KEY = 'bansify_notes_device_v1';
const CURSOR_KEY = 'bansify_notes_sync_cursor_v1';
const PENDING_KEY = 'bansify_notes_pending_v1';

/**
 * Both keys are namespaced by the signed-in username.
 *
 * They used to be global, so account 1 read account 0's cursor (and skipped
 * older notes), and deletes queued while account A was active were flushed while
 * account B was on screen, resurrecting A's deleted notes.
 */
let syncScope = 'anonymous';

export function setSyncScope(username: string | null | undefined): void {
  const clean = String(username ?? '').trim().toLowerCase();
  syncScope = clean || 'anonymous';
}

export function getSyncScope(): string {
  return syncScope;
}

const cursorKey = () => `${CURSOR_KEY}:${syncScope}`;
const pendingKey = () => `${PENDING_KEY}:${syncScope}`;
const EPOCH = '1970-01-01T00:00:00.000Z';


export interface SyncSummary {
  pushed: number;
  pulled: number;
  deleted: number;
  cursor: string;
}

export interface MergePlan {
  toUpsert: Note[];
  toDelete: string[];
  /**
   * When the plan was built, in epoch milliseconds. A note edited after this
   * was changed while the request was in flight, so it must not be overwritten.
   */
  snapshotAt?: number;
}

/**
 * Pure merge logic (unit-tested): given local notes and a pulled batch,
 * decide what to upsert locally and what to delete locally. Last-write-wins
 * per note; tombstones win over any non-tombstone.
 */
export function planMerge(localNotes: Note[], pulledNotes: Note[], pulledDeletedIds: string[] = []): MergePlan {
  const localById = new Map(localNotes.map((n) => [n.id, n]));
  const toUpsert: Note[] = [];
  const toDelete: string[] = [];

  for (const remote of pulledNotes) {
    const local = localById.get(remote.id);
    if (!local || (remote.updatedTimestamp || 0) > (local.updatedTimestamp || 0)) {
      toUpsert.push(remote);
    }
  }
  for (const id of pulledDeletedIds) {
    if (localById.has(id)) toDelete.push(id);
  }
  return { toUpsert, toDelete, snapshotAt: Date.now() };
}

export function getDevice(): SyncDevice {
  let id = '';
  try {
    id = localStorage.getItem(DEVICE_KEY) || '';
  } catch {
    id = '';
  }
  if (!id) {
    id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      localStorage.setItem(DEVICE_KEY, id);
    } catch {
      // Private mode: the device id stays in memory only.
    }
  }
  const name =
    typeof navigator !== 'undefined' && navigator.platform
      ? `${navigator.platform} · Notes web`
      : 'Notes web';
  return { id, name, platform: 'web' };
}

export function getCursor(): string {
  try {
    return localStorage.getItem(cursorKey()) || EPOCH;
  } catch {
    return EPOCH;
  }
}

export function setCursor(cursor: string): void {
  try {
    localStorage.setItem(cursorKey(), cursor);
  } catch {
    // ignore
  }
}

/** Ids of notes permanently deleted on this device - sent as push tombstones. */
export function queuePending(ids: string[]): void {
  try {
    const current = new Set(JSON.parse(localStorage.getItem(pendingKey()) || '[]') as string[]);
    ids.forEach((id) => current.add(id));
    localStorage.setItem(pendingKey(), JSON.stringify([...current].slice(0, 500)));
  } catch {
    // ignore
  }
}

/** Reads the queue WITHOUT removing it - clearPending() runs only after a successful push. */
export function readPending(): string[] {
  try {
    const raw = localStorage.getItem(pendingKey());
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

/** Removes exactly the ids that were just pushed; anything queued meanwhile stays. */
export function removePending(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const sent = new Set(ids);
    const remaining = (JSON.parse(localStorage.getItem(pendingKey()) || '[]') as string[]).filter(
      (id) => !sent.has(id),
    );
    if (remaining.length === 0) localStorage.removeItem(pendingKey());
    else localStorage.setItem(pendingKey(), JSON.stringify(remaining));
  } catch {
    // ignore
  }
}

/**
 * Pushes the full local state (Browser rule: push everything, then pull
 * what the server has that we do not), then pulls changes since the cursor
 * and returns the merge plan for App to apply.
 */
export async function syncNow(localNotes: Note[]): Promise<{ summary: SyncSummary; plan: MergePlan }> {
  const device = getDevice();
  // Read the tombstone queue without draining it: the ids are only cleared
  // after the push succeeds, so a failed sync never loses a pending delete.
  const deletedIds = readPending();

  // Unmodified demo seeds (INITIAL_NOTES) are local-only decoration; they are
  // never uploaded into a real Bansify Account. Edited seeds and brand-new
  // notes sync like any other note.
  const pushable = localNotes.filter((n) => !isUnmodifiedSeedNote(n));

  // A fresh device with only untouched seeds and no tombstones has nothing to
  // push - skip the call instead of failing on the server's 400.
  let pushed = 0;
  if (pushable.length > 0 || deletedIds.length > 0) {
    const MAX_BATCH_NOTES = 200;
    const MAX_BATCH_BYTES = 3_000_000;
    const batches: Note[][] = [];
    let currentBatch: Note[] = [];
    let currentBytes = 0;
    for (const note of pushable) {
      const approxBytes = JSON.stringify(note).length;
      if (
        currentBatch.length > 0 &&
        (currentBatch.length >= MAX_BATCH_NOTES || currentBytes + approxBytes > MAX_BATCH_BYTES)
      ) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBytes = 0;
      }
      currentBatch.push(note);
      currentBytes += approxBytes;
    }
    if (currentBatch.length > 0 || batches.length === 0) batches.push(currentBatch);
    for (let i = 0; i < batches.length; i += 1) {
      const pushResult = await syncPush(device, batches[i], i === 0 ? deletedIds : []);
      pushed += pushResult.pushed;
    }
  }

  let cursor = getCursor();
  const pulled: Note[] = [];
  const pulledDeleted: string[] = [];
  // Page through until the server has nothing newer.
  for (let page = 0; page < 20; page += 1) {
    const result = await syncPull(cursor, 200);
    pulled.push(...result.notes);
    pulledDeleted.push(...result.deletedIds);
    cursor = result.cursor;
    if (!result.hasMore) break;
  }
  setCursor(cursor);
  // The push (and the pull) succeeded, so the queued tombstones are live on
  // the server now and other devices will receive them via their cursor.
  removePending(deletedIds);

  const plan = planMerge(localNotes, pulled, pulledDeleted);
  return {
    summary: {
      pushed,
      pulled: plan.toUpsert.length,
      deleted: plan.toDelete.length,
      cursor,
    },
    plan,
  };
}

/** Applies a merge plan to a notes array (pure, returns a new array). */
export function applyPlan(localNotes: Note[], plan: MergePlan): Note[] {
  const byId = new Map(localNotes.map((n) => [n.id, n]));

  for (const note of plan.toUpsert) {
    const existing = byId.get(note.id);
    // The person kept typing while the pull was in flight: their note is newer
    // than the one the plan decided to write, so the plan loses.
    if (existing && (existing.updatedTimestamp || 0) > (note.updatedTimestamp || 0)) continue;
    byId.set(note.id, note);
  }

  const snapshotAt = plan.snapshotAt ?? 0;
  for (const id of plan.toDelete) {
    const existing = byId.get(id);
    // Same rule for tombstones: a note edited after the plan was built is not
    // the note the server saw deleted.
    if (existing && snapshotAt > 0 && (existing.updatedTimestamp || 0) > snapshotAt) continue;
    byId.delete(id);
  }

  return [...byId.values()].sort((a, b) => (b.updatedTimestamp || 0) - (a.updatedTimestamp || 0));
}
