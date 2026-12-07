-- Bansify Notes — D1 schema (database: notes)
-- The Worker bootstraps this automatically on first request (idempotent
-- CREATE TABLE IF NOT EXISTS in worker/src/db.js), so a brand-new empty D1
-- database works with zero manual SQL. This file is the human-readable copy;
-- keep it in step with SCHEMA_STATEMENTS in worker/src/db.js.
--
-- One row per note (not one JSON blob per vault), so per-note sync, search,
-- trash and tombstones work — the same reason Mail stores one row per message.
-- The legacy `vaults` table is kept for the whole-vault compat shim.

CREATE TABLE IF NOT EXISTS notes_settings (
  username        TEXT PRIMARY KEY,
  sync_enabled    INTEGER NOT NULL DEFAULT 1 CHECK (sync_enabled IN (0, 1)),
  auto_sync       INTEGER NOT NULL DEFAULT 1 CHECK (auto_sync IN (0, 1)),
  retention_days  INTEGER NOT NULL DEFAULT 30,
  quota_bytes     INTEGER NOT NULL DEFAULT 52428800,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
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
  -- Tenant key: the note id is client-supplied, so it cannot be unique on its
  -- own. With `id` alone as the key, ON CONFLICT(id) let one account's write
  -- land on — and overwrite — another account's row.
  PRIMARY KEY (username, id)
);

CREATE INDEX IF NOT EXISTS idx_notes_user_updated
  ON notes (username, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_user_state
  ON notes (username, trashed, archived, pinned, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_user_category
  ON notes (username, category, updated_at DESC);

-- Legacy whole-vault blob (pre per-note sync). Kept for the compat shim.
CREATE TABLE IF NOT EXISTS vaults (
  user        TEXT PRIMARY KEY,
  payload     TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vaults_updated_at ON vaults (updated_at);
