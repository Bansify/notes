-- Bansify Notes — D1 schema (database: notes)
-- Applied 2026-12-07.

CREATE TABLE IF NOT EXISTS vaults (
  user TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vaults_updated_at ON vaults(updated_at);
