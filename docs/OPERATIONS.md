# Operations

## Topology

| Piece | Where | Identifier |
|---|---|---|
| Web app | Cloudflare Pages, project `bansifynotes` | https://notes.bansify.com |
| API | Cloudflare Worker `notes` | https://api.notes.bansify.com |
| Database | D1 `notes` | id `91f7d0e7-b02e-42d9-ab53-090c734dd510` |
| KV | `VAULT` (verification cache only) | id `f7cb05cd69624b9486819ce34febc918` |
| Identity | Bansify Accounts | public client `gothwad-notes` |
| Source | GitHub `Bansify/notes` | Pages builds `main` on push |

---

## Local development

```bash
npm install

# Terminal 1 — Worker on :8787 with local D1/KV (auto-migrates)
cp .dev.vars.example .dev.vars      # ENVIRONMENT=development, DEV_AUTH_USERNAME=pawan
npm run worker:dev

# Terminal 2 — Vite on :3000, proxying /api to :8787
npm run dev
```

The proxy target is a **server-side** setting (`vite.config.ts`), so
`127.0.0.1` never reaches the browser — the browser only ever calls
same-origin `/api`, exactly as in production.

### Scripts

| Script | Does |
|---|---|
| `npm run dev` | Vite on `0.0.0.0:3000` |
| `npm run build` | production build → `dist/` |
| `npm run lint` | `tsc --noEmit` |
| `npm run test:worker` | `node --test worker/test/*.test.js` |
| `npm run worker:dev` | Wrangler dev on :8787 |
| `npm run worker:deploy` | deploy the Worker |
| `npm run worker:db:migrate:remote` | apply `worker/schema.sql` |

---

## Configuration

`wrangler.toml` is the source of truth for **public** configuration. Dashboard
plain-text variables are overwritten on the next deploy; `keep_vars = true`
protects ones not listed here. Only encrypted Secrets survive a deploy untouched
— and this Worker needs none.

| Var | Default | Meaning |
|---|---|---|
| `APP_DOMAIN` | `bansify.com` | suffix for derived emails |
| `AUTH_HUB_URL` | `https://api.bansify.com` | **server-to-server** Accounts base |
| `AUTH_SIGNIN_URL` | falls back to hub | browser-facing links |
| `NOTES_URL` | `https://notes.bansify.com` | allow-listed origin |
| `ENVIRONMENT` | `production` | anything not `development` disables the dev bypass |
| `ALLOWED_ORIGINS` | empty | extra comma-separated origins (preview URLs) |
| `MAX_NOTE_BYTES` | 1 500 000 | per-note cap |
| `MAX_VAULT_BYTES` | 5 MB | legacy PUT cap |
| `QUOTA_BYTES` | 52 428 800 | default quota for a new user |

### The variable that bites

`AUTH_HUB_URL` must be a host that **reaches the Accounts Worker**. Cloudflare
does not run a same-zone Worker behind a Pages host for a server-to-server call,
so `accounts.bansify.com` answers HTML there and Notes returns
`503 accounts_unexpected_response`. Use the Custom Domain.

---

## Deploy

1. **Worker** — `npx wrangler login` once, then `npm run worker:deploy`.
2. **Schema** — auto-bootstraps on first request. For a fresh database:
   `npm run worker:db:migrate:remote`.
3. **Pages** — `bansifynotes` builds `main` (`npm run build`, output `dist/`).
   `public/_redirects` keeps deep links on the shell, serves `/oauth/callback`
   statically, and never lets `/*` swallow `/api/*`.
4. **Accounts** — the client `gothwad-notes` must exist in Accounts'
   `ecosystem_apps` with scope `notes` and redirect
   `https://notes.bansify.com/oauth/callback`.

> **Known gap:** in the Accounts repository that row is seeded with
> `redirect_uris = '[]'` and **no migration adds the Notes callback**. A code
> exchange will fail with `invalid grant / redirect_uri` until an operator adds
> it. See [ecosystem/OPEN-QUESTIONS.md](ecosystem/OPEN-QUESTIONS.md).

---

## The tenant-key migration

Databases created before the `(username, id)` fix keep the old single-column key,
because `CREATE TABLE IF NOT EXISTS` cannot alter an existing table.

`ensureSchema` therefore checks `PRAGMA table_info(notes)` and, when `id` is the
only key column, runs `migrateTenantKey`:

1. create `notes_tenant_upgrade` with the correct key;
2. `INSERT ... SELECT` every column **by name** (identical column lists — any
   mismatch makes SQLite align by position and shift values), collapsing a
   legacy `(username, id)` duplicate to the newest row;
3. `ALTER TABLE notes RENAME TO notes_legacy_key`;
4. `ALTER TABLE notes_tenant_upgrade RENAME TO notes`;
5. `DROP TABLE notes_legacy_key`.

It is idempotent and safe to re-run, and the old table survives until the final
step, so an interruption leaves data recoverable. Verified by
`migrateTenantKey rebuilds a legacy id-keyed table and keeps every row`.

**Before deploying over a large production database**, check for existing
collisions explicitly:

```sql
SELECT id, COUNT(DISTINCT username) AS owners
FROM notes GROUP BY id HAVING owners > 1;
```

Any row returned is a note whose id is already shared between accounts — one of
those users has been seeing the other's content. Investigate before migrating.

---

## Health checks

```bash
curl -s https://api.notes.bansify.com/health | jq
```

Expect `ok: true`, `database.ready: true`, and every `configured.*` true except
`devAuth`. `503` means D1 is unreachable; `configured.authHubUrl: false` means
the variable is missing from this deployment.

## Rollback

- **Worker:** Cloudflare dashboard → Workers → `notes` → Deployments → roll back.
  The schema is additive, so an older Worker keeps working against the new table
  — but it will re-introduce the tenant bug, so roll back only to diagnose.
- **Pages:** redeploy the previous build from the Pages dashboard.
- **Migration:** there is no automatic downgrade. `notes_legacy_key` is dropped
  on success; a downgrade would need a manual table rebuild.

## Quota operations

Raise a single user's quota:

```sql
UPDATE notes_settings SET quota_bytes = 104857600 WHERE username = 'someone';
```

Enforcement reads `settings.quotaBytes` on every growing write, so the change is
immediate — no deploy.
