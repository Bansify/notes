# Sync protocol

Notes are **local-first**. Sync is a two-way reconcile between the device's
`localStorage` vault and the server's D1 rows. It is modelled on Bansify
Browser's `SyncEngine` — push full local state, pull what changed since a
cursor — with Bansify Mail's storage conventions underneath.

---

## The two calls

### `POST /api/sync/push`

```jsonc
{
  "device": { "id": "uuid", "name": "Linux · Notes web", "platform": "web" },
  "notes":  [ /* full Note objects, not diffs */ ],
  "deletedIds": ["note-abc"]   // permanent deletes made on this device
}
```

Response:

```jsonc
{ "ok": true, "pushed": 2, "device": { ... }, "cursor": "2026-12-07T10:00:00.000Z|note-abc" }
```

Rules:

- At most **500** notes **and** 500 `deletedIds` per call, else `413 push_too_large`.
- Neither list populated → `400 nothing_to_push`.
- Each note goes through `validateNote` → `upsertNote` with last-write-wins.
- `pushed` counts *rows actually changed*, not rows sent. A stale note that
  loses the merge is not counted.

### `GET /api/sync/pull?since=<cursor>&limit=200`

Response:

```jsonc
{
  "ok": true,
  "notes": [ /* notes that are not tombstones */ ],
  "deletedIds": ["note-gone"],   // tombstones, separated out
  "cursor": "2026-12-07T10:00:00.000Z|note-gone",
  "hasMore": true
}
```

`limit` is clamped to 1–500. `hasMore` is computed by over-fetching one row.

---

## The cursor — and why it is not a timestamp

**This is the single most important detail in the sync layer.**

A cursor is a `(updated_at, id)` pair, serialised as `"<iso>|<id>"`.

```
2026-12-07T10:00:00.000Z|note-1700000000000
```

### Why it could not stay a bare timestamp

The original implementation was:

```sql
WHERE updated_at > ?            -- cursor = last row's updated_at
ORDER BY updated_at ASC
```

and the next cursor was the last row's `updated_at`. That is subtly wrong
whenever more than one row shares a timestamp — and in this codebase they
routinely do, because a single `nowIso` is written across many ids:

| Operation | Shares one timestamp across |
|---|---|
| `batchNotes` (pin/archive/trash/…) | up to 200 ids |
| `emptyTrash` | every trashed note |
| `DELETE /api/vault` | the whole account |
| `syncPush` tombstones | every id in that push |

With 250 notes at one timestamp and `limit=200`:

```
pull #1 → 200 notes, hasMore=true,  cursor=10:00:00.000Z
pull #2 →   0 notes, hasMore=false, cursor=10:00:00.000Z
                                     ↑ strict > can never advance past the tie
```

The client loops on `hasMore` (up to 20 pages), gets an empty page 2, and exits.
**50 notes never reached any other device.** This was reproduced against the
real schema; see `worker/test/db.test.js` → *"syncPull delivers every note even
when they share one timestamp"*.

### The fix

```sql
WHERE username = ?
  AND (updated_at > ? OR (updated_at = ? AND id > ?))
ORDER BY updated_at ASC, id ASC
```

`(updated_at, id)` is a **total order**, so a page boundary can fall inside a
group of equal timestamps and resume on the other side of it.

### Compatibility

A bare-timestamp cursor is still accepted: `parseCursor` sees no `|` and
treats it as "everything strictly after this time with an empty id". Upgrading a
client therefore does not require flushing its stored cursor.

### Evidence of correctness

| Test | Guarantees |
|---|---|
| `syncPull delivers every note even when they share one timestamp` | 250 notes, page size 200, all 250 seen |
| `syncPull is stable and non-overlapping across pages` | adjacent pages never repeat a note |
| `syncPull accepts a legacy bare-timestamp cursor` | old clients keep working |
| `tombstones are delivered via deletedIds across pagination` | deletes are not lost on page boundaries |

---

## Conflict resolution — last-write-wins

Per note, the newer `updated_at` wins. In SQL:

```sql
ON CONFLICT(username, id) DO UPDATE SET ...
WHERE excluded.updated_at > notes.updated_at
  AND notes.username = excluded.username
```

The losing version is **discarded**. There is no merge, no three-way diff, and
no revision history — consistent with Notes having no history to sync.

### The server decides what "newer" means

`updatedTimestamp` arrives from the client and becomes `updated_at`, which is
both the LWW key and the cursor component. Trusting it outright was a bug with
two failure modes, both reproduced:

**A note freezes itself.** A future-dated write wins every comparison forever, so
no later edit can be stored:

```
future edit stored at 2030-01-01
today's real edit applied? 0 | row still: 'future edit'
```

**The account cursor is poisoned.** Because the push cursor was `MAX(updated_at)`,
one future-dated row hid *everything*:

```
cursor handed to client: 2031-01-01T00:00:00.000Z
pull since cursor returns: []     ← every 2026 note invisible
```

### Three-part fix

1. **`clampTimestamp`** (`worker/src/notes.js`) caps a client stamp at the
   server clock. Only the **future** is clamped — an old timestamp is harmless
   and must be preserved, so importing a months-old backup keeps real dates.
2. **Never go backwards.** `upsertNote` takes
   `max(clampedStamp, existingRowTime)`, so a device whose clock was rolled back
   still advances instead of being permanently unable to edit.
3. **The cursor cannot be poisoned.** `syncPush` caps the returned cursor at the
   server clock and drops the id tie-break when it does, so the client resumes
   from *now* rather than past notes it has never seen. A row already stored at
   2031 heals on the next push.

| Test | Guarantees |
|---|---|
| `clampTimestamp bounds a future clock…` | future stamp → server clock |
| `clampTimestamp keeps legitimate offline edits…` | yesterday's edit survives; garbage → now |
| `a note written with a future clock cannot freeze itself` | the next edit wins |
| `one future-dated note cannot hide later notes from the cursor` | cursor never echoes 2031 |

---

## Tombstones

Deletes are two-stage, like Mail's Trash:

| Action | Effect | Syncs as |
|---|---|---|
| First delete | `trashed = 1` | a normal note with `trashed: true` |
| Second delete | `deleted = 1` | a tombstone: appears in `deletedIds` |
| Empty Trash | every trashed row → `deleted = 1` | tombstones |
| Restore | `trashed = 0` | a normal note again |

A tombstone is a **row**, so it syncs like any other. It is removed only by
`purgeTombstones` once it is older than the user's retention window
(7/30/90 days).

> **Limit worth knowing:** a device offline for longer than the retention window
> can resurrect a note, because the tombstone is gone by the time it pulls. The
> window is the user's choice in Settings; the trade-off is deliberate.

## The client loop

`src/services/sync.ts` → `syncNow()`:

1. Read the tombstone queue `bansify_notes_pending_v1` **without draining it**.
2. Filter out untouched demo seeds (`isUnmodifiedSeedNote`) — they never upload.
3. If anything is pushable, `syncPush`. A fresh device with only seeds and no
   tombstones skips the call rather than earning a `400`.
4. Pull in a loop up to 20 pages, accumulating notes and tombstones.
5. Persist the cursor.
6. Clear the tombstone queue — **only after** the push succeeded, so a failed
   sync never loses a pending delete.
7. `planMerge` and hand the plan back to `App.tsx`, which applies it.

`planMerge` is pure and unit-tested. It upserts remote notes strictly newer than
local, and deletes local notes named in `deletedIds`.

---

## Sequence: one edit on a phone

```
Phone                           Worker                        D1
  │ edit note in localStorage
  │ (debounced ~1.5s, auto-sync on)
  ├─ POST /api/sync/push ───────►│
  │                              ├─ validateNote → clamp timestamp
  │                              ├─ upsertNote (LWW, quota check)
  │                              ├──────────────────────────────►│
  │◄── { pushed, cursor } ───────┤                               │
  │                                                            │
  ├─ GET /api/sync/pull?since=..►│                               │
  │                              ├──────────────────────────────►│
  │◄── { notes[], deletedIds[],  │                               │
  │      cursor, hasMore } ──────┤                               │
  │ apply planMerge → setNotes
```

A second device signed into the same account does the same on its own timer and
converges. There is no push channel; the other device learns of the change on
its next sync.
