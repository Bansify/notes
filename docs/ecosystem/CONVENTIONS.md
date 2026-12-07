# House conventions

The rules almost every Bansify repository follows, drawn from reading `accounts`,
`mail`, `drive`, `browser`, `pay` and `docs`. This is the checklist a new app is
measured against — and the list Notes is audited against at the bottom.

---

## 1. Stack

| Layer | Choice |
|---|---|
| Web | React 19 + TypeScript + Vite (+ Tailwind 4 where a PWA) |
| Native | Kotlin + Jetpack Compose (Material 3 strict) |
| Compute | Cloudflare Workers |
| Storage | Cloudflare D1 — **no Supabase** (see the migration note below) |
| Hosting | Cloudflare Pages per product |
| Cache | Workers KV, short-lived only |

The repeated justification in every README: *"no vendor lock-in, no paid
service, self-hostable."*

## 2. Identity

- One Bansify Account unlocks everything.
- **Notes/Mail:** OAuth 2.0 + PKCE S256, or the shared cookie session.
- Never a product-owned password. Never a shared secret in a repo.
- Never trust a token minted for another app.

## 3. The `/health` contract

`GET /health` returns **booleans only** for configuration — never a value, a
prefix or a length. The pattern is explicitly to make a removed variable obvious
without disclosing it.

```jsonc
"configured": { "d1Binding": true, "kvBinding": true, "authHubUrl": true, "devAuth": false }
```

## 4. The two-URL rule

Every app that talks to Accounts carries **two** settings:

- `AUTH_HUB_URL` — server-to-server, must reach the Worker's Custom Domain;
- `AUTH_SIGNIN_URL` — browser-facing links only.

This is restated in Mail, Drive, Notes and the docs portal, because getting it
wrong yields an HTML page where JSON was expected, and the symptom (503
`accounts_unexpected_response`) looks like the database.

## 5. The status-code contract

| Upstream | Your app returns |
|---|---|
| 401/403 from Accounts | 401 "signed out" |
| anything else unreadable | 5xx with its **own code** |

A 401 must never mean "something went wrong", or the app loops through sign-in.

## 6. Error shape

```jsonc
{ "ok": false, "error": "machine_code", "message": "Human sentence." }
```

`machine_code` is stable and snake_case; `message` is safe to show a user; there
is never a stack trace in production.

## 7. Config and secrets

- `wrangler.toml` holds **bindings and public vars only**.
- `keep_vars = true` so a deploy does not delete dashboard-only variables.
- `previews = {}` is deliberately empty so an unreviewed branch build gets no D1.
- `.dev.vars` is git-ignored and honoured only when `ENVIRONMENT=development`.
- `.env.example` documents build-time `VITE_*` values, and holds none.

## 8. Schema

- One row per **entity**, not one JSON blob per account.
- An idempotent bootstrap in code (`CREATE ... IF NOT EXISTS`) so a fresh deploy
  needs no manual SQL step.
- `sql/` or `worker/schema.sql` as the human-readable reference.
- Indexes named `idx_<table>_<purpose>`.
- No `PRAGMA` — remote D1 rejects it with `SQLITE_AUTH`.

## 9. Sync (where present)

Push full local state, pull since a cursor, last-write-wins per item, tombstones
as rows, a pure `planMerge` unit test, and **never sync data the product does not
need** (Browser never syncs history; Notes has no history at all).

## 10. Frontend

- Design tokens from `Bansify/design` — `tokens.json` / `tokens.css`, Bansify
  Blue `#4B46C8`, pastel Bento cards, Plus Jakarta Sans + Inter.
- `vite-plugin-pwa` with `/api/*` excluded from every cache and
  `navigateFallbackDenylist` for auth callbacks.
- Same-origin `/api` in production, proxied in dev.
- Identity-first boot; deferred stats after paint.

## 11. Testing

`node --test` for Workers (`worker/test/*.test.js`). Mail additionally runs a
real SQLite preview via `node:sqlite`. Test count is not the metric — reaching
the storage layer is.

## 12. Release

Signed APKs, `SHA256SUMS.txt` per release, one signing key everywhere so
switching sources never needs an uninstall, Obtainium/IzzyOnDroid friendly.

---

## How Notes scores

| Convention | Notes | Note |
|---|---|---|
| React 19 + Vite + Tailwind 4 | ✅ | |
| Cloudflare Workers + D1 | ✅ | |
| OAuth PKCE, no secret | ✅ | |
| `/health` booleans only | ✅ | |
| Two-URL rule | ✅ | explained at length in `config.js` |
| 401-only rule | ✅ | tested |
| Error shape | ✅ | |
| No secrets in `wrangler.toml` | ✅ | needs none at all |
| `previews = {}` | ✅ | with the rationale in a comment |
| One row per entity | ✅ | `vaults` legacy blob retained, only for compat |
| Idempotent bootstrap | ✅ | plus a tenant-key migration |
| Design tokens | ⚠️ | uses the palette (peach/purple/mint/blue/rose/cyan, success `#1A7F42`) and the fonts, but defines them locally in `index.css` rather than importing `tokens.css` |
| PWA, `/api/*` uncached | ✅ | `navigateFallbackDenylist` covers `/api/` and `/oauth/` |
| Same-origin `/api` | ✅ | with a runtime fallback to the custom domain |
| Tests reach storage | ✅ | after this review; was ❌ |
| No credentials in browser storage | ❌ | tokens in `localStorage` — see [OPEN-QUESTIONS](OPEN-QUESTIONS.md) |
| Android client | ❌ | none yet; `gothwad-notes` has no package |
| Unused dependencies | ✅ | 7 removed in this review |

Legend: ✅ follows · ⚠️ partially · ❌ diverges.

---

## A note on Supabase

`Bansify/docs` (October 2026) describes Accounts on Supabase Auth + PostgreSQL
and Mail on a separate Supabase project. **The current repositories do not match
that.** Mail's README states *"Cloudflare D1 — 100% native, zero Supabase"*, and
Accounts ships a D1 schema in `sql/`. The docs portal is behind the code; trust
the repositories.
