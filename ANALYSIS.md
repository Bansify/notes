# Bansify Notes — Repository Analysis

**Branch:** `arena/7c88eb06-notes` · **Base:** `81eacc8` (main) · **Date:** 2026-12-07
**Size:** 48 files · 6,745 LOC (4,894 frontend / 2,047 Worker) · no commits on this branch yet

---

## Verdict

This is a **well-built, unusually well-documented** local-first notes app. The architecture is
coherent and deliberately chosen: React 19 + Vite 8 + Tailwind 4 on Cloudflare Pages, a single
Cloudflare Worker with D1 for storage, Bansify Accounts for identity (no passwords in-repo), and
a Browser-style push/pull sync engine. Comments explain *why*, not *what* — rare and valuable.

**The toolchain is healthy:** `npm run build` ✓, `tsc --noEmit` ✓, `npm run test:worker` 27/27 ✓.

**But the test suite only covers pure functions, and the storage layer has critical bugs.** I
reproduced two of them against the repo's own `worker/schema.sql` using `node:sqlite`. The README's
architecture claims are accurate; the *data-integrity* claims are not.

---

## Critical findings

### 1. Cross-tenant note overwrite (authorization bypass)

`notes` is keyed by `id` alone, but `username` is just a column. The upsert conflicts on `id`
with **no tenant guard**:

- `worker/src/db.js:43` — `id TEXT PRIMARY KEY` (no `(username, id)` composite key)
- `worker/schema.sql:21` — same
- `worker/src/notes.js:163-172` — `ON CONFLICT(id) DO UPDATE SET ... username` is never in the `WHERE`

Note IDs are generated **client-side from a millisecond clock** (`src/App.tsx:603` and `:664`:
`id: \`note-${Date.now()}\``), so collisions across accounts are plausible — and trivial for any
user to force, since the ID arrives in the request body.

Proof (real schema, real `INSERT` statement from `notes.js`):

```
user A insert (alice, ts 10:00:00): changes=1
user B insert (bob,   ts 10:00:01): changes=1   <-- update, not insert
rows in table: [{ id: 'note-1700000000000', username: 'alice', title: 'BOB NOTE' }]
alice reads:    BOB NOTE        <-- Bob's content under Alice's account
bob reads:      (empty)         <-- and Bob cannot even see his own note
```

Impact: one user's content overwrites another's; ownership silently transfers; the second
writer gets `200 ok` followed by a `404` on the read-back.

**Fix:** `PRIMARY KEY (username, id)` (or at minimum add `AND notes.username = excluded.username`
to the conflict target), and let the server mint IDs (`crypto.randomUUID()`).

---

### 2. Sync pull silently drops notes that share a timestamp

`syncPull` uses `updated_at > cursor` where the cursor is the **last row's** `updated_at`:

- `worker/src/sync.js:88-107`

`batchNotes` fans out one `nowIso` across up to 200 ids (`worker/src/notes.js`, `batchNotes`), and
`purgeTombstones`/`emptyTrash`/bulk `push` do the same. Ties are normal, not exotic.

Proof — 250 notes sharing one `updated_at`, pulled at `limit=200`:

```
pull#1: got 200, hasMore=true,  cursor=2026-12-07T10:00:00.000Z
pull#2: got 0,   hasMore=false, cursor=2026-12-07T10:00:00.000Z
Notes in DB: 250 | ever pulled: 200 | NEVER SYNCED: 50
```

The client does loop on `hasMore` (`src/services/sync.ts:170-177`, up to 20 pages), but the cursor
never advances past the tie, so page 2 returns empty and the loop exits. Those 50 notes never
reach any other device — permanently.

**Fix:** tie-break the cursor on `(updated_at, id)` — i.e. `WHERE updated_at > ? OR (updated_at = ?
AND id > ?)` — and return a composite cursor.

---

### 3. The client clock is the last-write-wins authority

`validateNote` accepts any positive `updatedTimestamp` (`worker/src/notes.js:90-93`) and the row is
written at that time. Two consequences, both reproduced:

**a. One skewed device freezes a note.** A note written with a 2030 timestamp can never be edited
again by anyone on a correct clock — `WHERE excluded.updated_at > notes.updated_at` is false:

```
future edit stored at 2030-01-01
today's real edit applied? 0 | row still: 'future edit'
```

**b. It poisons the account-wide cursor.** The pull cursor is `MAX(updated_at)` for the user
(`worker/src/sync.js:71-74`), so a single future-dated note makes *every* subsequent note
invisible to that account:

```
cursor handed to client: 2031-01-01T00:00:00.000Z
pull since cursor returns: []   (normal 2026 notes invisible to sync)
```

This is self-inflicted, not hypothetical — a laptop with a wrong clock triggers it, and the app
has no repair path. **Fix:** clamp accepted timestamps to `now ± small skew` server-side; keep the
client timestamp only as a tie-breaker.

---

## Moderate findings

### 4. Quota is cosmetic
`quotaBytes` is computed and returned (`worker/src/index.js:116-119`, `:230-233`) but **never
enforced** — grep for `quotaBytes` outside settings/serialisation returns nothing. Nothing checks
usage before an insert, so the 50 MB "fair-use quota" in the README is a label. Also,
`countNotes` sums `LENGTH()` over text columns, which counts *characters*, not bytes, so the
reported figure is wrong for non-ASCII content.

### 5. Images are unbounded in a 5 MB `localStorage` vault
Attachments are inlined as base64 data URLs (`src/components/NoteEditor.tsx:253-268`) — a 5 MB
photo becomes ~6.7 MB of string. The whole vault is serialised to one `localStorage` key on every
change (`src/App.tsx:139-143`) inside a `try { } catch { /* ignore quota errors */ }`. So the
first large image silently exceeds the ~5 MB origin limit, the write is dropped, and **no error
surfaces** — the user keeps editing and loses everything on reload. There is no size check on the
file input and no `QuotaExceededError` handling.

### 6. Tests cover pure functions only
27 tests for `validateNote`, `rowToNote`, `planMerge`, config, authuser, CSRF. **Zero** tests touch
a database: `upsertNote`, `syncPush`, `syncPull`, `deleteNote`, `restoreNote`, `batchNotes`,
`purgeTombstones` are all untested. Findings 1–3 are exactly the class of bug an in-memory
`node:sqlite` test would catch in a few lines — the schema is pure SQLite, so there is no
infrastructure excuse.

---

## Minor findings

| # | Issue | Location |
|---|---|---|
| 7 | **Seven unused dependencies.** `@google/genai`, `express`, `dotenv`, `lucide-react`, `motion`, `autoprefixer`, `esbuild` are never imported by any source file. The README still advertises "`lucide-react` icons … `motion` transitions". | `package.json` |
| 8 | Leftover AI Studio starter pages, unreferenced but shipped in every build. | `public/assets/aistudio/*.html` |
| 9 | No test for `resolveSession`'s core 401-vs-503 rule with a real Worker request (the rule most likely to cause redirect loops). Covered only via unit-level helpers. | `worker/test/session.test.js` |
| 10 | `purgeTombstones` runs on *every* non-GET request, re-resolving the session and re-reading settings — 2–3 extra D1/Accounts round-trips per write. | `worker/src/index.js:341-355` |
| 11 | Errors from the vault write are swallowed with an empty `catch`, so quota failure is invisible in production. | `src/App.tsx:139-143` |
| 12 | `GET /api/vault` loads the **entire** account (no cap) into memory to satisfy the legacy shim. | `worker/src/index.js:~300` |

---

## What's genuinely good

- **Identity handling is careful and correct in shape.** "401 means *only* signed out, everything
  else is a 503 with its own code" (`worker/src/session.js:24-28`) is the right rule, and it is
  actually implemented. Same for the per-tab `authuser` selector and its strict validation.
- **CSRF guard is sound.** `assertSafeWrite` requires an allow-listed `Origin` for cookie writes,
  exempts Bearer callers, and rejects non-JSON content types — with tests.
- **Secrets hygiene is real.** `wrangler.toml` carries bindings only; `.dev.vars` is git-ignored and
  gated on `ENVIRONMENT=development`; `/health` reports booleans, never values.
- **Auto-bootstrapping schema** is idempotent and shares one promise per D1 instance.
- **Documentation** is the best part of this repo — the README matches the code in almost every
  claim I checked, and comments explain trade-offs rather than restating the line.

---

## Recommended order of work

1. **Fix the tenant key** (`PRIMARY KEY (username, id)` + server-minted IDs) and add a migration;
   check existing rows for collisions first.
2. **Fix the sync cursor** to `(updated_at, id)` and add a pagination test with tied timestamps.
3. **Clamp client timestamps** server-side; add a repair path for already-poisoned cursors
   (clamp `MAX(updated_at)` to now when computing the cursor).
4. **Add DB-backed tests** with `node:sqlite` over `worker/schema.sql` — the three bugs above
   become regression tests.
5. **Enforce quota** on write, and reject oversized attachments client-side before they reach
   `localStorage`.
6. Clean up: drop the seven unused deps, delete `public/assets/aistudio/`, stop swallowing the
   `localStorage` write error.
