# Bansify Notes

An expressive, tactile pastel Bento notes workspace for capturing thoughts, interactive checklists, technical specs and voice notes.

Part of the Bansify ecosystem (Browser, Mail, Drive, Files, Store) — same calm dark canvas, Space Grotesk headings and tactile 120 ms transitions, so switching between apps feels seamless.

## Status

| Piece | State |
| --- | --- |
| Web app (React + Vite) | Done — source in this repo |
| Local vault (notes, theme, export/import) | Done — browser `localStorage` |
| Voice notes | Done — MediaRecorder, in-browser only |
| Cloudflare Pages project | Live — `bansifynotes` → https://bansifynotes.pages.dev (Git-connected, builds on push to `main`) |
| Cloudflare Worker / API | Live — `notes` → https://notes.bansify.workers.dev (vault sync in KV, writes locked until a token is set) |
| Bansify Account SSO (OAuth 2.0 + PKCE) | Not wired yet — `AccountModal` is UI-only today, worker still uses a shared bearer token |

## Stack

- React 19 + TypeScript
- Vite 8 (`@vitejs/plugin-react`)
- Tailwind CSS 4 (`@tailwindcss/vite`)
- `lucide-react` icons, `motion` for transitions
- No backend calls today: everything is stored in the browser under the keys `bansify_notes_vault_v1` and `bansify_notes_theme_v1`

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

Already connected: project `bansifynotes`, production branch `main`, build command `npm run build`, output directory `dist`, build caching on. Every push to `main` builds and deploys to https://bansifynotes.pages.dev.

## Worker (`notes`)

Source in `worker/src/index.js`, config in `wrangler.toml`. Deployed at https://notes.bansify.workers.dev with KV namespace `bansifynotes-vault` bound as `VAULT`.

| Route | Method | Notes |
| --- | --- | --- |
| `/health` | GET | public status, reports whether auth is configured |
| `/api/vault?user=<id>` | GET | returns the stored vault, 503 until `NOTES_API_TOKEN` is set |
| `/api/vault` | PUT | body `{ notes: [] }`, max 5 MB, same auth gate |

Redeploy with:

```bash
wrangler deploy
wrangler secret put NOTES_API_TOKEN   # turns vault read/write on
```

The shared token is a stopgap. Replace `authorized()` with Bansify Account token verification (`accounts.bansify.com`) once SSO is wired.

## Notes

- `.env.example` is a leftover from the AI Studio scaffold. The app does not read any environment variable today.
- Data lives only in the browser until a Worker + Bansify Account SSO are added; the export button writes a JSON backup (`bansify-notes-vault-backup.json`).
