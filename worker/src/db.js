// =============================================================================
// Cloudflare D1 access for Bansify Notes. Zero Supabase, zero PostgREST.
//
// WHY THIS FILE LOOKS LIKE THIS
//   Cloudflare D1 is SQLite. A Worker gets it as `env.DB` (wrangler.toml
//   `[[d1_databases]] binding = "DB"`). Instead of an HTTP database we run
//   plain SQL through prepared statements - faster, cheaper, no extra secret.
//
// AUTO-BOOTSTRAP (why): a brand-new D1 database is empty. If the schema had to
//   be pasted into the dashboard before the first request, the very first
//   `GET /health` would 500 and every deploy would need a manual step. So on
//   the first request for a given D1 instance we run idempotent
//   `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` in one batch.
//   A WeakMap remembers that promise per D1 object, so many concurrent
//   requests share ONE bootstrap and it never re-runs on a warm isolate.
//   Same pattern as Bansify Mail (worker/src/db.ts).
//
// NO PRAGMA: remote D1 already enforces `foreign_keys = ON` and rejects PRAGMA
//   with SQLITE_AUTH. The schema below therefore contains none.
//
// ROW MODEL: one row per note (not one JSON blob per vault). That is what
//   makes per-note sync, search, trash and tombstones possible - the same
//   reason Mail stores one row per message. The legacy `vaults` table is kept
//   so the old whole-vault endpoints keep working and old blobs migrate once.
// =============================================================================

import { HttpError } from './http.js';

// ---------------------------------------------------------------------------
// Schema (keep worker/schema.sql in step with this list)
// ---------------------------------------------------------------------------

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS notes_settings (
    username        TEXT PRIMARY KEY,
    sync_enabled    INTEGER NOT NULL DEFAULT 1 CHECK (sync_enabled IN (0, 1)),
    auto_sync       INTEGER NOT NULL DEFAULT 1 CHECK (auto_sync IN (0, 1)),
    retention_days  INTEGER NOT NULL DEFAULT 30,
    quota_bytes     INTEGER NOT NULL DEFAULT 52428800,
    updated_at      TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notes (
    id                  TEXT NOT NULL,
    username            TEXT NOT NULL,
    title               TEXT NOT NULL DEFAULT '',
    category            TEXT NOT NULL DEFAULT 'Product',
    color               TEXT NOT NULL DEFAULT 'surface',
    icon                TEXT NOT NULL DEFAULT 'note',
    pinned              INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    archived            INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    trashed             INTEGER NOT NULL DEFAULT 0 CHECK (trashed IN (0, 1)),
    locked              INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
    checklist_title     TEXT,
    checklist_json      TEXT NOT NULL DEFAULT '[]',
    body                TEXT NOT NULL DEFAULT '',
    callouts_json       TEXT NOT NULL DEFAULT '[]',
    tags_json           TEXT NOT NULL DEFAULT '[]',
    attachments_json    TEXT NOT NULL DEFAULT '[]',
    voice_memos_json    TEXT NOT NULL DEFAULT '[]',
    deleted             INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    updated_at          TEXT NOT NULL,
    created_at          TEXT NOT NULL,
    PRIMARY KEY (username, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notes_user_updated
     ON notes (username, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_notes_user_state
     ON notes (username, trashed, archived, pinned, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_notes_user_category
     ON notes (username, category, updated_at DESC)`,
  // Legacy whole-vault blob (pre per-note sync). Kept for the compat shim.
  `CREATE TABLE IF NOT EXISTS vaults (
    user        TEXT PRIMARY KEY,
    payload     TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vaults_updated_at ON vaults (updated_at)`,
];

const initializedDbs = new WeakMap();

/**
 * Runs the idempotent schema once per D1 instance (cold-start safe).
 * Statements run one-by-one (not a single batch) so that, in the unlikely
 * event of one failing remotely, the logs show exactly which one - and the
 * rest still apply. Same statements as Mail and as worker/schema.sql.
 */
/**
 * Notes used to be keyed by `id` alone, so two accounts that both started from
 * the demo seed collided on the same ids and one overwrote the other.
 *
 * This upgrade is non-destructive and idempotent:
 *   1. read the stored CREATE TABLE text and look for the composite key
 *   2. build `notes_v2` with PRIMARY KEY (username, id)
 *   3. copy every row with INSERT OR IGNORE
 *   4. compare row counts, and abort without touching the old table on a mismatch
 *   5. drop and rename, then recreate the indexes
 *
 * Take a `wrangler d1 export` backup before running this against production.
 */
const NOTES_COLUMNS = `id, username, title, category, color, icon, pinned, archived, trashed, locked,
    checklist_title, checklist_json, body, callouts_json, tags_json,
    attachments_json, voice_memos_json, deleted, updated_at, created_at`;

const NOTES_INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_notes_user_updated ON notes (username, updated_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_notes_user_state ON notes (username, trashed, archived, pinned, updated_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_notes_user_category ON notes (username, category, updated_at DESC)',
];

async function migrateNotesPrimaryKey(d1) {
  const row = await d1
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notes'")
    .first();
  const stored = typeof row?.sql === 'string' ? row.sql : '';
  if (!stored || /PRIMARY KEY\s*\(\s*username\s*,\s*id\s*\)/i.test(stored)) return;

  await d1.prepare(`CREATE TABLE IF NOT EXISTS notes_v2 (
    id                  TEXT NOT NULL,
    username            TEXT NOT NULL,
    title               TEXT NOT NULL DEFAULT '',
    category            TEXT NOT NULL DEFAULT 'Product',
    color               TEXT NOT NULL DEFAULT 'surface',
    icon                TEXT NOT NULL DEFAULT 'note',
    pinned              INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    archived            INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    trashed             INTEGER NOT NULL DEFAULT 0 CHECK (trashed IN (0, 1)),
    locked              INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
    checklist_title     TEXT,
    checklist_json      TEXT NOT NULL DEFAULT '[]',
    body                TEXT NOT NULL DEFAULT '',
    callouts_json       TEXT NOT NULL DEFAULT '[]',
    tags_json           TEXT NOT NULL DEFAULT '[]',
    attachments_json    TEXT NOT NULL DEFAULT '[]',
    voice_memos_json    TEXT NOT NULL DEFAULT '[]',
    deleted             INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    updated_at          TEXT NOT NULL,
    created_at          TEXT NOT NULL,
    PRIMARY KEY (username, id)
  )`).run();

  await d1.prepare(`INSERT OR IGNORE INTO notes_v2 (${NOTES_COLUMNS}) SELECT ${NOTES_COLUMNS} FROM notes`).run();

  const before = await d1.prepare('SELECT COUNT(*) AS n FROM notes').first();
  const after = await d1.prepare('SELECT COUNT(*) AS n FROM notes_v2').first();
  if (Number(after?.n ?? 0) < Number(before?.n ?? 0)) {
    // Leave the original table untouched: a partial copy is worse than the old key.
    await d1.prepare('DROP TABLE IF EXISTS notes_v2').run();
    throw new HttpError(503, 'db_unavailable', 'Notes upgrade could not copy every row. Nothing was changed.');
  }

  await d1.prepare('DROP TABLE notes').run();
  await d1.prepare('ALTER TABLE notes_v2 RENAME TO notes').run();
  for (const sql of NOTES_INDEXES) await d1.prepare(sql).run();
  console.log('notes_primary_key_migrated', { rows: Number(after?.n ?? 0) });
}

export async function ensureSchema(d1) {
  let pending = initializedDbs.get(d1);
  if (!pending) {
    const created = (async () => {
      for (const sql of SCHEMA_STATEMENTS) {
        try {
          await d1.prepare(sql).run();
        } catch (err) {
          console.error(
            'd1_bootstrap_statement_failed',
            sql.slice(0, 80),
            err instanceof Error ? err.message : String(err),
          );
          throw new HttpError(503, 'db_unavailable', 'Notes database is not ready. Please try again.');
        }
      }
      await migrateNotesPrimaryKey(d1);
    })();
    const wrapped = created.catch((err) => {
      // Do not remember a failure: the next request retries.
      initializedDbs.delete(d1);
      throw err;
    });
    initializedDbs.set(d1, wrapped);
    pending = wrapped;
  }
  await pending;
}

// ---------------------------------------------------------------------------
// Thin D1 wrapper
// ---------------------------------------------------------------------------

export class Db {
  constructor(d1) {
    this.d1 = d1;
  }

  /** Opens (and on first use bootstraps) the D1 database bound as `DB`. */
  static async from(env) {
    if (!env.DB) {
      throw new HttpError(503, 'db_not_configured', 'Cloudflare D1 binding "DB" is missing for this Worker.');
    }
    await ensureSchema(env.DB);
    return new Db(env.DB);
  }

  async all(sql, ...params) {
    try {
      const res = await this.d1.prepare(sql).bind(...params).all();
      return res.results ?? [];
    } catch (err) {
      throw this.fail(sql, err);
    }
  }

  async first(sql, ...params) {
    try {
      return await this.d1.prepare(sql).bind(...params).first();
    } catch (err) {
      throw this.fail(sql, err);
    }
  }

  async run(sql, ...params) {
    try {
      return await this.d1.prepare(sql).bind(...params).run();
    } catch (err) {
      throw this.fail(sql, err);
    }
  }

  async batch(statements) {
    try {
      return await this.d1.batch(statements);
    } catch (err) {
      throw this.fail('batch', err);
    }
  }

  prepare(sql) {
    return this.d1.prepare(sql);
  }

  fail(sql, err) {
    console.error('d1_error', err instanceof Error ? err.message : String(err));
    return new HttpError(503, 'db_unavailable', 'Notes database is not ready. Please try again.');
  }
}
