# API reference

Base: `https://api.notes.bansify.com` — or same-origin `/api` in production,
proxied by `public/_redirects`. All JSON.

Every endpoint except `/health` requires a signed-in Bansify Account.

## Conventions

**Errors** are always:

```jsonc
{ "ok": false, "error": "<machine_code>", "message": "<human sentence>", ...extra }
```

`401 unauthenticated` additionally carries `signinUrl`.

**Account selection.** Send `X-Gothwad-Authuser` (or the legacy
`X-Bansify-Authuser`) to pick which of the six signed-in accounts this call is
for: `0`–`5`, a slot letter `a`–`f`, or a username. `?authuser=` / `?u=` work
too. Anything else is ignored, never forwarded.

**Writes** (`POST`/`PATCH`/`PUT`/`DELETE`) must come from an allow-listed
`Origin` unless they carry a `Bearer` token, and must send
`content-type: application/json` when a body is present.

**User scoping** is server-side on every query via `session.username`. The
browser cannot influence whose data it reads.

---

## Public

### `GET /health` · or `/`

```jsonc
{
  "ok": true,
  "service": "bansify-notes",
  "version": "0.4.0",
  "db": "ok",
  "database": { "bound": true, "ready": true, "tables": 3 },
  "configured": { "d1Binding": true, "kvBinding": true, "authHubUrl": true, "devAuth": false },
  "auth": "bansify-account-cookie-or-oauth-pkce",
  "client_id": "gothwad-notes",
  "time": "2026-12-07T10:00:00.000Z"
}
```

`200` when D1 answers, `503` otherwise. **`configured` is booleans only** — never
a value, a prefix or a length — so a variable a deploy removed is visible without
becoming a disclosure.

---

## Session

### `GET /api/session?meta=0`

Identity only: one Accounts verification, **no D1 work**. This is what the app
awaits before first paint.

### `GET /api/session`

Identity **plus** `counts`, `settings` and `quota` in one response.

### `GET /api/session/meta`

Deferred stats only, for the shell that has already painted:

```jsonc
{
  "ok": true, "authenticated": true, "meta": true, "authuser": 0,
  "counts": { "total": 12, "trashed": 1, "archived": 0, "pinned": 3, "bytes": 48213 },
  "settings": { "syncEnabled": true, "autoSync": true, "retentionDays": 30, "quotaBytes": 52428800 },
  "quota": { "usedBytes": 48213, "quotaBytes": 52428800, "remainingBytes": 52380587 }
}
```

Identity payload shape (all three): `user { username, email, name, firstName,
lastName, avatarUrl }`, `authuser`, `activeId`, `accounts[]`, `accountUrl`,
`accountsWebOrigin`, `source` (`cookie` | `bearer` | `dev`), `signinUrl`.

---

## Notes

### `GET /api/notes?filter=&q=&limit=&before=`

`filter`: `all` (default) · `trash` · `archived` · `pinned` · any category name.
`q`: search over title, body and tags (LIKE, `%_\` escaped), capped 200 chars.
`limit`: 1–500, default 100. `before`: an `updated_at` cursor for pagination.

```jsonc
{ "ok": true, "notes": [ /* Note */ ], "nextCursor": "2026-12-07T10:00:00.000Z" }
```

### `GET /api/notes/:id` → `{ ok, note }` · `404 note_not_found`

### `POST /api/notes`

Body `{ note: {...} }` or a bare note object. Returns `201 { ok, note }`.

### `PATCH /api/notes/:id`

Partial note. Merged over the stored note, re-validated, then upserted. A patch
that arrives with no newer timestamp still applies: the server floors the write
at the existing row's time (see [SYNC.md](SYNC.md#the-server-decides-what-newer-means)).

### `DELETE /api/notes/:id`

- First call → `{ ok, id, trashed: true }`
- Second call on a trashed note → `{ ok, id, deleted: true }` (tombstone)

### `POST /api/notes/:id/restore` → `{ ok, note }`

### `POST /api/notes/batch`

```jsonc
{ "ids": ["a","b"], "action": "pin" }
```

`action`: `pin` (toggles) · `archive` · `unarchive` · `trash` · `restore` ·
`delete`. Max 200 unique ids. Returns `{ ok, action, updated }`.

### `DELETE /api/notes/trash` → `{ ok, deleted }` — tombstones all trashed notes.

---

## Settings

### `GET /api/settings` → `{ ok, settings, quota }`

### `PATCH /api/settings`

```jsonc
{ "syncEnabled": true, "autoSync": true, "retentionDays": 30 }
```

Any subset. `retentionDays` must be `7`, `30` or `90`, else `400 invalid_retention`.

---

## Sync

### `POST /api/sync/push`

```jsonc
{ "device": { "id": "uuid", "name": "...", "platform": "web" },
  "notes": [...], "deletedIds": ["id"] }
```

→ `{ ok, pushed, device, cursor }`. Max 500 + 500. Full detail in
[SYNC.md](SYNC.md).

### `GET /api/sync/pull?since=<cursor>&limit=200`

→ `{ ok, notes[], deletedIds[], cursor, hasMore }`. The cursor is
`"<iso>|<id>"`; a bare timestamp is accepted for compatibility.

---

## Legacy vault (compat shim)

Backed by the per-note table, so old and new clients share one truth.

| Method | Behaviour |
|---|---|
| `GET /api/vault` | `{ ok, user, updatedAt, vault: { notes } }`, **capped at 1 000 rows** (else `413 vault_too_large`) |
| `PUT /api/vault` | `{ notes: [] }`, upserts up to 1 000 notes, `5 MB` body cap |
| `DELETE /api/vault` | tombstones the whole account |

`VAULT_ROW_CAP` exists because the GET used to load an entire account —
attachments included — into memory with no limit at all.

---

## Error codes

| HTTP | `error` | Meaning |
|---|---|---|
| 400 | `invalid_note`, `invalid_note_id`, `invalid_json`, `invalid_retention`, `invalid_action`, `invalid_vault`, `no_ids`, `nothing_to_push` | bad input |
| 401 | `unauthenticated` | **signed out** — carries `signinUrl` |
| 403 | `bad_origin` | write from an unlisted Origin (CSRF guard) |
| 403 | `insufficient_scope` | bearer token minted for another app / missing `notes` scope |
| 404 | `note_not_found`, `not_found` | |
| 405 | `method_not_allowed` | |
| 413 | `payload_too_large`, `note_too_large`, `push_too_large`, `vault_too_large` | **`quota_exceeded`** also lives here |
| 415 | `unsupported_media_type` | body declared as non-JSON |
| 500 | `internal_error` | never leaks internals in production |
| 503 | `auth_unavailable`, `accounts_unexpected_response`, `accounts_user_invalid`, `db_unavailable`, `db_not_configured` | **not** a sign-out |

> The 401-vs-503 split is the rule that prevents sign-in redirect loops. A 503
> must never be retried as "please sign in". See [AUTH.md](AUTH.md).
