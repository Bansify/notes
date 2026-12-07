# Security

Written after the 2026-12 review, so it records what was **wrong** as well as
what is right. Anything unmitigated is stated plainly rather than softened.

---

## Threat model

| Asset | Who could take it |
|---|---|
| A user's notes | another Bansify user (tenant boundary) |
| The session | a hostile page (CSRF), an XSS foothold, a stolen device |
| The account | a token minted for a different Bansify app |
| Availability | an oversized body, a runaway loop, a full quota |

The first row is the one that failed.

---

## Tenant isolation

**Every query is scoped by `session.username`, which the browser cannot set.**
The per-tab selector changes *which* of your own accounts answers, never *whose*
data you can reach.

That guarantee was broken at the storage layer, not the API layer: the `notes`
table was keyed by `id` alone, so `ON CONFLICT(id)` could update another user's
row. See [DATA-MODEL.md](DATA-MODEL.md#the-tenant-key-this-was-a-security-bug).

Defence now in depth:

1. `PRIMARY KEY (username, id)` — the row belongs to exactly one tenant.
2. `ON CONFLICT(username, id)` — the conflict can only match your own row.
3. `WHERE ... AND notes.username = excluded.username` — the update arm cannot
   reach across even if a legacy table slips through.
4. Every read carries `AND username = ?`.

---

## CSRF

Cookie-authenticated writes require an allow-listed `Origin` and a JSON content
type; `Bearer` callers are exempt because a cross-site page cannot attach a
header. Detail in [AUTH.md](AUTH.md#csrf). Tested in
`worker/test/http.test.js`.

## XSS surface

- No `innerHTML` on user-controlled content; note bodies render as React text.
- Image attachments are `data:` URLs from the user's own device.
- The real exposure is **token storage in `localStorage`** — a script that runs
  can read the tokens. Mitigated only by short-lived tokens and revocation.

## Input validation

`validateNote` is the single door:

- id ≤ 128 chars, required;
- title ≤ 500, body ≤ 200 000;
- category/colour must be from the allow-list, else the default;
- tags ≤ 50 × 64 chars; checklist ≤ 200 items;
- attachments ≤ 20 (client caps to 6 × 1 MB), voice memos ≤ 20;
- JSON arrays rejected above their byte caps;
- whole note ≤ 1.5 MB (D1 refuses rows above 2 MB).

`readJson` caps the body from both `content-length` and the actual byte length,
so a lying header does not help.

## SQL

Prepared statements with bound parameters everywhere. `q` in search escapes
`%`, `_` and `\` and uses `ESCAPE '\'`. The only interpolated identifiers are
internal constants (table names in the migration).

## Secrets

The Worker needs **no secrets**. `wrangler.toml` carries bindings and public
vars only; `.dev.vars` is git-ignored and gated on `ENVIRONMENT=development`.
`/health` exposes booleans, never values.

## Availability limits

| Limit | Value | Where |
|---|---|---|
| Per-note JSON | 1.5 MB | `MAX_NOTE_BYTES` |
| Whole-vault PUT | 5 MB | `maxVaultBytes` |
| Push batch | 500 notes + 500 ids | `sync.js` |
| Batch action | 200 ids | `notes.js` |
| Pull page | 1–500 | `sync.js` |
| Legacy vault GET | 1 000 rows, else 413 | `index.js` |
| Quota | 50 MB default | now enforced |

---

## What is *not* protected

Stated so nobody assumes otherwise:

1. **`locked` does nothing.** The field is stored and round-trips, but no code
   enforces it. Do not present it as a lock.
2. **Notes are not end-to-end encrypted.** They are plaintext in D1, readable by
   anyone with database access. (Bansify Drive encrypts its session vault; Notes
   does not encrypt notes.)
3. **Tokens are in `localStorage`.** See above.
4. **Tombstones expire**, so a device offline past the retention window can
   resurrect a deleted note. That is a deliberate retention trade-off.
5. **No rate limiting in this Worker.** It relies on Cloudflare's platform
   limits. Accounts rate-limits its own endpoints; Notes does not.
6. **No per-note collaboration model**, so there is no per-note ACL to get wrong
   — and none to rely on either.
7. **The demo seed content ships in the bundle** and is visible in source. It is
   not secret, but it is not user data either; see the `isUnmodifiedSeedNote`
   filter.
