# Data model

Three tables in D1 (database `notes`, binding `DB`). One row per note — not one
JSON blob per vault — which is what makes per-note sync, search, trash and
tombstones possible at all.

The schema bootstrap lives in `worker/src/db.js` (`SCHEMA_STATEMENTS`) and is
mirrored in `worker/schema.sql`. Both must change together.

---

## `notes`

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT NOT NULL | **Client-supplied.** Unique only *within* a username |
| `username` | TEXT NOT NULL | Owning account, from the verified session only |
| `title` | TEXT | capped 500 chars |
| `category` | TEXT | one of `Product Design Personal Dev Reading Travel` |
| `color` | TEXT | one of `peach purple mint blue rose cyan surface` |
| `icon` | TEXT | free-form, capped 64 |
| `pinned` / `archived` / `trashed` / `locked` / `deleted` | INTEGER 0/1 | all `CHECK (x IN (0,1))` |
| `checklist_title` | TEXT NULL | |
| `checklist_json` / `callouts_json` / `tags_json` / `attachments_json` / `voice_memos_json` | TEXT | JSON arrays, default `'[]'` |
| `body` | TEXT | capped 200 000 chars |
| `updated_at` | TEXT | ISO 8601. **LWW key + cursor component** |
| `created_at` | TEXT | ISO 8601 |
| | | **`PRIMARY KEY (username, id)`** |

### The tenant key (this was a security bug)

The primary key used to be `id` alone:

```sql
id TEXT PRIMARY KEY,          -- ← wrong
username TEXT NOT NULL,
```

Because `id` is generated on the client and arrives in the request body, the
`ON CONFLICT(id) DO UPDATE` arm had **no tenant guard**. One account's insert
could land on another account's row:

```
alice inserts note-1700000000000  → changes=1, row exists
bob   inserts note-1700000000000  → changes=1  ← an UPDATE, not an INSERT
      row: { id: note-1700000000000, username: 'alice', title: 'BOB NOTE' }
alice reads: BOB NOTE
bob   reads: (empty)      ← and bob gets a 200 then a 404
```

Alice's content is gone and her note now reads as Bob's. Reproduced against the
real schema in `worker/test/db.test.js`.

The key is now `PRIMARY KEY (username, id)`, the conflict target is
`ON CONFLICT(username, id)`, and the update arm repeats
`AND notes.username = excluded.username` as belt-and-braces.

| Test | Guarantees |
|---|---|
| `two accounts may hold the same note id without touching each other` | both rows survive, each reads its own |
| `a write can never claim a row owned by another account` | a hostile far-future write cannot take over a row |
| `migrateTenantKey rebuilds a legacy id-keyed table…` | deployed databases upgrade without data loss |

### Indexes

```sql
idx_notes_user_updated   (username, updated_at DESC)
idx_notes_user_state     (username, trashed, archived, pinned, updated_at DESC)
idx_notes_user_category  (username, category, updated_at DESC)
```

Every query is `username`-first, matching the tenant key.

---

## `notes_settings`

One row per user, created lazily on first write.

| Column | Default | Meaning |
|---|---|---|
| `username` | — | `PRIMARY KEY` |
| `sync_enabled` | 1 | sync master switch (checked client-side) |
| `auto_sync` | 1 | debounced sync on edit (client-side) |
| `retention_days` | 30 | tombstone window: **7, 30 or 90** only |
| `quota_bytes` | 52 428 800 (50 MB) | fair-use cap, **now enforced** |
| `updated_at` | — | ISO |

`retentionDays` is validated server-side; anything else is `400 invalid_retention`.

### Quota was decorative until 2026-12

`quotaBytes` was computed and returned on `/api/session` and `/api/settings`, but
**no write path ever checked it**. The README advertised a "50 MB fair-use
quota" that did not exist.

It is now enforced in `upsertNote` via an optional `{ quotaBytes }`, wired into
create, patch, sync-push and legacy vault-put:

- the check only runs when the write would **grow** the account, so editing or
  shrinking an over-quota account still works;
- the *previous* size of the row being replaced is subtracted, so a rewrite is
  not double-counted;
- rejection is `413 quota_exceeded` with `{ quotaBytes, usedBytes }`.

### Byte accounting

`countNotes().bytes` used `SUM(LENGTH(...))`. In SQLite, `LENGTH()` on TEXT
counts **characters**, not bytes — so a Hindi or emoji note under-reported
storage by 2–4×. It now measures UTF-8 bytes in JS (`usedBytes`).

| Test | Guarantees |
|---|---|
| `upsertNote rejects a write that exceeds the quota` | nothing is written |
| `upsertNote still allows edits to an account already at quota` | shrinking works |
| `upsertNote rejects a note that would grow an account past the cap` | growth is blocked |
| `countNotes.bytes counts UTF-8 bytes, not characters` | Devanagari counts 3× |

---

## `vaults` (legacy)

```sql
CREATE TABLE IF NOT EXISTS vaults (
  user TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

The pre-per-note whole-vault blob. Kept only so old clients and the
`/api/vault` compat shim keep working. New code must not write to it. `GET
/api/vault` is now capped at 1 000 rows rather than materialising the whole
account in memory.

---

## The in-browser vault

| Key | Shape | Notes |
|---|---|---|
| `bansify_notes_vault_v1` | `Note[]` | the whole vault, rewritten on every change |
| `bansify_notes_sync_cursor_v1` | `"<iso>|<id>"` | sync cursor |
| `bansify_notes_pending_v1` | `string[]` | tombstone queue, capped 500 |
| `bansify_notes_device_v1` | `uuid` | stable device id |
| `bansify_notes_theme_v1` | `"light" \| "dark"` | |
| `bansify_notes_tokens_v1` | `StoredTokens` | OAuth tokens (see [AUTH.md](AUTH.md#token-storage)) |
| `bansify_notes_pkce_v1` | verifier | transient, during sign-in |

### `Note` — the client shape (`src/types.ts`)

```ts
interface Note {
  id: string;
  title: string;
  category: NoteCategory;      // Product | Design | Personal | Dev | Reading | Travel
  color: NoteColor;
  icon: string;
  pinned: boolean;
  archived: boolean;
  trashed: boolean;
  locked: boolean;             // stored, not enforced (see below)
  checklistTitle?: string;
  checklist: ChecklistItem[];
  body: string;
  callouts: CalloutBlock[];
  tags: string[];
  attachments: NoteAttachment[];   // { id, name, dataUrl, caption? }
  voiceMemos: VoiceMemo[];         // { id, durationSec, transcript, timestamp }
  updatedAt: string;           // display string, en-IN locale
  updatedTimestamp: number;    // epoch ms — the sync key
}
```

`rowToNote` / `noteToParams` in `worker/src/notes.js` map this 1:1 onto the row.

### Demo seeds never upload

`src/types.ts` ships `INITIAL_NOTES` so a fresh install is not empty. An
**untouched** seed is filtered out of every push by `isUnmodifiedSeedNote`.
Once edited, it becomes a real note and syncs normally. This is why the sync
engine never manufactures data in a real account.

### `locked` is stored but not enforced

The field round-trips through the schema and the API, but nothing in
`NoteEditor.tsx` or the Worker checks it. It is a placeholder for a future
per-note lock, and should not be presented to users as protection.

---

## localStorage limits

`localStorage` is roughly **5 MB per origin**, and the vault is one key that is
rewritten in full on every edit.

Attachments are stored as **base64 data URLs**, which inflate raw bytes by
~33%. A 5 MB photo therefore needs ~6.7 MB of quota — more than the entire
origin budget.

The failure was silent: the write was wrapped in `try { } catch { }` with the
comment *"ignore quota errors"*, so the app kept accepting edits into a vault
that had stopped persisting. Everything since the last good write vanished on
reload.

Now:

- **uploads are capped** at 1 MB and 6 images per note, rejected before reading
  with a specific message (`NoteEditor.tsx`);
- **write failures are surfaced** in a red banner that takes priority over the
  offline banner, and names the fix (`App.tsx` → `storageError`).

The banner is the important half. Even with caps, quota can be exhausted by many
notes; the user must find out at the moment it happens, not on reload.
