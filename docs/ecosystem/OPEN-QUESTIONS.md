# Open questions and inconsistencies

Cross-repository issues found while reading the ecosystem. Each has evidence and
a suggested fix. Nothing here is a Notes bug that was fixed in this branch —
these are the things that remain, and the record of them is the point.

Ordered by how much damage the issue can do.

---

## 1. Notes stores OAuth tokens in `localStorage`

**Where:** `src/services/oauth.ts` → `TOKENS_KEY = 'bansify_notes_tokens_v1'`.

**The conflict:** `accounts/README.md` states plainly:

> *"No session/OAuth credentials in browser storage. Secrets remain
> server-side."*

Notes writes access and refresh tokens to `localStorage` so it survives a
reload and works offline. Any XSS foothold can read them.

**Why it is not trivially fixed:** the cookie path already gives the web app a
session without storing anything, so the *web* build could stop persisting
tokens. The bearer path exists for native clients, where a keystore is
available. The tidy answer is "cookie-only on web, keystore on Android".

**Present mitigations:** short-lived tokens, revocation, no `innerHTML` on user
content, static shell.

**Decision needed:** whether Notes is allowed to be the exception, or whether
the web app should drop the bearer path.

---

## 2. `gothwad-notes` redirect URI is not seeded in Accounts

**Where:** `accounts/sql/01_core_schema.sql:158`, `sql/00_d1_console_bootstrap.sql:151`.

Both rows are inserted with the default `redirect_uris = '[]'`:

```sql
INSERT INTO ecosystem_apps (id, client_id, name, description, icon, is_verified, is_core)
VALUES ('gothwad-notes', 'gothwad-notes', 'Bansify Notes', ..., 1, 1);
```

Every other first-party app got a numbered migration adding its callback — Mail
14, AI 15, Files 16, Browser 17. **Notes has none.**

```
$ grep -rn "gothwad-notes" accounts/sql accounts/migrations
sql/00_d1_console_bootstrap.sql:151:  ('gothwad-notes', ...
sql/01_core_schema.sql:158:  ('gothwad-notes', ...
$ grep -rn "notes.bansify.com" accounts/sql accounts/migrations
(nothing)
```

**Expected symptom:** the PKCE code exchange fails with `invalid_grant` /
`redirect_uri mismatch`, and sign-in never completes.

**Fix:** an Accounts migration `0018_notes_first_party.sql` in the same shape as
0015/0017:

```sql
INSERT INTO ecosystem_apps
  (id, client_id, name, description, icon, first_party, redirect_uris, allowed_scopes, is_verified, is_core, active)
VALUES ('gothwad-notes', 'gothwad-notes', 'Bansify Notes', 'Notes and lists, synced', 'file-text', 1,
  '["https://notes.bansify.com/oauth/callback"]',
  '["profile","email","notes","offline_access"]', 1, 1, 1)
ON CONFLICT(id) DO UPDATE SET
  first_party = 1, redirect_uris = excluded.redirect_uris,
  allowed_scopes = excluded.allowed_scopes, is_verified = 1, active = 1;
```

Whether the deployed database was patched by hand in the dashboard is **not
verifiable from source**. Test the live flow before assuming either way.

---

## 3. The docs portal is behind the code

**Where:** `Bansify/docs/SOURCES.md`, dated **October 14, 2026**.

It describes:
- `github.com/BansifyTech/...` — the live org is **`Bansify`**;
- Mail on a separate **Supabase** project;
- Accounts on **Supabase Auth + PostgreSQL**;
- a "Clashdrive" product.

The current repositories say otherwise:
- Mail: *"Cloudflare D1 — 100% native, zero Supabase"*;
- Accounts: ships `sql/00_d1_console_bootstrap.sql` and a D1 `wrangler.toml`;
- Drive: Cloudflare D1 `drive` + Telegram MTProto.

**Impact:** anyone onboarding from the docs portal learns an architecture that no
longer exists. It also means the portal's coverage labels ("Repository only")
understate how much is now documented in the repos themselves.

**Fix:** refresh `SOURCES.md` against the `Bansify` org, and either retire the
Supabase descriptions or mark them historical.

---

## 4. `Bansify/design` is not actually imported

**Where:** `design/shared/tailwind.config.js`, `design/design-system/tokens.css`.

The design system publishes a single Tailwind config and a token file so apps
share one palette. Notes uses the **same values** — `#4B46C8`, `#1A7F42`,
`card-peach #F3DDC4`, `card-rose #F6D4E3`, the six pastel families — but
re-declares them in `src/index.css` via `@theme`.

So the colours agree today and will silently diverge on the next design change.

**Fix:** either consume `tokens.css` directly, or add a CI check that the values
match.

---

## 5. Notes keeps a legacy `vaults` table that nothing writes

**Where:** `worker/src/db.js` (`vaults`), `worker/src/index.js` (`/api/vault`).

`GET`/`PUT`/`DELETE /api/vault` operate entirely on the `notes` table. The
`vaults` table is created on every fresh database and never read or written. It
is documented as "kept for the old whole-vault endpoints", but those endpoints
no longer touch it.

**Fix:** either drop it in a migration, or document it as deliberately retained
for a pre-`0.4` client that might still read it. Right now it is dead weight that
implies a data path that does not exist.

---

## 6. Sync cursor and vault key are not per-account

**Where:** `src/services/sync.ts` → `CURSOR_KEY`, `PENDING_KEY`; `src/App.tsx` →
`STORAGE_KEY`.

The keys are global to the browser, not namespaced by username. Switching from
account A to account B in the same tab reuses A's cursor and A's vault.

Server-side scoping by `username` means **no data leaks**, and `planMerge`
converges — but the first sync after a switch can re-pull everything, and the
pending-tombstone queue can carry ids across accounts (which are then scoped
away server-side, so they are simply ignored).

**Fix:** suffix each key with the active username (`…_v1:alice`), or clear the
cursor on account switch.

---

## 7. No Android client, and no window to add one

The Notes repo has no `android/` directory, and `gothwad-notes` in Accounts has
no `android_package` or `android_cert_sha256`. Meanwhile Mail, AI, Files and
Browser all have one.

Not a defect — just worth recording so the OAuth client row is not mistaken for
protection that exists. If an app is built, the release keystore's SHA-256 must
be added to `android_cert_sha256` before release, or a debug build can
impersonate it.

---

## 8. `Bansify/docs` and this folder overlap

There are now two documentation efforts:

| | `Bansify/docs` | `notes/docs/` (this) |
|---|---|---|
| Scope | 12 products, 21 pages | Notes in depth + ecosystem map |
| Depth on Notes | one page | 9 technical documents |
| Currency | Oct 2026 | Dec 2026 |
| Verification | read-from-source | run-and-verified where stated |

**Decision needed:** keep both (portal for orientation, repo docs for
engineering), or fold the Notes material into the portal and leave a pointer
here. Keeping both is fine as long as the portal links to this folder and stops
being treated as authoritative for Notes.

---

## Summary table

| # | Issue | Severity | Owner |
|---|---|---|---|
| 1 | Tokens in `localStorage` | Medium — XSS exposure | Notes |
| 2 | Redirect URI not seeded | **High — sign-in may be broken** | Accounts |
| 3 | Docs portal outdated | Medium — misleads integrators | docs |
| 4 | Design tokens duplicated | Low — silent drift | Notes |
| 5 | Dead `vaults` table | Low | Notes |
| 6 | Cursor not per-account | Low — extra pulls | Notes |
| 7 | No Android client | Info | Notes |
| 8 | Two doc efforts | Low | both |
