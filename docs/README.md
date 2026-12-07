# Bansify Notes — Documentation

This folder is the **durable record** of how Bansify Notes works and where it
sits in the wider Bansify ecosystem. It exists so that nothing has to be
re-derived from scratch: what the storage layer guarantees, what the sync
protocol promises, what is known to be broken or missing, and which sibling
repositories own the rest of the picture.

Written 2026-12-07 against commit `81eacc8` on `main` and the fixes on branch
`arena/7c88eb06-notes`. Every claim marked *verified* was checked by running the
code, not by reading it.

---

## Read in this order

| # | Document | What it answers |
|---|---|---|
| 1 | [ARCHITECTURE.md](ARCHITECTURE.md) | How the app, Worker and D1 fit together; the request lifecycle |
| 2 | [SYNC.md](SYNC.md) | The push/pull protocol, the cursor format, conflict resolution |
| 3 | [DATA-MODEL.md](DATA-MODEL.md) | Every table, every field, the tenant key, and why it is shaped this way |
| 4 | [API.md](API.md) | All 21 endpoints, request/response shapes, error codes |
| 5 | [AUTH.md](AUTH.md) | Bansify Accounts integration: cookie vs bearer, the 401 rule, scopes |
| 6 | [SECURITY.md](SECURITY.md) | Threat model, CSRF, tenant isolation, quota, what is *not* protected |
| 7 | [OPERATIONS.md](OPERATIONS.md) | Deploy, configure, migrate, roll back, verify |
| 8 | [TESTING.md](TESTING.md) | How to run the suites, what is covered, what still is not |
| 9 | [FIXES-2026-12.md](FIXES-2026-12.md) | The five bugs found in review, their root causes and fixes |

## The ecosystem

| Document | What it answers |
|---|---|
| [ecosystem/README.md](ecosystem/README.md) | Map of all 32 Bansify repositories and how they relate |
| [ecosystem/IDENTITY.md](ecosystem/IDENTITY.md) | Bansify Accounts as the identity hub — the one shared dependency |
| [ecosystem/CONVENTIONS.md](ecosystem/CONVENTIONS.md) | The house rules every Bansify app follows (and where Notes breaks them) |
| [ecosystem/OPEN-QUESTIONS.md](ecosystem/OPEN-QUESTIONS.md) | Known inconsistencies between repos, with evidence |

---

## The 60-second version

Bansify Notes is a **local-first** notes app. The vault lives in `localStorage`
and the app works with no network at all. Signing in with a Bansify Account adds
**two-way sync** through a Cloudflare Worker backed by D1 — the same native stack
as Bansify Mail, with no Supabase and no vendor lock-in.

```
Browser (React 19 + Vite + Tailwind 4)
  │  localStorage = source of truth on this device
  │
  ├─ same-origin /api ─────────► Notes Worker (Cloudflare) ──► D1 `notes`
  │                                │
  └─ /oauth/callback ──────────────┴──► Bansify Accounts (identity)
```

Three rules explain most of the code:

1. **Local-first.** Every edit lands in `localStorage` first. Sync is an
   optimisation, never a precondition for using the app.
2. **401 means *only* signed out.** Every other Accounts failure is a 503 with
   its own code, so a broken identity handoff never causes a sign-in redirect
   loop.
3. **The server is the arbiter of time.** Client timestamps are hints; the
   server clamps them. It is the only way last-write-wins can be trusted.

---

## Related repositories

Notes depends on **one** sibling: [`Bansify/accounts`](https://github.com/Bansify/accounts).
It borrows patterns from [`Bansify/mail`](https://github.com/Bansify/mail) and
[`Bansify/browser`](https://github.com/Bansify/browser) but shares no code with
them. See [ecosystem/README.md](ecosystem/README.md) for the full map.

---

## Maintaining these docs

- Update the doc **in the same change** as the code it describes. A doc that
  drifts is worse than no doc, because it is trusted.
- Mark claims that were *run* as verified; mark the rest as read-from-source.
  The distinction saved this review from repeating a wrong conclusion.
- When something is intentionally incomplete, write it in
  [OPEN-QUESTIONS.md](ecosystem/OPEN-QUESTIONS.md) rather than leaving a silent
  gap.
