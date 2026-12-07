# Testing

## Running

```bash
npm run test:worker     # node --test worker/test/*.test.js   (42 tests)
npm run lint            # tsc --noEmit
npm run build           # vite build
```

All three are green on branch `arena/7c88eb06-notes`. Node 22+ is required —
the DB tests use the built-in `node:sqlite`.

---

## What the suites cover

| File | Tests | Scope |
|---|---|---|
| `worker/test/notes.test.js` | 5 | `validateNote` normalisation, caps, fallbacks; `rowToNote` |
| `worker/test/sync.test.js` | 4 | `planMerge` LWW and tombstone behaviour |
| `worker/test/http.test.js` | 3 | CSRF origin/content-type guard; CORS reflection |
| `worker/test/config.test.js` | 3 | config defaults, `configStatus` booleans |
| `worker/test/authuser.test.js` | 5 | selector normalisation |
| `worker/test/session.test.js` | 7 | 401-vs-503 rule, cookie forwarding, no-credentials |
| **`worker/test/db.test.js`** | **15** | **real SQL against the real schema** |

`db.test.js` is new. It runs `worker/schema.sql` in `node:sqlite` behind a thin
D1-shaped adapter, so it executes the **actual SQL** from `notes.js` and
`sync.js`, not a mock.

### Why it was added

The original 27 tests were all pure functions. Nothing ever executed a query,
so three data-corrupting bugs shipped green — a cross-account overwrite, a
pagination bug that dropped notes, and a timestamp bug that could hide an entire
account from sync. Every one of them is a few lines of SQL away from being
caught.

| Test | Bug it locks down |
|---|---|
| `two accounts may hold the same note id…` | cross-tenant overwrite |
| `a write can never claim a row owned by another account` | tenant takeover |
| `syncPull delivers every note… share one timestamp` | 250 notes, 50 never synced |
| `syncPull is stable and non-overlapping across pages` | duplicate delivery |
| `syncPull accepts a legacy bare-timestamp cursor` | upgrade compatibility |
| `tombstones are delivered via deletedIds…` | deletes lost at a page boundary |
| `clampTimestamp bounds a future clock…` | frozen note |
| `clampTimestamp keeps legitimate offline edits…` | over-eager clamping |
| `a note written with a future clock cannot freeze itself` | self-freeze |
| `one future-dated note cannot hide later notes…` | poisoned account cursor |
| `upsertNote rejects a write that exceeds the quota` | quota was decorative |
| `upsertNote still allows edits… already at quota` | over-quota lockout |
| `upsertNote rejects a note that would grow… past the cap` | growth bypass |
| `countNotes.bytes counts UTF-8 bytes…` | char-vs-byte under-reporting |
| `migrateTenantKey rebuilds a legacy id-keyed table…` | upgrade data loss |

---

## Schema drift

Two sources of truth exist:

- **production:** `SCHEMA_STATEMENTS` in `worker/src/db.js` (what
  `ensureSchema` runs);
- **tests and fresh databases:** `worker/schema.sql`.

They must stay in step. This is itself a hazard — a change to one without the
other means the tests validate a schema production does not use, which is exactly
how a `PRIMARY KEY` fix could pass tests and never reach the database.

**Rule:** change both in the same commit. A cheap guard worth adding is a test
that asserts the column sets derived from `SCHEMA_STATEMENTS` and from
`schema.sql` are equal; it is listed as follow-up work rather than done, because
it needs `ensureSchema` refactored to accept an injected D1 handle.

---

## What is still not covered

Honest list, in rough priority order:

1. **No HTTP-level integration test.** Route dispatch, status codes and JSON
   shapes are exercised manually (`/health`, session, create, list, meta, push,
   pull, trash, tombstone, 404) but not asserted in the suite. The Worker module
   is a plain default export, so this is straightforward to add.
2. **`resolveSession` against a fake Accounts.** The 401/503 rule is tested at
   the helper level; there is no test that drives a `Request` through it with a
   stubbed `fetch` for each upstream status.
3. **The frontend has no tests at all.** No component, hook or sync-engine test.
   `planMerge` is covered server-side; `syncNow`'s queue handling, the
   `storageError` path and the attachment caps are not.
4. **No e2e test of the OAuth flow.** PKCE is not exercised end to end.
5. **No load or concurrency test.** The `WeakMap` bootstrap sharing is reasoned
   about in a comment, not proven.
6. **`purgeTombstones` retention timing** is not tested.

A practical next step is (1) plus (2), because both sit between the tested
units and the untested wiring — the exact band where all three original bugs
lived.

---

## Manual smoke check

The scratch script used during review, worth keeping: boot the real Worker module
against an in-memory D1 shim and drive the routes.

```
health       200
session      200 pawan
create       201 smoke-1
list         200 1
meta quota   200 {"usedBytes":15,"quotaBytes":52428800,...}
push         200 pushes: 1 cursor: 2026-12-07T12:49:22.840Z|smoke-2
pull         200 notes: 2 hasMore: false
trash        200 {"trashed":true}
tombstone    200 {"deleted":true}
bad route    404
```

Note the cursor shape — `"<iso>|<id>"`, the fix from [SYNC.md](SYNC.md).
