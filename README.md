# Bansify Notes

An expressive, tactile pastel Bento notes workspace for capturing thoughts, interactive checklists, technical specs and voice notes.

Part of the Bansify ecosystem (Browser, Mail, Drive, Files, Store) — same calm dark canvas, Space Grotesk headings and tactile 120 ms transitions, so switching between apps feels seamless.

## Status

| Piece | State |
| --- | --- |
| Web app (React + Vite) | Done — source in this repo |
| Local vault (notes, theme, export/import) | Done — browser `localStorage` |
| Voice notes | Done — MediaRecorder, in-browser only |
| Cloudflare Pages project | Live — `bansifynotes` → https://notes.bansify.com (Git-connected, builds on push to `main`) |
| Cloudflare Worker / API | Live — `notes` → https://api.notes.bansify.com (vault sync in D1, writes locked until a token is set) |
| D1 database | Created — `notes`, table `vaults`, bound to the worker as `DB` |
| Bansify Account SSO (OAuth 2.0 + PKCE, S256) | Live — public client `gothwad-notes`, redirect `https://notes.bansify.com/oauth/callback` |
| Vault sync (local-first) | Live — localStorage stays the source of truth, debounced push to D1, merge on pull |

## Stack

- React 19 + TypeScript
- Vite 8 (`@vitejs/plugin-react`)
- Tailwind CSS 4 (`@tailwindcss/vite`)
- `lucide-react` icons, `motion` for transitions
- Offline-first: the vault is stored in the browser under `bansify_notes_vault_v1` and `bansify_notes_theme_v1`; when signed in it also syncs to D1 through the worker

## Source map

```
index.html                      app shell
src/main.tsx                    React entry
src/App.tsx                     workspace, vault load/save, theme, export/import
src/types.ts                    note types + seed content
src/index.css                   Tailwind + design tokens
src/components/NoteCard.tsx     Bento note card
src/components/NoteEditor.tsx   rich note editor, checklists, attachments
src/components/VoiceRecorderModal.tsx  voice memo capture
src/components/AccountModal.tsx account / vault UI (no auth backend yet)
src/components/ScallopedBadge.tsx     pastel badge
src/services/oauth.ts           Bansify Account sign-in (PKCE S256), refresh, revoke
src/services/notesApi.ts        worker client: pull / push / delete vault
public/oauth/callback/index.html  OAuth redirect target, hands ?code back to the app
public/assets/aistudio/*.html   exported design references
metadata.json                   app metadata (name, description, mic permission)
```

## Run locally

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # -> dist/
npm run lint     # tsc --noEmit
```

## Deploy (Cloudflare Pages)

Already connected: project `bansifynotes`, production branch `main`, build command `npm run build`, output directory `dist`, build caching on. Every push to `main` builds and deploys to https://notes.bansify.com (CNAME → `bansifynotes.pages.dev`, proxied).

## Worker (`notes`)

Source in `worker/src/index.js`, schema in `worker/schema.sql`, config in `wrangler.toml`.

| Host | Serves |
| --- | --- |
| `api.notes.bansify.com` | worker custom domain (production) |
| `notes.bansify.workers.dev` | worker default subdomain |
| `notes.bansify.com` | Pages app |

Bindings: `DB` → D1 database `notes` (table `vaults`), `VAULT` → KV `bansifynotes-vault` (reserved for a read cache, unused today).

| Route | Method | Notes |
| --- | --- | --- |
| `/health` | GET | public; pings D1, reports the auth mode |
| `/api/vault` | GET | the caller's vault (401 without a valid token) |
| `/api/vault` | PUT | body `{ notes: [] }`, max 5 MB |
| `/api/vault` | DELETE | drops the caller's vault |

D1 schema:

```sql
CREATE TABLE IF NOT EXISTS vaults (
  user TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

### Auth

Every `/api/vault` call carries a Bansify Account access token. The worker verifies it with
`GET https://api.bansify.com/oauth/userinfo`, requires `client_id = gothwad-notes` and the
`notes` scope, and keys the vault by the token's `sub`. There is no shared secret in the
worker and the browser never sends a user id. Verification results are cached in KV for
60 seconds.

### Sign-in flow

1. `startSignIn()` builds `code_verifier` (64 chars) + `code_challenge` (S256) + `state`,
   stores them in `sessionStorage`, and redirects to
   `https://api.bansify.com/oauth/authorize`.
2. Accounts shows consent and redirects to `https://notes.bansify.com/oauth/callback?code=…&state=…`.
3. That static page forwards to `/`, where the app checks `state`, exchanges the code at
   `/oauth/token`, and keeps the tokens in `localStorage` (refreshed a minute before expiry).
4. Signing out calls `/oauth/revoke` with the bearer token and clears the browser session.

Redeploy with:

```bash
wrangler deploy
```

The client is registered in the Accounts database (`ecosystem_apps`, id `gothwad-notes`)
with scopes `profile email notes offline_access` and the two redirect URIs above.

## Notes

- `.env.example` is a leftover from the AI Studio scaffold. The app does not read any environment variable today.
- Data lives only in the browser until a Worker + Bansify Account SSO are added; the export button writes a JSON backup (`bansify-notes-vault-backup.json`).
