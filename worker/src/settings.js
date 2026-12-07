// =============================================================================
// Per-user Notes settings (sync prefs + retention + quota).
//
// Browser-style granular sync preferences live here: sync on/off, auto-sync,
// how long Trash/tombstones are kept, and the fair-use quota. Mail keeps the
// same shape in `mail_settings`; Notes mirrors it so the Account sheet feels
// identical across apps.
// =============================================================================

import { HttpError } from './http.js';

export const RETENTION_OPTIONS = [7, 30, 90];

export async function getSettings(db, username) {
  const row = await db.first(
    'SELECT username, sync_enabled, auto_sync, retention_days, quota_bytes, updated_at FROM notes_settings WHERE username = ?',
    username,
  );
  if (!row) {
    return {
      username,
      syncEnabled: true,
      autoSync: true,
      retentionDays: 30,
      quotaBytes: 50 * 1024 * 1024,
      updatedAt: null,
    };
  }
  return {
    username: row.username,
    syncEnabled: row.sync_enabled === 1,
    autoSync: row.auto_sync === 1,
    retentionDays: RETENTION_OPTIONS.includes(Number(row.retention_days)) ? Number(row.retention_days) : 30,
    quotaBytes: Number(row.quota_bytes) || 50 * 1024 * 1024,
    updatedAt: row.updated_at,
  };
}

export async function updateSettings(db, username, patch) {
  const current = await getSettings(db, username);
  const next = { ...current };

  if (typeof patch.syncEnabled === 'boolean') next.syncEnabled = patch.syncEnabled;
  if (typeof patch.autoSync === 'boolean') next.autoSync = patch.autoSync;
  if (patch.retentionDays !== undefined) {
    const days = Number(patch.retentionDays);
    if (!RETENTION_OPTIONS.includes(days)) {
      throw new HttpError(400, 'invalid_retention', 'Retention must be 7, 30 or 90 days.');
    }
    next.retentionDays = days;
  }

  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO notes_settings (username, sync_enabled, auto_sync, retention_days, quota_bytes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(username) DO UPDATE SET
       sync_enabled = excluded.sync_enabled, auto_sync = excluded.auto_sync,
       retention_days = excluded.retention_days, updated_at = excluded.updated_at`,
    username,
    next.syncEnabled ? 1 : 0,
    next.autoSync ? 1 : 0,
    next.retentionDays,
    next.quotaBytes,
    nowIso,
  );
  return { ...next, updatedAt: nowIso };
}
