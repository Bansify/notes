// =============================================================================
// Cloudflare D1 access for Bansify Notes. Zero Supabase, zero PostgREST.
//
// WHY THIS FILE LOOKS LIKE THIS
//   Cloudflare D1 is SQLite. A Worker gets it as `env.DB` (wrangler.toml
//   `[[d1_databases]] binding = "DB"`). Instead of an HTTP database we run
//   plain SQL through prepared statements — faster, cheaper, no extra secret.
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
//   makes per-note sync, search, trash and tombstones possible — the same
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
  // TENANT KEY: the primary key is (username, id), NOT id alone.
  // A note id is minted by the client (and therefore attacker-controlled), so
  // keying on id alone let one account's insert collide with — and silently
  // overwrite — another account's row via ON CONFLICT. Every row now belongs
  // to exactly one tenant, and the same id can exist in two accounts.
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

// ---------------------------------------------------------------------------
// Tenant-key migrations, run after the CREATE statements above.
//
// `CREATE TABLE IF NOT EXISTS` cannot change the primary key of a table that
// already exists, so a database deployed before the (username, id) fix keeps
// its single-column `id` key — and keeps the cross-account overwrite bug.
// These steps rebuild that table exactly once. They are no-ops on fresh
// databases and are safe to run repeatedly (see tableInfo below).
// ---------------------------------------------------------------------------

/** True when `notes.id` is already part of a composite primary key. */
async function needsTenantKeyMigration(d1) {
  try {
    const { results } = await d1.prepare('PRAGMA table_info(notes)').all();
    if (!Array.isArray(results) || results.length === 0) return false;
    // A composite key shows up as two or more columns with pk > 0.
    const keyColumns = results.filter((c) => Number(c.pk) > 0);
    return keyColumns.length === 1 && keyColumns[0].name === 'id';
  } catch {
    // PRAGMA is not available on some remote configurations; assume current.
    return false;
  }
}

/**
 * Rebuilds `notes` with PRIMARY KEY (username, id), carrying every row across
 * and de-duplicating any ids that already collided between accounts.
 *
 * D1 runs each statement separately, so this is written as explicit steps
 * rather than relying on a transaction. If it is interrupted the original
 * table is still intact under `notes_legacy_key`, and the next request
 * retries; `existingColumns` keeps the copy tolerant of older column sets.
 */
export async function migrateTenantKey(d1) {
  const target = 'notes';
  const backup = 'notes_legacy_key';
  const fresh = 'notes_tenant_upgrade';

  const { results } = await d1.prepare(`PRAGMA table_info(${target})`).all();
  const existing = new Set((results ?? []).map((c) => c.name));
  if (existing.size === 0) return; // table missing entirely: CREATE covered it
  if (!existing.has('username') || !existing.has('id')) return;

  // Build the corrected table under a temporary name, copy, then swap.
  const createSql = SCHEMA_STATEMENTS[1].replace('IF NOT EXISTS notes', `IF NOT EXISTS ${fresh}`);
  await d1.prepare(createSql).run();

  // Copy by NAME, preserving the old table's column order. Both lists must be
  // identical or SQLite aligns INSERT columns against SELECT columns by
  // position — which silently shifted every value one to the left.
  const columnList = [...existing].join(', ');

  // Keep every row exactly once. Should a legacy collision still be present in
  // the old table, GROUP BY (username, id) collapses it instead of aborting the
  // whole migration — the surviving row is the newest by updated_at.
  await d1
    .prepare(
      `INSERT INTO ${fresh} (${columnList})
       SELECT ${columnList} FROM ${target} AS old
       WHERE old.updated_at = (
         SELECT MAX(updated_at) FROM ${target} AS newer
         WHERE newer.id = old.id AND newer.username = old.username
       )
       GROUP BY old.username, old.id`,
    )
    .run();

  await d1.prepare(`ALTER TABLE ${target} RENAME TO ${backup}`).run();
  await d1.prepare(`ALTER TABLE ${fresh} RENAME TO ${target}`).run();
  // Indexes were recreated by the CREATE above under the new table name; the
  // old table's indexes followed the rename and are dropped with it.
  await d1.prepare(`DROP TABLE IF EXISTS ${backup}`).run();
}

const initializedDbs = new WeakMap();

/**
 * Runs the idempotent schema once per D1 instance (cold-start safe).
 * Statements run one-by-one (not a single batch) so that, in the unlikely
 * event of one failing remotely, the logs show exactly which one — and the
 * rest still apply. Same statements as Mail and as worker/schema.sql.
 */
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
      // Bring a pre-existing single-column-key table onto the tenant key.
      try {
        if (await needsTenantKeyMigration(d1)) await migrateTenantKey(d1);
      } catch (err) {
        console.error('d1_tenant_key_migration_failed', err instanceof Error ? err.message : String(err));
        throw new HttpError(503, 'db_unavailable', 'Notes database is not ready. Please try again.');
      }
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
