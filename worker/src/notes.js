// =============================================================================
// Notes storage: one D1 row per note, scoped to the signed-in username.
//
// The browser never picks the user id - every query is scoped to the username
// the Accounts session resolved. The frontend Note shape (src/types.ts) maps
// 1:1 onto the row; JSON columns hold the arrays/objects, `updated_at` is the
// ISO form of the note's `updatedTimestamp` and doubles as the sync cursor.
//
// Deletes are two-stage, like Mail's Trash:
//   DELETE /api/notes/:id        -> trashed = 1 (still syncs, still restorable)
//   DELETE /api/notes/:id again  -> deleted = 1 (tombstone, syncs to devices,
//                                   purged after the retention window)
// =============================================================================

import { HttpError } from './http.js';

export const CATEGORIES = ['Product', 'Design', 'Personal', 'Dev', 'Reading', 'Travel'];
export const COLORS = ['peach', 'purple', 'mint', 'blue', 'rose', 'cyan', 'surface'];

const MAX_ID = 128;
const MAX_TITLE = 500;
const MAX_BODY = 200_000;
const MAX_CHECKLIST = 200;
const MAX_TAGS = 50;
const MAX_CALLOUTS = 50;
const MAX_ATTACHMENTS = 20;
const MAX_VOICE_MEMOS = 20;

function cleanString(value, max) {
  if (typeof value !== 'string') return '';
  return value.slice(0, max);
}

function cleanBool(value) {
  return value === true || value === 1 ? 1 : 0;
}

function cleanJsonArray(value, maxItems, maxBytes) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (out.length >= maxItems) break;
    if (item && typeof item === 'object') out.push(item);
  }
  const json = JSON.stringify(out);
  if (json.length > maxBytes) {
    throw new HttpError(413, 'note_too_large', 'A note field is too large.');
  }
  return out;
}

function parseJsonArray(text) {
  try {
    const parsed = JSON.parse(text || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Validates + normalises an incoming note payload. Throws HttpError on bad input. */
export function validateNote(raw, { requireId = true } = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new HttpError(400, 'invalid_note', 'A note object is required.');
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (requireId && (!id || id.length > MAX_ID)) {
    throw new HttpError(400, 'invalid_note_id', 'Note id is required (max 128 chars).');
  }
  const category = CATEGORIES.includes(raw.category) ? raw.category : 'Product';
  const color = COLORS.includes(raw.color) ? raw.color : 'surface';

  const note = {
    id,
    title: cleanString(raw.title, MAX_TITLE),
    category,
    color,
    icon: cleanString(raw.icon, 64) || 'note',
    pinned: cleanBool(raw.pinned),
    archived: cleanBool(raw.archived),
    trashed: cleanBool(raw.trashed),
    locked: cleanBool(raw.locked),
    checklistTitle:
      typeof raw.checklistTitle === 'string' && raw.checklistTitle
        ? raw.checklistTitle.slice(0, 200)
        : null,
    checklist: cleanJsonArray(raw.checklist, MAX_CHECKLIST, 200_000),
    body: cleanString(raw.body, MAX_BODY),
    callouts: cleanJsonArray(raw.callouts, MAX_CALLOUTS, 200_000),
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t) => typeof t === 'string').map((t) => t.slice(0, 64)).slice(0, MAX_TAGS)
      : [],
    attachments: cleanJsonArray(raw.attachments, MAX_ATTACHMENTS, 1_200_000),
    voiceMemos: cleanJsonArray(raw.voiceMemos, MAX_VOICE_MEMOS, 200_000),
    updatedTimestamp:
      Number.isFinite(Number(raw.updatedTimestamp)) && Number(raw.updatedTimestamp) > 0
        ? Number(raw.updatedTimestamp)
        : Date.now(),
  };

  const size = new TextEncoder().encode(JSON.stringify(note)).byteLength;
  if (size > 1_500_000) {
    throw new HttpError(413, 'note_too_large', 'Note is too large (1.5 MB cap).');
  }
  return note;
}

/** D1 row -> frontend Note (src/types.ts). */
export function rowToNote(row) {
  if (!row) return null;
  const updatedMs = Date.parse(row.updated_at);
  return {
    id: row.id,
    title: row.title || '',
    category: CATEGORIES.includes(row.category) ? row.category : 'Product',
    color: COLORS.includes(row.color) ? row.color : 'surface',
    icon: row.icon || 'note',
    pinned: row.pinned === 1,
    archived: row.archived === 1,
    trashed: row.trashed === 1,
    locked: row.locked === 1,
    checklistTitle: row.checklist_title || undefined,
    checklist: parseJsonArray(row.checklist_json),
    body: row.body || '',
    callouts: parseJsonArray(row.callouts_json),
    tags: parseJsonArray(row.tags_json),
    attachments: parseJsonArray(row.attachments_json),
    voiceMemos: parseJsonArray(row.voice_memos_json),
    updatedAt: Number.isFinite(updatedMs) ? new Date(updatedMs).toLocaleString('en-IN') : 'Just now',
    updatedTimestamp: Number.isFinite(updatedMs) ? updatedMs : 0,
  };
}

function noteToParams(username, note, nowIso) {
  return [
    note.id,
    username,
    note.title,
    note.category,
    note.color,
    note.icon,
    note.pinned,
    note.archived,
    note.trashed,
    note.locked,
    note.checklistTitle,
    JSON.stringify(note.checklist),
    note.body,
    JSON.stringify(note.callouts),
    JSON.stringify(note.tags),
    JSON.stringify(note.attachments),
    JSON.stringify(note.voiceMemos),
    new Date(note.updatedTimestamp).toISOString(),
    nowIso,
  ];
}

const INSERT_SQL = `INSERT INTO notes (
    id, username, title, category, color, icon, pinned, archived, trashed, locked,
    checklist_title, checklist_json, body, callouts_json, tags_json,
    attachments_json, voice_memos_json, updated_at, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(username, id) DO UPDATE SET
    title = excluded.title, category = excluded.category, color = excluded.color,
    icon = excluded.icon, pinned = excluded.pinned, archived = excluded.archived,
    trashed = excluded.trashed, locked = excluded.locked,
    checklist_title = excluded.checklist_title, checklist_json = excluded.checklist_json,
    body = excluded.body, callouts_json = excluded.callouts_json, tags_json = excluded.tags_json,
    attachments_json = excluded.attachments_json, voice_memos_json = excluded.voice_memos_json,
    deleted = 0, updated_at = excluded.updated_at
  WHERE notes.username = excluded.username AND excluded.updated_at > notes.updated_at`;

/**
 * Upserts one note with last-write-wins on `updated_at` (Browser sync rule).
 * Returns true when the incoming version won.
 */
export async function upsertNote(db, username, note) {
  const nowIso = new Date().toISOString();
  const res = await db.run(INSERT_SQL, ...noteToParams(username, note, nowIso));
  return (res.meta?.changes ?? 0) > 0;
}

export async function getNote(db, username, id) {
  const row = await db.first(
    'SELECT * FROM notes WHERE id = ? AND username = ? AND deleted = 0',
    id,
    username,
  );
  return rowToNote(row);
}

export async function listNotes(db, username, { filter = 'all', q = '', limit = 100, before = null } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const clauses = ['username = ?', 'deleted = 0'];
  const params = [username];

  if (filter === 'trash') clauses.push('trashed = 1');
  else if (filter === 'archived') clauses.push('archived = 1', 'trashed = 0');
  else if (filter === 'pinned') clauses.push('pinned = 1', 'trashed = 0', 'archived = 0');
  else if (CATEGORIES.includes(filter)) clauses.push('category = ?', 'trashed = 0', 'archived = 0'), params.push(filter);
  else clauses.push('trashed = 0', 'archived = 0');

  if (q) {
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
    clauses.push(
      '(title LIKE ? ESCAPE \'\\\' OR body LIKE ? ESCAPE \'\\\' OR tags_json LIKE ? ESCAPE \'\\\')',
    );
    params.push(like, like, like);
  }
  if (before) {
    clauses.push('updated_at < ?');
    params.push(before);
  }

  const rows = await db.all(
    `SELECT * FROM notes WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`,
    ...params,
    safeLimit + 1,
  );
  const hasMore = rows.length > safeLimit;
  const page = hasMore ? rows.slice(0, safeLimit) : rows;
  return {
    notes: page.map(rowToNote),
    nextCursor: hasMore ? page[page.length - 1].updated_at : null,
  };
}

export async function countNotes(db, username) {
  const row = await db.first(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN trashed = 1 THEN 1 ELSE 0 END) AS trashed,
       SUM(CASE WHEN archived = 1 AND trashed = 0 THEN 1 ELSE 0 END) AS archived,
       SUM(CASE WHEN pinned = 1 AND trashed = 0 AND archived = 0 THEN 1 ELSE 0 END) AS pinned,
       COALESCE(SUM(LENGTH(title) + LENGTH(body) + LENGTH(checklist_json) + LENGTH(callouts_json) + LENGTH(tags_json) + LENGTH(attachments_json) + LENGTH(voice_memos_json)), 0) AS bytes
     FROM notes WHERE username = ? AND deleted = 0`,
    username,
  );
  return {
    total: Number(row?.total || 0),
    trashed: Number(row?.trashed || 0),
    archived: Number(row?.archived || 0),
    pinned: Number(row?.pinned || 0),
    bytes: Number(row?.bytes || 0),
  };
}

/** Soft-delete to Trash, or tombstone when already trashed. Returns the new state. */
export async function deleteNote(db, username, id) {
  const row = await db.first(
    'SELECT trashed FROM notes WHERE id = ? AND username = ? AND deleted = 0',
    id,
    username,
  );
  if (!row) return null;
  const nowIso = new Date().toISOString();
  if (row.trashed === 1) {
    await db.run(
      'UPDATE notes SET deleted = 1, trashed = 0, updated_at = ? WHERE id = ? AND username = ?',
      nowIso,
      id,
      username,
    );
    return { id, deleted: true };
  }
  await db.run(
    'UPDATE notes SET trashed = 1, pinned = 0, updated_at = ? WHERE id = ? AND username = ?',
    nowIso,
    id,
    username,
  );
  return { id, trashed: true };
}

export async function restoreNote(db, username, id) {
  const nowIso = new Date().toISOString();
  const res = await db.run(
    'UPDATE notes SET trashed = 0, updated_at = ? WHERE id = ? AND username = ? AND deleted = 0',
    nowIso,
    id,
    username,
  );
  return (res.meta?.changes ?? 0) > 0;
}

/** Batch pin / archive / trash / restore / permanent-delete. */
export async function batchNotes(db, username, ids, action) {
  const clean = [...new Set(ids.filter((i) => typeof i === 'string' && i.length > 0 && i.length <= MAX_ID))].slice(0, 200);
  if (clean.length === 0) throw new HttpError(400, 'no_ids', 'Provide at least one note id.');
  const nowIso = new Date().toISOString();
  const placeholders = clean.map(() => '?').join(', ');
  let sql;
  if (action === 'pin') sql = `UPDATE notes SET pinned = 1 - pinned, updated_at = ? WHERE username = ? AND deleted = 0 AND id IN (${placeholders})`;
  else if (action === 'archive') sql = `UPDATE notes SET archived = 1, updated_at = ? WHERE username = ? AND deleted = 0 AND id IN (${placeholders})`;
  else if (action === 'unarchive') sql = `UPDATE notes SET archived = 0, updated_at = ? WHERE username = ? AND deleted = 0 AND id IN (${placeholders})`;
  else if (action === 'trash') sql = `UPDATE notes SET trashed = 1, pinned = 0, updated_at = ? WHERE username = ? AND deleted = 0 AND id IN (${placeholders})`;
  else if (action === 'restore') sql = `UPDATE notes SET trashed = 0, archived = 0, updated_at = ? WHERE username = ? AND deleted = 0 AND id IN (${placeholders})`;
  else if (action === 'delete') sql = `UPDATE notes SET deleted = 1, trashed = 0, updated_at = ? WHERE username = ? AND deleted = 0 AND id IN (${placeholders})`;
  else throw new HttpError(400, 'invalid_action', 'Unknown batch action.');
  const res = await db.run(sql, nowIso, username, ...clean);
  return { action, updated: res.meta?.changes ?? 0 };
}

/** Permanently tombstones everything in Trash. Returns how many. */
export async function emptyTrash(db, username) {
  const nowIso = new Date().toISOString();
  const res = await db.run(
    'UPDATE notes SET deleted = 1, trashed = 0, updated_at = ? WHERE username = ? AND trashed = 1 AND deleted = 0',
    nowIso,
    username,
  );
  return res.meta?.changes ?? 0;
}

/** Purges tombstones older than the retention window. Returns how many. */
export async function purgeTombstones(db, username, retentionDays) {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const res = await db.run(
    'DELETE FROM notes WHERE username = ? AND deleted = 1 AND updated_at < ?',
    username,
    cutoff,
  );
  return res.meta?.changes ?? 0;
}
