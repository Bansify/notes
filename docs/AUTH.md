# Authentication and identity

Notes has **no identity of its own**. No password, no user table, no session
minting, no shared secret in the repository. Every request is resolved against
Bansify Accounts.

---

## The one rule that matters

> **401 means *only* "signed out".
> Every other Accounts failure is a 503 with its own code — never a 401.**

Why: a 401 sends the browser to the Accounts chooser. If a routing problem, a
timeout or an HTML page from the wrong host were reported as 401, the user would
bounce to sign-in, come back, bounce again — a redirect loop with no error
message anywhere.

`worker/src/session.js` implements it:

| Upstream result | Notes returns |
|---|---|
| Accounts `401` / `403` | **401** `unauthenticated` + `signinUrl` |
| `authenticated: false` in a valid body | 401 `unauthenticated` |
| 3xx, HTML, malformed JSON, missing `authenticated` | **503** `accounts_unexpected_response` |
| 5xx, network failure, 5s timeout | **503** `auth_unavailable` |
| Signed in, but username unusable | **503** `accounts_user_invalid` |

Tested in `worker/test/session.test.js` (*"a broken Accounts handoff is a 503,
never a 401"*).

---

## Two paths

### Cookie path (the web app)

The browser sends `.bansify.com` session cookies to the Worker, which forwards
them to Accounts:

```
GET {AUTH_HUB_URL}/api/auth/me
Cookie: <browser's cookies>
X-Gothwad-Authuser: <selector>
```

Accounts must be reached on its **Custom Domain** (`https://api.bansify.com`).
Calling `accounts.bansify.com` server-to-server returns the Pages HTML page and
produces exactly the `accounts_unexpected_response` above. This is why there are
two config variables:

| Variable | Purpose |
|---|---|
| `AUTH_HUB_URL` | server-to-server base (`/api/auth/me`, `/oauth/userinfo`) |
| `AUTH_SIGNIN_URL` | browser-facing links only (sign-in redirect, account URL) |

### Bearer path (native, and the web OAuth client)

```
GET {AUTH_HUB_URL}/oauth/userinfo
Authorization: Bearer <access token>
```

The token must have been minted for **this** app. The Worker rejects a token
whose `client_id`/`aud` is not `gothwad-notes` or `bansify-notes` with
**403 `insufficient_scope`**, and likewise a token without the `notes` scope.

> A token for another Bansify app is a 403, never a session. That is the whole
> point of the check.

### Verification cache

Bearer verifications are cached in KV (`VAULT`) for **60 seconds**, keyed by
`sha256(token)`. A cache miss is never a failure — it falls through to Accounts.

---

## Per-tab account selection

Up to six accounts can be signed in at once. Each tab owns one slot:

```
/u/0  →  X-Gothwad-Authuser: 0
/u/1  →  X-Gothwad-Authuser: 1
```

`worker/src/authuser.js` normalises the selector to `"0"`–`"5"`, a slot letter
`a`–`f`, or a username (`^[a-z0-9][a-z0-9._-]{0,63}$`). Anything else returns
`null` and is **never forwarded upstream**.

Header is checked first, then `?authuser=` / `?u=`, so a first hard navigation
works before the app has booted.

---

## Email is derived, not stored

Accounts stores a **username** only. Notes derives:

```
email = `${username}@${APP_DOMAIN}`     // pawan@bansify.com
```

The username is validated against `^[a-z0-9][a-z0-9._-]{0,63}$` before it is
used in a query or an address, so it cannot be shaped into anything else.

---

## OAuth 2.0 + PKCE (S256)

`src/services/oauth.ts` is a public client — no secret, because a secret in a
browser is not a secret.

```
GET  {AUTH_BASE}/oauth/authorize     → consent, redirects back with ?code
POST {AUTH_BASE}/oauth/token         → code + verifier → tokens; refresh
GET  {AUTH_BASE}/oauth/userinfo      → who is signed in
POST {AUTH_BASE}/oauth/revoke        → sign out this client
```

| Setting | Value |
|---|---|
| `CLIENT_ID` | `gothwad-notes` |
| Scope | `profile email notes offline_access` |
| Redirect | `{origin}/oauth/callback` |
| Challenge | `base64url(sha256(verifier))`, 43 chars, S256 |

The callback is served as a **static page**, not the SPA shell —
`public/_redirects` and the Vite dev middleware both keep `/oauth/callback`
away from the app, and the service worker's `navigateFallbackDenylist` excludes
both `/api/` and `/oauth/`.

### Token storage

Tokens live in `localStorage` under `bansify_notes_tokens_v1`, because the app
must survive a reload and work offline.

> **This is the weakest point in the auth design.** A XSS foothold can read
> `localStorage`, and the Accounts project's own convention is *"no session or
> OAuth credentials in browser storage"*. Notes diverges deliberately to support
> offline use. Mitigations that do exist: no `innerHTML` on user content, a
> strict CSP-able static shell, and revocable, short-lived tokens. See
> [ecosystem/OPEN-QUESTIONS.md](ecosystem/OPEN-QUESTIONS.md#1-notes-stores-oauth-tokens-in-localstorage).

---

## CSRF

The session can be a cookie, so a cross-site `POST` would carry it. Every write
therefore goes through `assertSafeWrite`:

1. A `Bearer` token exempts the request — a page on another origin cannot attach
   one.
2. Otherwise `Origin` must be in `allowedOrigins` (`NOTES_URL`,
   `https://bansifynotes.pages.dev`, plus `ALLOWED_ORIGINS`), else
   `403 bad_origin`.
3. If a `content-type` is declared it must be `application/json` — an HTML form
   cannot send that. A bodiless `DELETE` is allowed, because forms cannot send
   `DELETE`.

CORS mirrors this: `Access-Control-Allow-Origin` is only ever the request's own
origin when it is allow-listed, `Vary: Origin` always set, and credentials
allowed only for those origins.

---

## Rotated cookies are forwarded

Accounts can rotate its refresh token and send new `Set-Cookie` headers. Dropping
them would leave the browser holding a revoked token and sign the user out
everywhere. `session.js` remembers Accounts' cookies on the request
(`keepAccountsCookies`, only `gothwad_*` / `bansify_*`) and `index.js` appends
each one to the response.

---

## The dev bypass

```toml
# .dev.vars (git-ignored)
ENVIRONMENT=development
DEV_AUTH_USERNAME=pawan
```

Honoured **only** when `ENVIRONMENT=development`. Production sets
`ENVIRONMENT=production` in `wrangler.toml`, so the live Worker has no bypass
even if a `.dev.vars` file were somehow present. `/health` reports
`configured.devAuth` as a boolean so you can verify it is off.
