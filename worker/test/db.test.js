// =============================================================================
// Database-backed tests for Bansify Notes.
//
// WHY THIS FILE EXISTS: the original 27 tests covered only pure functions
// (validateNote, planMerge, config, CSRF). Nothing ever executed SQL, so three
// data-corrupting bugs shipped green:
//
//   1. `notes` was keyed by `id` alone, so one account's insert could overwrite
//      another account's row through ON CONFLICT(id).
//   2. syncPull paginated on a bare `updated_at`, so a page boundary landing in
//      a group of equal timestamps silently ended the sync.
//   3. The client's `updatedTimestamp` was trusted absolutely, so a fast clock
//      froze its own note and poisoned the account-wide sync cursor.
//
// These tests run the REAL schema (worker/schema.sql) and the REAL SQL against
// node:sqlite, with a thin adapter that presents the `db.run/first/all`
// interface the Worker uses. No mocks of the storage layer itself.
// =============================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { validateNote, upsertNote, getNote, countNotes, usedBytes, clampTimestamp } from '../src/notes.js';
import { syncPull, syncPush } from '../src/sync.js';
import { HttpError } from '../src/http.js';

/**
 * D1-shaped shim over a raw node:sqlite handle. `migrateTenantKey` receives
 * the real Cloudflare D1 binding, whose prepare().all() resolves to
 * `{ results }` and prepare().run() to `{ meta: { changes } }` — not the bare
 * arrays node:sqlite returns. Tests must emulate that shape or they exercise
 * a different code path than production.
 */
function d1Shim(sqlite) {
  return {
    prepare(sql) {
      return {
        async all(...params) {
          return { results: sqlite.prepare(sql).all(...params) };
        },
        async run(...params) {
          const info = sqlite.prepare(sql).run(...params);
          return { meta: { changes: Number(info.changes) } };
        },
        async first(...params) {
          return sqlite.prepare(sql).get(...params) ?? null;
        },
      };
    },
  };
}

const here = dirname(fileURLToPath(import.meta.url));
const SCHEMA = readFileSync(join(here, '..', 'schema.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

/**
 * D1-shaped adapter over node:sqlite. Mirrors the parts of the D1 API that
 * worker/src/db.js's Db wrapper actually calls.
 */
function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA);
  return {
    sqlite,
    run(sql, ...params) {
      const info = sqlite.prepare(sql).run(...params);
      return { meta: { changes: Number(info.changes) } };
    },
    first(sql, ...params) {
      return sqlite.prepare(sql).get(...params) ?? null;
    },
    all(sql, ...params) {
      return sqlite.prepare(sql).all(...params);
    },
    raw: sqlite,
  };
}

const note = (over = {}) => ({
  id: 'note-1',
  title: 'Hello',
  category: 'Dev',
  color: 'blue',
  icon: 'code',
  pinned: false,
  archived: false,
  trashed: false,
  locked: false,
  checklistTitle: null,
  checklist: [],
  body: 'body',
  callouts: [],
  tags: [],
  attachments: [],
  voiceMemos: [],
  updatedTimestamp: Date.now(),
  ...over,
});

// ---------------------------------------------------------------------------
// 1. Tenant isolation — the cross-account overwrite
// ---------------------------------------------------------------------------

test('two accounts may hold the same note id without touching each other', async () => {
  const db = makeDb();
  await upsertNote(db, 'alice', validateNote(note({ id: 'shared-id', title: 'ALICE' })));
  await upsertNote(db, 'bob', validateNote(note({ id: 'shared-id', title: 'BOB' })));

  const rows = db.all('SELECT username, title FROM notes WHERE id = ? ORDER BY username', 'shared-id');
  assert.equal(rows.length, 2, 'each account must keep its own row');
  assert.deepEqual(rows.map((r) => r.username), ['alice', 'bob']);
  assert.deepEqual(rows.map((r) => r.title), ['ALICE', 'BOB']);

  // And neither account can read the other's note through the API path.
  assert.equal((await getNote(db, 'alice', 'shared-id')).title, 'ALICE');
  assert.equal((await getNote(db, 'bob', 'shared-id')).title, 'BOB');
});

test('a write can never claim a row owned by another account', async () => {
  const db = makeDb();
  await upsertNote(db, 'alice', validateNote(note({ id: 'theirs', title: 'alice original' })));
  // Bob races the same id with a far-future stamp — the worst case for LWW.
  await upsertNote(
    db,
    'bob',
    validateNote(note({ id: 'theirs', title: 'bob hostile', updatedTimestamp: Date.now() + 1000 })),
  );
  const alice = await getNote(db, 'alice', 'theirs');
  assert.equal(alice.title, 'alice original', 'alice keeps her content');
  assert.equal(alice.id, 'theirs');
});

// ---------------------------------------------------------------------------
// 2. Sync pagination across timestamp ties
// ---------------------------------------------------------------------------

test('syncPull delivers every note even when they share one timestamp', async () => {
  const db = makeDb();
  // batchNotes/emptyTrash/deleteNote all write ONE nowIso across many ids, so
  // ties are the normal case, not an edge case.
  const shared = '2026-12-07T10:00:00.000Z';
  for (let i = 0; i < 250; i += 1) {
    db.run(
      'INSERT INTO notes (id, username, title, updated_at, created_at) VALUES (?, ?, ?, ?, ?)',
      `n${String(i).padStart(3, '0')}`,
      'alice',
      `t${i}`,
      shared,
      shared,
    );
  }

  const seen = new Set();
  let cursor = '1970-01-01T00:00:00.000Z';
  for (let page = 0; page < 10; page += 1) {
    const result = await syncPull(db, 'alice', cursor, 200);
    for (const n of result.notes) seen.add(n.id);
    cursor = result.cursor;
    if (!result.hasMore) break;
  }
  assert.equal(seen.size, 250, 'no note may be skipped by a pagination boundary');
});

test('syncPull is stable and non-overlapping across pages', async () => {
  const db = makeDb();
  const shared = '2026-12-07T10:00:00.000Z';
  for (let i = 0; i < 5; i += 1) {
    db.run(
      'INSERT INTO notes (id, username, title, updated_at, created_at) VALUES (?, ?, ?, ?, ?)',
      `n${i}`, 'alice', 't', shared, shared,
    );
  }
  const first = await syncPull(db, 'alice', '1970-01-01T00:00:00.000Z', 2);
  const second = await syncPull(db, 'alice', first.cursor, 2);
  const firstIds = first.notes.map((n) => n.id);
  const secondIds = second.notes.map((n) => n.id);
  assert.equal(first.notes.length, 2);
  assert.equal(second.notes.length, 2);
  assert.equal(firstIds.filter((id) => secondIds.includes(id)).length, 0, 'pages must not overlap');
});

test('syncPull accepts a legacy bare-timestamp cursor', async () => {
  const db = makeDb();
  await upsertNote(db, 'alice', validateNote(note({ id: 'a', updatedTimestamp: Date.parse('2026-12-01T00:00:00.000Z') })));
  const result = await syncPull(db, 'alice', '2026-11-01T00:00:00.000Z', 200);
  assert.equal(result.notes.length, 1, 'old clients must keep syncing');
});

test('tombstones are delivered via deletedIds across pagination', async () => {
  const db = makeDb();
  const shared = '2026-12-07T10:00:00.000Z';
  for (let i = 0; i < 3; i += 1) {
    db.run(
      'INSERT INTO notes (id, username, deleted, updated_at, created_at) VALUES (?, ?, 1, ?, ?)',
      `dead${i}`, 'alice', shared, shared,
    );
  }
  const result = await syncPull(db, 'alice', '1970-01-01T00:00:00.000Z', 200);
  assert.deepEqual(result.deletedIds.sort(), ['dead0', 'dead1', 'dead2']);
  assert.equal(result.notes.length, 0);
});

// ---------------------------------------------------------------------------
// 3. Client timestamp trust
// ---------------------------------------------------------------------------

test('clampTimestamp bounds a future clock instead of letting it capture the account', () => {
  const now = Date.parse('2026-12-07T10:00:00.000Z');
  const farFuture = now + 365 * 24 * 60 * 60 * 1000;
  const clamped = clampTimestamp(farFuture, now);
  assert.equal(clamped, now, 'a future stamp is pulled back to the server clock');
  assert.ok(clamped < farFuture);
});

test('clampTimestamp keeps legitimate offline edits and rejects garbage', () => {
  const now = Date.parse('2026-12-07T10:00:00.000Z');
  const yesterday = now - 24 * 60 * 60 * 1000;
  assert.equal(clampTimestamp(yesterday, now), yesterday, 'recent past edits are preserved');
  assert.equal(clampTimestamp('not a number', now), now);
  assert.equal(clampTimestamp(-5, now), now);
  assert.equal(clampTimestamp(undefined, now), now);
});

test('a note written with a future clock cannot freeze itself', async () => {
  const db = makeDb();
  const now = Date.now();
  // The client claims a 2030 timestamp; the server clamps it.
  const future = validateNote(note({ id: 'frozen', title: 'future', updatedTimestamp: now + 1000 * 60 * 60 * 24 * 365 * 5 }));
  assert.ok(future.updatedTimestamp <= Date.now() + 5 * 60 * 1000);
  await upsertNote(db, 'alice', future);

  // A later, ordinary edit must still win.
  await new Promise((r) => setTimeout(r, 5));
  const later = validateNote({ ...note({ id: 'frozen', title: 'real edit' }), updatedTimestamp: Date.now() });
  const applied = await upsertNote(db, 'alice', later);
  assert.equal(applied, true, 'the newer edit is accepted');
  assert.equal((await getNote(db, 'alice', 'frozen')).title, 'real edit');
});

test('one future-dated note cannot hide later notes from the cursor', async () => {
  const db = makeDb();
  // Simulate a row that predates the clamp (e.g. written before this fix).
  db.run(
    'INSERT INTO notes (id, username, title, updated_at, created_at) VALUES (?, ?, ?, ?, ?)',
    'poison', 'alice', 'old future row', '2031-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z',
  );
  await upsertNote(db, 'alice', validateNote(note({ id: 'normal', title: 'normal' })));

  // The cursor reported by a push must not sit at 2031.
  const pushed = await syncPush(db, 'alice', { notes: [note({ id: 'normal', title: 'normal' })] });
  assert.ok(!pushed.cursor.startsWith('2031'), 'push cursor must not echo a poisoned timestamp');

  // Pulling from the real epoch still delivers the normal note.
  const pulled = await syncPull(db, 'alice', '1970-01-01T00:00:00.000Z', 200);
  assert.ok(pulled.notes.some((n) => n.id === 'normal'));
});

// ---------------------------------------------------------------------------
// 4. Quota enforcement (was reported but never checked)
// ---------------------------------------------------------------------------

test('upsertNote rejects a write that exceeds the quota', async () => {
  const db = makeDb();
  const big = 'x'.repeat(4000);
  await assert.rejects(
    () => upsertNote(db, 'alice', validateNote(note({ id: 'big', body: big })), { quotaBytes: 1000 }),
    (err) => err instanceof HttpError && err.code === 'quota_exceeded',
  );
  const rows = db.all('SELECT id FROM notes');
  assert.equal(rows.length, 0, 'nothing is written when the quota rejects it');
});

test('upsertNote still allows edits to an account already at quota', async () => {
  const db = makeDb();
  const base = Date.now() - 1000;
  await upsertNote(
    db,
    'alice',
    validateNote(note({ id: 'n', body: 'x'.repeat(500), updatedTimestamp: base })),
  );
  const used = await usedBytes(db, 'alice');
  // A shrinking edit must succeed even at exactly the cap.
  const applied = await upsertNote(
    db,
    'alice',
    validateNote(note({ id: 'n', body: 'small', updatedTimestamp: Date.now() })),
    { quotaBytes: used },
  );
  assert.equal(applied, true);
  assert.equal((await getNote(db, 'alice', 'n')).body, 'small');
});

test('upsertNote rejects a note that would grow an account past the cap', async () => {
  const db = makeDb();
  const base = Date.now() - 1000;
  await upsertNote(db, 'alice', validateNote(note({ id: 'n', body: 'x'.repeat(400), updatedTimestamp: base })));
  const used = await usedBytes(db, 'alice');
  await assert.rejects(
    () =>
      upsertNote(
        db,
        'alice',
        validateNote(note({ id: 'n', body: 'y'.repeat(4000), updatedTimestamp: Date.now() })),
        { quotaBytes: used + 100 },
      ),
    (err) => err instanceof HttpError && err.code === 'quota_exceeded',
  );
});

// ---------------------------------------------------------------------------
// 5. Byte accounting (LENGTH() counted characters, not bytes)
// ---------------------------------------------------------------------------

test('countNotes.bytes counts UTF-8 bytes, not characters', async () => {
  const db = makeDb();
  // Devanagari: 3 bytes per code point, so characters under-count storage.
  await upsertNote(db, 'alice', validateNote(note({ id: 'hi', title: 'नमस्ते', body: '' })));
  const counts = await countNotes(db, 'alice');
  assert.ok(counts.bytes > 'नमस्ते'.length, 'multi-byte text must report more bytes than chars');
});

// ---------------------------------------------------------------------------
// 6. The upgrade path for already-deployed databases
// ---------------------------------------------------------------------------

test('migrateTenantKey rebuilds a legacy id-keyed table and keeps every row', async () => {
  // Build the OLD schema (id PRIMARY KEY) and fill it like a live database.
  const legacy = new DatabaseSync(':memory:');
  legacy.exec(`
    CREATE TABLE notes (
      id TEXT PRIMARY KEY, username TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Product', color TEXT NOT NULL DEFAULT 'surface',
      icon TEXT NOT NULL DEFAULT 'note', pinned INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0, trashed INTEGER NOT NULL DEFAULT 0,
      locked INTEGER NOT NULL DEFAULT 0, checklist_title TEXT,
      checklist_json TEXT NOT NULL DEFAULT '[]', body TEXT NOT NULL DEFAULT '',
      callouts_json TEXT NOT NULL DEFAULT '[]', tags_json TEXT NOT NULL DEFAULT '[]',
      attachments_json TEXT NOT NULL DEFAULT '[]', voice_memos_json TEXT NOT NULL DEFAULT '[]',
      deleted INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
  const insert = legacy.prepare(
    'INSERT INTO notes (id, username, title, updated_at, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  insert.run('a1', 'alice', 'alice one', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
  insert.run('b1', 'bob', 'bob one', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z');

  const { migrateTenantKey } = await import('../src/db.js');
  await migrateTenantKey(d1Shim(legacy));

  const rows = legacy.prepare('SELECT id, username, title FROM notes ORDER BY username').all();
  assert.equal(rows.length, 2, 'no row is lost during the rebuild');
  assert.deepEqual(rows.map((r) => r.username), ['alice', 'bob']);

  // The new key is (username, id): the same id can now coexist across accounts.
  legacy
    .prepare('INSERT INTO notes (id, username, title, updated_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('a1', 'bob', 'bob also a1', '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z');
  const sameId = legacy.prepare('SELECT username FROM notes WHERE id = ? ORDER BY username').all('a1');
  assert.deepEqual(sameId.map((r) => r.username), ['alice', 'bob']);
});
