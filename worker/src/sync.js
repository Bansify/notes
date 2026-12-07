// =============================================================================
// Two-way sync (Browser-style): push full local state, pull what changed.
//
// Protocol (same shape as Bansify Browser's SyncApi/SyncEngine):
//   POST /api/sync/push  { device, notes[], deletedIds[] } -> { pushed, cursor }
//   GET  /api/sync/pull?since=<cursor>&limit=200           -> { notes[], cursor }
//
// Rules:
//   * Last-write-wins per note on `updated_at` (server clock). A stale push
//     never overwrites a newer server row, and a stale pull never resurrects
//     a tombstone — `deleted = 1` rows sync like any other row until the
//     retention purge removes them.
//   * The cursor is the max `updated_at` seen. It is an ISO string, so it
//     sorts lexicographically and survives JSON round-trips.
//   * History is never synced — Notes has no history, only notes. Same
//     "only what the product allows leaves the device" discipline as Browser.
// =============================================================================

import { HttpError } from './http.js';
import { rowToNote, validateNote, upsertNote } from './notes.js';

function cleanDevice(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 128) : '';
  if (!id) return null;
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 120) : 'Unknown device',
    platform: typeof raw.platform === 'string' ? raw.platform.slice(0, 32) : 'web',
  };
}

export async function syncPush(db, username, body, { quotaBytes = null } = {}) {
  const device = cleanDevice(body?.device);
  const rawNotes = Array.isArray(body?.notes) ? body.notes : [];
  const rawDeleted = Array.isArray(body?.deletedIds) ? body.deletedIds : [];

  if (rawNotes.length + rawDeleted.length === 0) {
    throw new HttpError(400, 'nothing_to_push', 'Provide notes or deletedIds to push.');
  }
  if (rawNotes.length > 500 || rawDeleted.length > 500) {
    throw new HttpError(413, 'push_too_large', 'Push at most 500 notes per call.');
  }

  let pushed = 0;
  for (const raw of rawNotes) {
    const note = validateNote(raw);
    if (await upsertNote(db, username, note, { quotaBytes })) pushed += 1;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  for (const id of rawDeleted) {
    if (typeof id !== 'string' || !id || id.length > 128) continue;
    const res = await db.run(
      `UPDATE notes SET deleted = 1, trashed = 0, updated_at = ?
       WHERE id = ? AND username = ? AND deleted = 0 AND updated_at <= ?`,
      nowIso,
      id,
      username,
      nowIso,
    );
    pushed += res.meta?.changes ?? 0;
  }

  // The newest row we hold, as a (time, id) cursor — never a bare MAX, and
  // never a raw client timestamp, which is what used to let one future-dated
  // note hide every later note from this account.
  //
  // A row dated in the future (written before timestamps were clamped) would
  // still poison the cursor if we echoed it, so the time component is capped
  // at the server clock. The id tie-break is dropped when capping, because the
  // capped time no longer belongs to that row: the client must be able to page
  // normally from "now" instead of resuming past notes it has never seen.
  const cursorRow = await db.first(
    'SELECT updated_at, id FROM notes WHERE username = ? ORDER BY updated_at DESC, id DESC LIMIT 1',
    username,
  );
  const newest = cursorRow ? Date.parse(cursorRow.updated_at) : NaN;
  const cursor =
    Number.isFinite(newest) && newest > nowMs
      ? formatCursor(nowIso, '')
      : formatCursor(cursorRow?.updated_at ?? nowIso, cursorRow?.id ?? '');
  return { pushed, device, cursor };
}

// ---------------------------------------------------------------------------
// Cursor format
//
// The cursor used to be a bare `updated_at` string, which loses rows whenever
// several notes share a timestamp — and they routinely do, because
// batchNotes/emptyTrash/deleteNote all write one `nowIso` across many ids. A
// strict `updated_at > cursor` then re-serves nothing and, on a page boundary,
// skips the whole tie group: with 250 notes at one timestamp, 50 never synced.
//
// The cursor is now `"<updated_at>|<id>"` — a total order over (time, id), so
// pagination can resume *inside* a group of equal timestamps. A bare timestamp
// is still accepted from older clients, which keeps them forward-compatible.
// ---------------------------------------------------------------------------

const EPOCH_CURSOR = '1970-01-01T00:00:00.000Z|';

function parseCursor(raw) {
  const value = typeof raw === 'string' && raw ? raw : EPOCH_CURSOR;
  const split = value.indexOf('|');
  // Legacy cursor: no separator. Treat it as "everything after this time".
  if (split === -1) return { updatedAt: value, id: '' };
  return { updatedAt: value.slice(0, split), id: value.slice(split + 1) };
}

function formatCursor(updatedAt, id) {
  return `${updatedAt}|${id ?? ''}`;
}

export async function syncPull(db, username, since, limit) {
  const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 500);
  const { updatedAt, id } = parseCursor(since);

  // Strictly-after in (updated_at, id) order. The `id > ?` arm is what lets a
  // page boundary fall in the middle of a timestamp tie group instead of
  // silently ending the sync.
  const rows = await db.all(
    `SELECT * FROM notes
      WHERE username = ? AND (updated_at > ? OR (updated_at = ? AND id > ?))
      ORDER BY updated_at ASC, id ASC LIMIT ?`,
    username,
    updatedAt,
    updatedAt,
    id,
    safeLimit + 1,
  );
  const hasMore = rows.length > safeLimit;
  const page = hasMore ? rows.slice(0, safeLimit) : rows;

  const notes = [];
  const deletedIds = [];
  for (const row of page) {
    if (row.deleted === 1) deletedIds.push(row.id);
    else notes.push(rowToNote(row));
  }
  const last = page[page.length - 1];
  const nextCursor = last ? formatCursor(last.updated_at, last.id) : formatCursor(updatedAt, id);
  return { notes, deletedIds, cursor: nextCursor, hasMore };
}

/**
 * Pure merge plan (unit-tested, same idea as Browser's planBookmarkMerge):
 * given local notes and a pulled batch, decide what to insert/update locally
 * and what to delete locally. Last-write-wins per note; tombstones win over
 * any non-tombstone with an older timestamp.
 */
export function planMerge(localNotes, pulledNotes, pulledDeletedIds = []) {
  const localById = new Map(localNotes.map((n) => [n.id, n]));
  const toUpsert = [];
  const toDelete = [];

  for (const remote of pulledNotes) {
    const local = localById.get(remote.id);
    if (!local || (remote.updatedTimestamp || 0) > (local.updatedTimestamp || 0)) {
      toUpsert.push(remote);
    }
  }
  for (const id of pulledDeletedIds) {
    if (localById.has(id)) toDelete.push(id);
  }
  return { toUpsert, toDelete };
}
