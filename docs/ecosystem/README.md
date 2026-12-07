# The Bansify ecosystem — map

Read 2026-12-07 by shallow-cloning and reading the sibling repositories:
`accounts`, `mail`, `drive`, `browser`, `design`, `docs`, `files`, `pay`, plus
the org listing for all **32** repositories.

Every statement below is sourced from a README, a schema, a `wrangler.toml` or
source code in those repos. Where something was **not** verified it says so.

---

## The one-line model

**One account, many independent apps.** Bansify Accounts is the identity hub;
every other product is a separate deployable that trusts it and owns its own
data. There is no shared database, no monolith and no shared code between
products.

```
                     ┌──────────────────────┐
                     │  Bansify Accounts    │
                     │  identity + OAuth    │
                     │  accounts.bansify.com│
                     │  api.bansify.com     │
                     └──────────┬───────────┘
                                │ client_id + scopes
      ┌────────────┬────────────┼────────────┬────────────┬───────────┐
      │            │            │            │            │           │
   Notes          Mail         Drive       Browser       Files      Store
 notes.bansify  mail.bansify  drive.bansify browser.bansify files.bansify store.bansify
 D1 `notes`     D1 `mail`     D1 `drive`  Kotlin/Android  Android     D1 + APKs
```

---

## Verified dependency facts

### Identity

| Fact | Source |
|---|---|
| Accounts is a Cloudflare Worker `accounts` + D1 `accounts` | `accounts/cloudflare-worker/wrangler.toml` |
| OAuth endpoints: `/oauth/authorize`, `/oauth/decision`, `/oauth/token`, `/oauth/userinfo`, `/oauth/revoke`, `/oauth/authorizations` | `accounts/cloudflare-worker/src/routes/oauth.ts` |
| Session cookie names: `gothwad_at`, `gothwad_rt`, `gothwad_sid`, `gothwad_sess_*`, `gothwad_accounts` | `accounts/cloudflare-worker/src/cookies.ts` |
| Six account slots, `/u/0…5` per-tab routing | `accounts/README.md` |
| No session or OAuth credentials in browser storage (their rule) | `accounts/README.md` |
| Usernames: 3–24 lowercase letters/numbers for new accounts; historical ones keep dots/dashes | `accounts/README.md` |
| Scopes registry includes `notes`: *"Read & write your Bansify Notes"* | `accounts/cloudflare-worker/src/oauth-helpers.ts` |

### The `gothwad-notes` client

Accounts seeds it in two places:

```sql
-- accounts/sql/01_core_schema.sql:158
('gothwad-notes', 'gothwad-notes', 'Bansify Notes',
 'Notes and lists, synced', 'file-text', 1, 1)
```

> It is registered with **`redirect_uris` defaulting to `'[]'`**, and **no
> migration in the Accounts repository adds
> `https://notes.bansify.com/oauth/callback`**. `grep -rn gothwad-notes sql/
> migrations/` returns only those two seed lines.
>
> Consequence: the PKCE code exchange in `src/services/oauth.ts` cannot succeed
> until an operator adds the callback to that row. See
> [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md#2-notes-redirect-uri-is-not-seeded-in-accounts).

### Each product owns its data

| Product | Storage | Auth path |
|---|---|---|
| Notes | D1 `notes` — `notes`, `notes_settings`, `vaults` | cookie or bearer |
| Mail | D1 `mail` — messages, gzip-compressed bodies | cookie or bearer |
| Drive | D1 `drive` + **Telegram MTProto** for file bytes | SSO, no OAuth needed for the web app |
| Files | Android, no server of its own | OAuth (`gothwad-files`) |
| Browser | Kotlin; sync via its own worker | OAuth (`client_id = 'browser'`) |
| Pay | D1 `payments`, Worker `pay` | service token + Accounts |

Notes and Mail are near-twins: same Cloudflare Workers + D1 shape, same
session rules, same "Booleans only" `/health`. Mail was first; Notes follows it.

---

## Repository inventory (32)

Grouped by role. Descriptions are from GitHub, trimmed.

### Identity and platform
| Repo | What it is |
|---|---|
| `accounts` | Identity hub: password, Google, MFA, passkeys, OAuth 2.0 + PKCE, 6 account slots |
| `pay` | Payments, subscriptions, entitlements for the whole ecosystem |
| `bansifywrap` | Drop-in replacement for Bubblewrap TWA projects — one Android library for all wrapper apps |
| `icons` | Official adaptive-icon sets and web assets |
| `design` | Universal UI design system — 35 live screens, `tokens.json`, `tokens.css` |
| `docs` | Developer documentation portal (21 MDX pages) |
| `keystore` | Browser tool generating Android signing keystores/secrets |
| `iconmaker` | Browser tool generating icon sets |

### Web products
| Repo | What it is |
|---|---|
| **`notes`** | **This repo** — local-first notes, Worker + D1 |
| `mail` | Webmail for `username@APP_DOMAIN`; Resend for outbound |
| `drive` | "Unlimited" storage: browser ⇄ Telegram MTProto, Worker + D1 for identity/vault/shares |
| `store` | Android app store + developer console + admin + API |
| `ai` | AI Studio — Sarvam/OpenRouter/Groq/Gemini, D1 history, KV cache |
| `gitplus` | Mobile-first GitHub workspace (PWA) |
| `meet` | Peer-to-peer video over WebRTC/PeerJS, zero backend |
| `remotedesk` | WebRTC remote desktop, no database |

### Android apps
| Repo | Package |
|---|---|
| `browser` | `com.bansify.browser` — privacy browser, Kotlin + Compose |
| `files` | `com.bansify.files` — file manager |
| `mailapp` | Mail client, Material 3 |
| `aiapp` | AI chat client |
| `storeapp` | Store client |
| `launcher` | Android TV launcher, minSdk 21 |
| `computer` | Windows-11-style desktop for Android TV |
| `tubeapp` | PlusTube — YouTube/YouTube Music client |
| `indogramapp` | IndoGram — Telegram client |
| `photosapp` | Photos gallery |

### Web surfaces and static sites
| Repo | What it is |
|---|---|
| `bansify` | Official site — product directory for 25+ products |
| `bansify.github.io` | GitHub Pages pointer |
| `browserweb` | browser.bansify.com — reads releases from the GitHub API |
| `filesweb` | files.bansify.com web surface |
| `indogram` | Fork of Telegram Web A |
| `leadership` | Public leadership page — 5 people, 5 roles |
| `storefiles` | Release assets and static files for Store |

---

## How Notes relates to its nearest siblings

### To Mail (the pattern source)
Adopted wholesale:
- 401-only-means-signed-out; every other Accounts failure is a 503
- `AUTH_HUB_URL` vs `AUTH_SIGNIN_URL` — the two-URL distinction and the
  server-to-server Custom Domain requirement
- Identity-first boot: `/api/session?meta=0` before paint, `/api/session/meta`
  after
- Shared in-flight request pattern (`src/services/sessionClient.ts`)
- 60-second KV verification cache
- Two-stage Trash and a retention window
- Per-tab `authuser` selector
- CSRF origin guard and capped JSON reader

Not adopted: Mail's 500/1500/store-all retention (Notes uses 7/30/90 days),
and Mail's separate `mail_settings` shape is simplified here.

### To Browser (the sync model)
- Push full local state, pull changes since a cursor, LWW per item
- Tombstones as syncing rows
- A pure `planMerge` mirroring `planBookmarkMerge`
- History is never synced — "only what the product allows leaves the device"

Notes adds one thing Browser's comment does not promise: a **`(time, id)`**
cursor, after the timestamp-only version was found to drop rows.

### To Accounts (the only real dependency)
- Client id `gothwad-notes`, scope `notes`, PKCE S256
- Cookie path for web, bearer path for native
- **Divergence:** Notes keeps tokens in `localStorage`; Accounts' stated rule is
  no credentials in browser storage. Notes does it for offline use.

---

## What is shared and what is not

| Shared | Not shared |
|---|---|
| Accounts identity (everywhere) | Code — each app is its own repo, no packages |
| Design tokens (`Bansify/design`) | Databases — one D1 per product |
| Release/signing conventions | Deployment — each Pages project + Worker |
| The account menu widget (`web/widget/`, hosted by Accounts) | Schemas — no cross-product FKs |
| Convention: `/health` returns booleans only | Retention policy — per product |

---

## A caution about the `docs` repo

`Bansify/docs` is a real, useful portal, but its `SOURCES.md` is dated
**October 14, 2026** and points at `github.com/BansifyTech/...`, while the live
organisation is **`Bansify`**. It also describes an older architecture (Mail on
Supabase, Accounts on Supabase Auth + PostgreSQL), which the current repositories
have moved past — today Mail and Accounts are both **Cloudflare D1**.

So: use `docs` for orientation, but trust the **source repositories** over it,
and treat this folder as the newer record for Notes specifically.
