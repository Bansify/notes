# Architecture

## Shape of the system

```
┌─────────────────────────────────────────────────────────────────────┐
│  Browser                                                            │
│                                                                     │
│  React 19 + TypeScript (src/)                                       │
│    App.tsx              workspace, session boot, debounced sync     │
│    NoteEditor.tsx       rich editor, checklists, image attachments  │
│    services/sync.ts     two-way sync engine (push full, pull delta) │
│    services/notesApi.ts Worker client with same-origin fallback     │
│    services/oauth.ts    PKCE S256 sign-in, refresh, revoke          │
│                                                                     │
│  localStorage 'bansify_notes_vault_v1'  ← the vault, always present │
│  localStorage 'bansify_notes_sync_cursor_v1'  ← "<iso>|<id>"        │
│  localStorage 'bansify_notes_pending_v1'      ← tombstone queue     │
└───────────────┬─────────────────────────────────────────────────────┘
                │ same-origin /api  (Vite proxy in dev, Pages route in prod)
                │ falls back once to https://api.notes.bansify.com/api
┌───────────────▼─────────────────────────────────────────────────────┐
│  Notes Worker (worker/src/)  — Cloudflare Workers                   │
│    index.js    router, 21 endpoints, retention scheduling           │
│    session.js  Accounts resolution: cookie or OAuth bearer          │
│    authuser.js per-tab account selector (0–5, slot letter, name)    │
│    notes.js    validation, LWW upsert, two-stage trash, quota       │
│    sync.js     push/pull protocol + pure planMerge                  │
│    settings.js sync prefs, retention window, quota                  │
│    db.js       D1 wrapper, idempotent bootstrap, tenant migration    │
│    http.js     CORS, CSRF guard, capped JSON reader                 │
│    config.js   env → config, booleans only, never values            │
└───────────────┬──────────────────────────┬──────────────────────────┘
                │                          │
        ┌───────▼────────┐        ┌────────▼─────────┐
        │ D1 `notes`     │        │ KV `VAULT`       │
        │ notes          │        │ 60s bearer       │
        │ notes_settings │        │ verification     │
        │ vaults (legacy)│        │ cache only       │
        └────────────────┘        └──────────────────┘

                │ HTTPS (server-to-server)
        ┌───────▼──────────────────────────────────┐
        │ Bansify Accounts                          │
        │  GET /api/auth/me        (cookie path)    │
        │  GET /oauth/userinfo     (bearer path)    │
        └───────────────────────────────────────────┘
```

## Why this shape

### Local-first, not cloud-first
The vault is in `localStorage` and every read path works offline. The Worker is
a **sync peer**, not the primary store. This is what lets the app open instantly
on a train with no signal, and it is why `App.tsx` owns note state while
`sync.ts` is a pure function over snapshots.

The cost is real and documented: `localStorage` is ~5 MB per origin, shared with
the base64 image attachments. See [SECURITY.md](SECURITY.md#localstorage-limits).

### One Worker, D1 native
Mail established the pattern: Cloudflare Workers for compute, D1 (SQLite) for
storage, no Supabase, no PostgREST, no ORM. Notes reuses it exactly, so
operating one app means operating all of them. `worker/src/db.js` explains this
at length and it is worth keeping that comment.

### The schema bootstraps itself
`ensureSchema()` runs idempotent `CREATE ... IF NOT EXISTS` statements once per
D1 instance, memoised in a `WeakMap` so concurrent requests share one promise.
A fresh deploy needs no manual SQL step. `worker/schema.sql` is the human-readable
reference and must be kept in step — see [TESTING.md](TESTING.md#schema-drift),
because the tests load the `.sql` file while production uses the in-code list.

### Identity is delegated, always
Notes never stores a password, never mints a session, and never holds a secret.
Every request is resolved against Bansify Accounts. Full detail in
[AUTH.md](AUTH.md).

## The request lifecycle

```
Request
  │
  ├─ OPTIONS           → 204 + CORS
  ├─ / or /health      → public: D1 probe + config BOOLEANS only
  │
  └─ /api/*
       │
       ├─ readConfig(env)      env → config, defaults, no throwing
       ├─ requireSession()     → 401 (signed out) | 503 (Accounts broken)
       │    └─ dev bypass when ENVIRONMENT=development + DEV_AUTH_USERNAME
       ├─ assertSafeWrite()    writes only: Origin allow-list + JSON type
       ├─ handler              D1 work, always scoped by session.username
       ├─ retention            only after tombstones change, or once/day
       └─ withCors + rotated Accounts Set-Cookie → browser
```

Two things in that flow are load-bearing and easy to break:

**`readConfig` never throws.** A missing environment variable falls back to a
production default instead of failing the boot, so a half-configured deploy
serves `/health` with `configured.authHubUrl: false` rather than a blank 500.

**The session is resolved before the handler, never inside it.** Every query is
scoped to `session.username`, which the browser cannot influence. The per-tab
selector (`X-Gothwad-Authuser`) chooses *which* of the user's accounts, never
*whose* account.

## File-by-file map

| File | Lines | Responsibility |
|---|---|---|
| `src/App.tsx` | ~1290 | Workspace shell, session boot, debounced sync, import/export, offline + storage banners |
| `src/components/NoteEditor.tsx` | ~985 | Rich editor, checklists, attachments (size-capped), Markdown export |
| `src/components/AccountModal.tsx` | ~440 | SSO sign-in/out, sync prefs, quota, retention, import/export |
| `src/components/NoteCard.tsx` | ~224 | Bento card, pin/archive/trash affordances |
| `src/components/VoiceRecorderModal.tsx` | ~227 | Speech-transcript memos (text, not audio) |
| `src/types.ts` | ~474 | Note types + demo seed content that never uploads |
| `src/services/sync.ts` | ~230 | Push full state, pull since cursor, `planMerge`, cursor + tombstone queue |
| `src/services/notesApi.ts` | ~426 | Worker client, runtime same-origin→custom-domain fallback |
| `src/services/oauth.ts` | ~235 | PKCE S256, token storage, refresh, revoke |
| `worker/src/index.js` | ~430 | Router and all 21 endpoints |
| `worker/src/session.js` | ~302 | Accounts resolution, cookie forwarding, 401/503 rule |
| `worker/src/notes.js` | ~330 | Validation, clamping, LWW upsert, quota, trash, purge |
| `worker/src/db.js` | ~260 | D1 wrapper, bootstrap, tenant-key migration |
| `worker/src/sync.js` | ~150 | push/pull, cursor parsing, `planMerge` |

## Known architectural limits

These are deliberate, not bugs. They are listed so nobody "fixes" them by
accident:

- **No real-time collaboration.** Sync is poll/push on a debounce, not a
  WebSocket. Two devices editing the same note converge on last-write-wins.
- **Conflicts lose work.** LWW keeps one version; the loser is discarded, not
  merged or retained. Acceptable for a personal notes app, not for shared docs.
- **No server-side history.** The origin-only notes model has no revisions to
  sync. This is stated in `sync.js` and is a product decision.
- **Tombstones expire.** After the retention window (7/30/90 days) a deleted
  note's tombstone is purged, so a device that has been offline longer than that
  can resurrect a note. See [SYNC.md](SYNC.md#tombstones).
- **History is global.** `bansify_notes_sync_cursor_v1` and the vault key are
  not per-account. Switching accounts in one tab reuses the same cursor. Notes
  filters by username server-side so data does not leak, but the cursor can
  cause a redundant re-pull. Flagged in
  [ecosystem/OPEN-QUESTIONS.md](ecosystem/OPEN-QUESTIONS.md).
