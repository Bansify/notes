# Bansify Notes

An expressive, tactile pastel Bento notes workspace for capturing thoughts, interactive checklists, technical specs and voice notes.

Part of the Bansify ecosystem (Browser, Mail, Drive, Files, Store) — same calm canvas, Plus Jakarta Sans + Inter typography (as in Bansify Browser) and tactile transitions, so switching between apps feels seamless. Notes mirrors Bansify Mail and Bansify Browser end to end: **one Bansify Account unlocks Mail, Browser and Notes with the same sign-in**, and notes sync across every device.

## Documentation

The `docs/` folder is the durable technical record — architecture, the sync
protocol and its cursor format, the data model, the full API, auth, security,
operations and testing, plus a map of the wider Bansify ecosystem and the open
questions across repositories.

**Start at [`docs/README.md`](docs/README.md).** If you only read one thing, read
[`docs/SYNC.md`](docs/SYNC.md) — the cursor and timestamp rules are the two
places where a small change causes silent data loss.

## Status

| Piece | State |
| --- | --- |
| Web app (React + Vite + Tailwind 4) | Done — source in this repo |
| Cloudflare Pages project | Live — `bansifynotes` → https://notes.bansify.com (Git-connected, builds on push to `main`) |
| Cloudflare Worker / API | Live — `notes` → https://api.notes.bansify.com (D1-native, same pattern as Mail) |
| D1 database | `notes` — tables `notes`, `notes_settings`, legacy `vaults`; bound as `DB` |
| Bansify Account SSO (OAuth 2.0 + PKCE, S256) | Live — public client `gothwad-notes`, scope `profile email notes offline_access` |
| Per-note two-way sync (Browser-style) | Done — push/pull with cursor, tombstones, last-write-wins |
| Multi-account per tab (`/u/0`…`/u/5`) | Done — `X-Gothwad-Authuser` / `X-Bansify-Authuser` selector, forwarded to Accounts |
| Two-stage Trash + retention window | Done — 7/30/90 days, per user |
| Legacy whole-vault compat (`/api/vault`) | Done — old clients keep working, mapped onto per-note storage |
| Local-first vault | Done — `localStorage` stays the source of truth, syncs when signed in |
| Tenant-isolated storage | Done — `notes` is keyed `(username, id)`; an id cannot cross accounts |
| Quota enforcement | Done — checked on every growing write, reported in bytes (not characters) |
| PWA (installable) | Done — manifest + service worker (`/api/*` never cached) |

## Stack

- React 19 + TypeScript, Vite 8, Tailwind CSS 4
- Cloudflare Workers (REST API) + Cloudflare D1 (SQLite) — zero Supabase, zero vendor lock-in
- Bansify Accounts for auth (never a Notes-owned password, never a shared secret in the repo)
- Material Symbols icons and CSS transitions (no icon or animation library is
  bundled; the unused `lucide-react` / `motion` dependencies were removed)
- `vite-plugin-pwa` service worker — app shell offline, API always network

## How sync works (Bansify Browser rules)

Notes are **local-first**: the vault lives in `localStorage` (`bansify_notes_vault_v1`) and the app works fully offline. When a Bansify Account is signed in, the sync engine (`src/services/sync.ts`) does exactly what Bansify Browser does:

1. **Push full local state** — `POST /api/sync/push` with `{ device, notes[], deletedIds[] }`. Last-write-wins per note on `updated_at`; a stale push never overwrites a newer server row. Client timestamps are clamped to the server clock on write, so one device with a fast clock cannot freeze a note or capture the account cursor.
2. **Pull changes since cursor** — `GET /api/sync/pull?since=<cursor>`. The cursor is a **`(updated_at, id)` pair** (`"<iso>|<id>"`), not a bare timestamp: many notes routinely share one `updated_at`, and a bare-time cursor made a page boundary skip the whole tie group. Tombstones (`deleted = 1`) arrive as `deletedIds` and remove the note locally. A legacy bare-timestamp cursor is still accepted.
3. **Per-note last-write-wins merge** — `planMerge` keeps the newer `updated_at` per note, deletes locally tombstoned ids, never resurrects a deleted note.
4. **Two-stage Trash** — first delete moves the note to Trash (syncs, restorable), second delete tombstones it (syncs everywhere). Tombstones are purged after the per-user retention window (7/30/90 days).
5. **Demo seeds never upload** — untouched `INITIAL_NOTES` stay on the device; only edited seeds and real notes sync.
6. **Offline** — nothing is lost: edits stay in `localStorage`, the next sync pushes full state. The tombstone queue holds only permanent deletes and is cleared after a successful push.

## How auth works (Bansify Mail rules)

Source of truth for identity is Bansify Accounts — Notes never stores credentials.

- **Cookie path (web)** — the app calls same-origin `/api/*`; the Worker forwards the `.bansify.com` session cookies to `GET https://api.bansify.com/api/auth/me` and gets back `authenticated` + the six account slots.
- **Bearer path (native/OAuth)** — the Worker verifies via `GET https://api.bansify.com/oauth/userinfo`, requiring `client_id = gothwad-notes` (or `bansify-notes`) and the `notes` scope. A token for another Bansify app is a **403**, never a session.
- **401 means ONLY "signed out"** — every other Accounts failure (3xx, HTML, timeout, 5xx) is a **503 with its own code**, never a 401. No sign-in redirect loops.
- **Per-tab account selector** — every request carries `X-Gothwad-Authuser` / `X-Bansify-Authuser` (or `?authuser=` / `?u=`), so Tab A on `/u/0` reads account A while Tab B on `/u/1` reads account B. The selector is validated strictly (`0`–`5`, slot letters `a`–`f`, or a username) before it reaches Accounts.
- **Email is derived** — Accounts stores username only; Notes derives `username@APP_DOMAIN`.
- **Cookie writes are same-origin only** — CSRF guard: `Origin` must be allow-listed (or a Bearer token, which pages cannot attach cross-site). A declared non-JSON `Content-Type` is rejected; bodiless DELETE is fine.
- **Verification cache** — Accounts results are cached in KV for 60 s, exactly like Mail.
- **Session rotation** — rotated Accounts cookies seen upstream are copied back to the browser, so a refreshing Accounts session never gets stranded.

The web client uses the shared-inflight request pattern (`src/services/sessionClient.ts`): identity-first boot (`/api/session?meta=0`), then deferred counts/quota/settings (`/api/session/meta`), never blocking first paint — same startup rule as Mail.

## API surface

All JSON; everything except `/health` needs a signed-in Bansify Account. User scoping is enforced server-side on every query.

```
GET    /health                             public: D1 readiness + config booleans (never values)
GET    /api/session?meta=0                 identity only (one Accounts call, no D1)
GET    /api/session                        identity + vault stats in one response
GET    /api/session/meta                   deferred stats: counts, quota, settings
GET    /api/notes?filter=&q=&limit=&before=   list (search + pagination)
GET    /api/notes/:id                      one note
POST   /api/notes                          create a note
PATCH  /api/notes/:id                      update a note (partial)
DELETE /api/notes/:id                      trash; second delete tombstones
POST   /api/notes/:id/restore              un-trash
POST   /api/notes/batch                    { ids[], action } pin/archive/unarchive/trash/restore/delete
DELETE /api/notes/trash                    empty Trash (tombstone everything trashed)
GET    /api/settings                       sync prefs + retention + quota
PATCH  /api/settings                       { syncEnabled?, autoSync?, retentionDays? } (7|30|90)
POST   /api/sync/push                      { device, notes[], deletedIds[] }
GET    /api/sync/pull?since=&limit=        changed rows since cursor, incl. tombstones
GET    /api/vault                          legacy: whole vault (compat shim over per-note storage)
PUT    /api/vault                          legacy: replace vault
DELETE /api/vault                          legacy: tombstone everything
```

Errors: `{ ok: false, error: <code>, message: <human> }`. `401 unauthenticated` carries `signinUrl`.

## D1 schema (`worker/schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS notes_settings (
  username TEXT PRIMARY KEY,
  sync_enabled INTEGER NOT NULL DEFAULT 1,
  auto_sync INTEGER NOT NULL DEFAULT 1,
  retention_days INTEGER NOT NULL DEFAULT 30,
  quota_bytes INTEGER NOT NULL DEFAULT 52428800,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT NOT NULL,               -- client-supplied, unique per user only
  username TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Product',
  color TEXT NOT NULL DEFAULT 'surface',
  icon TEXT NOT NULL DEFAULT 'note',
  pinned INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  trashed INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0,
  checklist_title TEXT,
  checklist_json TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '',
  callouts_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  voice_memos_json TEXT NOT NULL DEFAULT '[]',
  deleted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (username, id)      -- tenant key, NOT id alone
);
CREATE INDEX IF NOT EXISTS idx_notes_user_updated ON notes(username, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_user_state ON notes(username, trashed, archived, pinned, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_user_category ON notes(username, category, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_vaults_updated_at ON vaults (updated_at);
```

The Worker auto-bootstraps this schema idempotently on first request (like Mail), so a fresh deploy needs no manual migration; `schema.sql` is the reference for fresh databases (`npm run worker:db:migrate:remote`).

## Source map

```
index.html                        app shell
src/main.tsx                      React entry
src/App.tsx                       workspace, session boot, debounced sync, import/export, offline banner
src/types.ts                      note types + demo seed content (never uploaded, see above)
src/index.css                     Tailwind + Bansify design tokens
src/components/NoteCard.tsx       Bento note card
src/components/NoteEditor.tsx     rich note editor, checklists, attachments
src/components/VoiceRecorderModal.tsx  voice memo capture
src/components/AccountModal.tsx   SSO sign-in/out, sync prefs, quota, retention, import/export
src/components/ScallopedBadge.tsx pastel scallop badge
src/services/oauth.ts             Bansify Account sign-in (PKCE S256), refresh, revoke
src/services/notesApi.ts          worker client: session, notes CRUD, settings, sync push/pull, vault compat
src/services/sessionClient.ts     shared in-flight identity/meta requests (Mail pattern)
src/services/authuser.ts          per-tab account selector (X-Gothwad-Authuser)
src/services/sync.ts              two-way sync engine (Browser pattern: push full, pull since cursor)
src/services/accountWidget.ts     Accounts-hosted account menu, with local fallback
worker/src/index.js               Worker router (all routes above)
worker/src/config.js              env/config reading — booleans only, never values
worker/src/session.js             Accounts session resolution (cookie + bearer)
worker/src/http.js                CORS, CSRF origin guard, capped JSON reader
worker/src/authuser.js            authuser normalization (header/query)
worker/src/db.js                  D1 wrapper + idempotent auto-bootstrap schema
worker/src/notes.js               per-note storage: validation, LWW upsert, two-stage trash, purge
worker/src/settings.js            per-user sync prefs + retention + quota
worker/src/sync.js                push/pull protocol + pure planMerge
worker/test/*.test.js             node:test unit tests (27 tests)
public/manifest.json              PWA manifest
public/icons/icon.svg             app icon
public/oauth/callback/index.html  OAuth redirect target, forwards ?code to the app
public/_redirects                 Pages: /oauth/callback static, /api/* never SPA, /* → shell
wrangler.toml                     Worker config — bindings ONLY, no secrets
```

## Run locally

```bash
npm install

# Terminal 1 — local Worker on :8787 with local D1/KV (auto-migrates; .dev.vars gives a dev-only bypass)
cp .dev.vars.example .dev.vars     # ENVIRONMENT=development, DEV_AUTH_USERNAME=pawan
npm run worker:dev

# Terminal 2 — Vite on :3000, proxying /api to :8787 (same-origin, like production)
npm run dev
```

In production the app calls same-origin `/api` (Pages `_redirects` + the Worker route `notes.bansify.com/api/*` behave like Mail's `mail.bansify.com/api/*`); it falls back to `https://api.notes.bansify.com` when no same-origin route is configured. Set `VITE_API_BASE` at build time to override.

```bash
npm run build        # production build -> dist/
npm run lint         # tsc --noEmit
npm run test:worker  # Worker unit tests (node:test)
```

## Deploy

1. **Worker** — `npx wrangler login` once, then `npm run worker:deploy`. Secrets: none. Bindings (`DB`, `VAULT`) and public vars live in `wrangler.toml`; `keep_vars = true` protects dashboard-only vars.
2. **D1** — the Worker auto-creates the schema on first request. For a fresh database: `npm run worker:db:migrate:remote`.
3. **Pages** — project `bansifynotes` builds `main` automatically (`npm run build`, output `dist/`). `public/_redirects` keeps deep links on the SPA, serves `/oauth/callback` statically and never lets `/*` swallow `/api/*`.
4. **Accounts** — client `gothwad-notes` must exist in the Accounts database (`ecosystem_apps`) with scopes `profile email notes offline_access` and redirect `https://notes.bansify.com/oauth/callback`.

## Notes

- The export button writes a full JSON backup (`bansify-notes-vault-backup.json`); import accepts the same file back.
- `.dev.vars` is git-ignored and only honoured when `ENVIRONMENT=development` — the production deployment ignores it, so the live Worker never has a bypass.
- `.env.example` documents the build-time `VITE_*` values; the app has sane defaults and needs none.
