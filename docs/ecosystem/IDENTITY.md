# Bansify Accounts — the identity hub

The only service every Bansify app depends on. Read from
`Bansify/accounts` at 2026-12-07.

**Stack:** vanilla HTML/CSS/JS web app on Cloudflare Pages; Worker `accounts`
with D1 database `accounts`. No framework, no paid service, self-hostable.

---

## Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/auth/me` | who is signed in, with the six account slots |
| `GET /oauth/authorize` | consent screen, redirects back with `?code` |
| `POST /oauth/decision` | approve/deny |
| `POST /oauth/token` | code → tokens; also refresh |
| `GET /oauth/userinfo` | token → identity |
| `POST /oauth/revoke` | revoke a client's tokens |
| `GET /oauth/authorizations` | list a user's grants |

Rate limiting exists in `auth-rate-limit.ts` for `/oauth/authorize`,
`/oauth/decision`, `/oauth/token`, `/oauth/revoke`.

---

## Cookies

`gothwad_at` (access), `gothwad_rt` (refresh), `gothwad_sid` (session),
`gothwad_sess_*` (per-slot), `gothwad_accounts` (slot index).

Set on `.bansify.com`, so they reach every subdomain — which is why Notes can
forward the browser's cookie header straight to Accounts instead of holding a
session of its own.

---

## Scopes

From `oauth-helpers.ts`:

| Scope | Grants |
|---|---|
| `profile` | name, username, avatar |
| `email` | derived `username@domain` |
| `offline_access` | refresh token |
| `notes` | **read & write your Bansify Notes** |
| `mail` | access your mailbox |
| `drive` / `drive.read` | read/write vs read-only Drive |
| `chat` | Chat messages |
| `account.read` | security and device info |
| `account.profile.write` | edit profile, manage connections |

Notes requests `profile email notes offline_access`.

> A scope being **registered** does not mean the downstream API exists. The
> `docs` repo makes this point explicitly, and it applies here: Accounts lists
> `notes` because Notes exists, but Accounts does not enforce any notes
> permission itself — the Notes Worker does the `client_id` and scope check.

---

## Registered clients

Seeded in `sql/01_core_schema.sql` and added by numbered migrations:

| `client_id` | App | Android package |
|---|---|---|
| `gothwad-meet` | Meet | `com.bansify.meet` |
| `gothwad-mail` | Mail | `com.bansify.mail` |
| `bansify-store` | Store | `com.bansify.store` |
| `gothwad-drive` | Drive | `com.gothwad.drive` |
| **`gothwad-notes`** | **Notes** | — (no Android client yet) |
| `gothwad-calendar` | Calendar | |
| `gothwad-contacts` | Contacts | |
| `gothwad-tube`, `gothwad-chat`, `gothwad-indogram` | Tube, Chat, IndoGram | |
| `gothwad-ai`, `gothwad-files`, `browser` | AI, Files, Browser | |
| `gothwad-accounts-android` | Accounts Android | `com.bansify.accounts` |

Each row carries `redirect_uris`, `allowed_scopes`, `first_party`,
`android_cert_sha256` (release signing hashes — deliberately empty until a
signed build exists, so a debug build cannot impersonate a release), and
`active`.

---

## The rules a client must follow

Distilled from `accounts/README.md`, `docs/OAUTH.md` and the shared patterns in
Mail and Notes:

1. **Public clients use PKCE S256 and no secret.** A secret in a browser or an
   APK is not a secret.
2. **Validate `state`** before exchanging the code.
3. **The redirect URI must match exactly** — scheme, host, port, path, trailing
   slash.
4. **Request only the scopes you need.**
5. **Two base URLs.** Server-to-server calls need a host that reaches the
   Worker (the Custom Domain); the browser needs the sign-in site. Mixing them
   returns the Pages HTML page instead of JSON — the single most common
   integration failure, and it is called out in Mail, Drive and Notes
   independently.
6. **401 means signed out, and nothing else.** A 3xx, HTML, 5xx or timeout is a
   *service* error. Reporting it as 401 produces a sign-in redirect loop.
7. **Forward rotated Set-Cookie headers.** Accounts rotates refresh tokens; drop
   the new cookie and the user is signed out everywhere on the next refresh.
8. **No credentials in browser storage** — Notes is the documented exception.
9. **Scope is not a permission system.** Enforce authorization in your own
   Worker.
10. **Derive the email** from the username; Accounts stores a username, not an
    address.

---

## Multi-account model

Six slots, Google-style. The slot is chosen per request:

```
X-Gothwad-Authuser: 0        header (every API call from the app)
?authuser=0 / ?u=0           query (first hard navigation)
'a'..'f' | username          also accepted upstream
```

Accounts resolves **that slot** without touching the browser-wide "active
account", which is what makes two tabs independent. `authuser.js` in Notes
validates strictly before forwarding.

---

## What Notes implements, precisely

| Accounts rule | Notes implementation |
|---|---|
| `AUTH_HUB_URL` vs `AUTH_SIGNIN_URL` | `worker/src/config.js`, separate and documented |
| 401-only rule | `worker/src/session.js`, tested |
| Rotated cookies forwarded | `keepAccountsCookies` + `forwardUpstreamCookies` |
| Client id + scope check on bearer | `ACCEPTED_NOTES_OAUTH_CLIENT_IDS`, `NOTES_OAUTH_SCOPE` |
| 60 s verification cache | KV `VAULT`, keyed `acct:sha256(token)` |
| Per-tab selector | `worker/src/authuser.js`, tested |
| Username validation | `^[a-z0-9][a-z0-9._-]{0,63}$` |
| Exact redirect URI | `https://notes.bansify.com/oauth/callback` |
| No credentials in browser storage | ✗ **diverges** — tokens in `localStorage` |
