// =============================================================================
// Bansify Notes Worker: one Worker, REST API under /api/*.
//
// Live at https://api.notes.bansify.com (and notes.bansify.workers.dev).
// Optionally routed on notes.bansify.com/api/* for same-origin calls, exactly
// like Mail (mail.bansify.com/api/*). The browser prefers same-origin /api
// and falls back to this host.
//
// Storage is Cloudflare D1 (`env.DB`, database `notes`). Zero Supabase —
// the same native stack as Bansify Mail and Browser, so one Bansify Account
// unlocks every app with no vendor lock-in.
//
// Endpoints (all JSON; all need a signed-in Accounts session except /health):
//   GET    /health                          public: D1 readiness + config booleans
//   GET    /api/session?meta=0              identity only (one Accounts call, no D1)
//   GET    /api/session                     identity + vault stats in one response
//   GET    /api/session/meta                deferred stats (counts, quota, settings)
//   GET    /api/notes?filter=&q=&limit=&before=   list (search + pagination)
//   GET    /api/notes/:id                   one note
//   POST   /api/notes                       create a note
//   PATCH  /api/notes/:id                   update a note (partial)
//   DELETE /api/notes/:id                   trash, then tombstone on second delete
//   POST   /api/notes/:id/restore           un-trash a note
//   POST   /api/notes/batch                 { ids[], action } pin/archive/trash/...
//   DELETE /api/notes/trash                 empty Trash (tombstone all trashed)
//   GET    /api/settings                    sync prefs + retention + quota
//   PATCH  /api/settings                    { syncEnabled?, autoSync?, retentionDays? }
//   POST   /api/sync/push                   { device, notes[], deletedIds[] }
//   GET    /api/sync/pull?since=&limit=     changes since a cursor (incl. tombstones)
//   GET    /api/vault                       legacy whole-vault read (compat shim)
//   PUT    /api/vault                       legacy whole-vault write (compat shim)
//   DELETE /api/vault                       tombstone the whole vault
//
// Auth: Bansify Accounts, two paths (see session.js) — cookie session for the
// web app, OAuth bearer for native clients. 401 means ONLY "signed out";
// every other Accounts failure is a 503 with its own code, never a 401.
// =============================================================================

import { readConfig, configStatus } from './config.js';
import { Db } from './db.js';
import { corsHeaders, errorResponse, HttpError, json, assertSafeWrite, readJson } from './http.js';
import { resolveSession, signinBaseUrl, takeUpstreamCookies } from './session.js';
import {
  validateNote,
  upsertNote,
  getNote,
  listNotes,
  countNotes,
  deleteNote,
  restoreNote,
  batchNotes,
  emptyTrash,
  purgeTombstones,
  rowToNote,
} from './notes.js';
import { getSettings, updateSettings } from './settings.js';
import { syncPush, syncPull } from './sync.js';

async function requireSession(request, env, config) {
  const session = await resolveSession(request, env, config);
  if (!session) {
    throw new HttpError(401, 'unauthenticated', 'Please sign in.', {
      signinUrl: signinBaseUrl(config),
    });
  }
  return session;
}

function withCors(response, request, config) {
  const origin = request.headers.get('Origin') || '';
  const headers = corsHeaders(origin, config);
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

/** Copies rotated Accounts cookies back to the browser (see session.js). */
function forwardUpstreamCookies(request, response) {
  for (const cookie of takeUpstreamCookies(request)) {
    response.headers.append('Set-Cookie', cookie);
  }
  return response;
}

function identityPayload(config, session) {
  return {
    ok: true,
    authenticated: true,
    user: {
      username: session.username,
      email: session.email,
      name: session.name,
      firstName: session.firstName,
      lastName: session.lastName,
      avatarUrl: session.avatarUrl,
    },
    authuser: session.authuser,
    activeId: session.activeId,
    accounts: session.accounts,
    accountUrl: session.accountUrl,
    accountsWebOrigin: session.accountsWebOrigin,
    source: session.source,
    signinUrl: signinBaseUrl(config),
  };
}

async function metaPayload(env, config, session) {
  const db = await Db.from(env);
  const [counts, settings] = await Promise.all([
    countNotes(db, session.username),
    getSettings(db, session.username),
  ]);
  return {
    authuser: session.authuser,
    counts,
    settings,
    quota: {
      usedBytes: counts.bytes,
      quotaBytes: settings.quotaBytes,
      remainingBytes: Math.max(settings.quotaBytes - counts.bytes, 0),
    },
  };
}

async function handleSession(request, env, config, url) {
  const session = await requireSession(request, env, config);
  const identity = identityPayload(config, session);
  if (url.searchParams.get('meta') === '0') {
    return json(identity);
  }
  const meta = await metaPayload(env, config, session);
  return json({ ...identity, meta: true, ...meta });
}

async function handleSessionMeta(request, env, config) {
  const session = await requireSession(request, env, config);
  const meta = await metaPayload(env, config, session);
  return json({ ok: true, authenticated: true, meta: true, ...meta });
}

async function handleNotes(request, env, config, url, path) {
  const session = await requireSession(request, env, config);
  const db = await Db.from(env);
  const username = session.username;

  // GET /api/notes — list with filter/search/pagination
  if (path === '/api/notes' && request.method === 'GET') {
    const { notes, nextCursor } = await listNotes(db, username, {
      filter: url.searchParams.get('filter') || 'all',
      q: (url.searchParams.get('q') || '').slice(0, 200),
      limit: url.searchParams.get('limit') || 100,
      before: url.searchParams.get('before') || null,
    });
    return json({ ok: true, notes, nextCursor });
  }

  // POST /api/notes — create
  if (path === '/api/notes' && request.method === 'POST') {
    assertSafeWrite(request, config);
    const body = await readJson(request, config.maxNoteBytes);
    const note = validateNote(body?.note ?? body);
    const settings = await getSettings(db, username);
    await upsertNote(db, username, note, { quotaBytes: settings.quotaBytes });
    return json({ ok: true, note: await getNote(db, username, note.id) }, 201);
  }

  // POST /api/notes/batch
  if (path === '/api/notes/batch' && request.method === 'POST') {
    assertSafeWrite(request, config);
    const body = await readJson(request, 64 * 1024);
    const result = await batchNotes(db, username, Array.isArray(body?.ids) ? body.ids : [], body?.action);
    return json({ ok: true, ...result });
  }

  // DELETE /api/notes/trash — empty trash
  if (path === '/api/notes/trash' && request.method === 'DELETE') {
    assertSafeWrite(request, config);
    const deleted = await emptyTrash(db, username);
    return json({ ok: true, deleted });
  }

  const noteMatch = /^\/api\/notes\/([^/]+)(\/restore)?$/.exec(path);
  if (noteMatch) {
    const id = decodeURIComponent(noteMatch[1]);
    const isRestore = noteMatch[2] === '/restore';

    if (request.method === 'GET' && !isRestore) {
      const note = await getNote(db, username, id);
      if (!note) throw new HttpError(404, 'note_not_found', 'Note not found.');
      return json({ ok: true, note });
    }

    if (request.method === 'PATCH' && !isRestore) {
      assertSafeWrite(request, config);
      const existing = await getNote(db, username, id);
      if (!existing) throw new HttpError(404, 'note_not_found', 'Note not found.');
      const body = await readJson(request, config.maxNoteBytes);
      const patch = body?.note ?? body ?? {};
      const merged = validateNote({ ...existing, ...patch, id });
      const settings = await getSettings(db, username);
      await upsertNote(db, username, merged, { quotaBytes: settings.quotaBytes });
      return json({ ok: true, note: await getNote(db, username, id) });
    }

    if (request.method === 'DELETE' && !isRestore) {
      assertSafeWrite(request, config);
      const result = await deleteNote(db, username, id);
      if (!result) throw new HttpError(404, 'note_not_found', 'Note not found.');
      return json({ ok: true, ...result });
    }

    if (request.method === 'POST' && isRestore) {
      assertSafeWrite(request, config);
      const ok = await restoreNote(db, username, id);
      if (!ok) throw new HttpError(404, 'note_not_found', 'Note not found.');
      return json({ ok: true, note: await getNote(db, username, id) });
    }
  }

  throw new HttpError(404, 'not_found', 'Route not found.');
}

async function handleSettings(request, env, config) {
  const session = await requireSession(request, env, config);
  const db = await Db.from(env);

  if (request.method === 'GET') {
    const settings = await getSettings(db, session.username);
    const counts = await countNotes(db, session.username);
    return json({
      ok: true,
      settings,
      quota: {
        usedBytes: counts.bytes,
        quotaBytes: settings.quotaBytes,
        remainingBytes: Math.max(settings.quotaBytes - counts.bytes, 0),
      },
    });
  }

  if (request.method === 'PATCH') {
    assertSafeWrite(request, config);
    const body = await readJson(request, 16 * 1024);
    const settings = await updateSettings(db, session.username, body || {});
    return json({ ok: true, settings });
  }

  throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
}

async function handleSync(request, env, config, url, path) {
  const session = await requireSession(request, env, config);
  const db = await Db.from(env);

  if (path === '/api/sync/push' && request.method === 'POST') {
    assertSafeWrite(request, config);
    const body = await readJson(request, config.maxVaultBytes);
    const settings = await getSettings(db, session.username);
    const result = await syncPush(db, session.username, body || {}, { quotaBytes: settings.quotaBytes });
    return json({ ok: true, ...result });
  }

  if (path === '/api/sync/pull' && request.method === 'GET') {
    const result = await syncPull(
      db,
      session.username,
      url.searchParams.get('since') || null,
      url.searchParams.get('limit') || 200,
    );
    return json({ ok: true, ...result });
  }

  throw new HttpError(404, 'not_found', 'Route not found.');
}

// ---------------------------------------------------------------------------
// Legacy whole-vault endpoints (compat shim for older app versions).
// Backed by the per-note table, so old and new clients share one truth.
// ---------------------------------------------------------------------------

async function handleVault(request, env, config) {
  const session = await requireSession(request, env, config);
  const db = await Db.from(env);
  const username = session.username;

  if (request.method === 'GET') {
    // Include trashed/archived too: the vault is the whole truth, not a view.
    // Capped: this is a legacy compat shim and used to materialise the entire
    // account (and its base64 attachments) in memory with no limit at all.
    const VAULT_ROW_CAP = 1000;
    const all = await db.all(
      'SELECT * FROM notes WHERE username = ? AND deleted = 0 ORDER BY updated_at DESC LIMIT ?',
      username,
      VAULT_ROW_CAP + 1,
    );
    if (all.length > VAULT_ROW_CAP) {
      throw new HttpError(
        413,
        'vault_too_large',
        'This account is too large for the legacy vault endpoint. Use /api/notes or /api/sync/pull.',
        { limit: VAULT_ROW_CAP },
      );
    }
    const updatedAt = all.length > 0 ? all[0].updated_at : null;
    return json({ ok: true, user: username, updatedAt, vault: { notes: all.map(rowToNote) } });
  }

  if (request.method === 'PUT') {
    assertSafeWrite(request, config);
    const raw = await request.text();
    if (raw.length > config.maxVaultBytes) {
      throw new HttpError(413, 'vault_too_large', 'Vault is too large.', { limit: config.maxVaultBytes });
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'invalid_json', 'Request body is not valid JSON.');
    }
    if (!parsed || !Array.isArray(parsed.notes)) {
      throw new HttpError(400, 'invalid_vault', 'Expected { notes: [] }.');
    }
    const settings = await getSettings(db, username);
    let written = 0;
    for (const rawNote of parsed.notes.slice(0, 1000)) {
      const note = validateNote(rawNote);
      if (await upsertNote(db, username, note, { quotaBytes: settings.quotaBytes })) written += 1;
    }
    const cursorRow = await db.first('SELECT MAX(updated_at) AS cursor FROM notes WHERE username = ?', username);
    return json({ ok: true, user: username, updatedAt: cursorRow?.cursor ?? null, notes: written });
  }

  if (request.method === 'DELETE') {
    assertSafeWrite(request, config);
    const nowIso = new Date().toISOString();
    const res = await db.run(
      'UPDATE notes SET deleted = 1, trashed = 0, updated_at = ? WHERE username = ? AND deleted = 0',
      nowIso,
      username,
    );
    return json({ ok: true, user: username, deleted: res.meta?.changes ?? 0 });
  }

  throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
}

/**
 * When retention is worth its round-trips: right after tombstones are created,
 * or at most once per UTC day as a fallback for a user who never empties Trash.
 * An in-memory stamp is per-isolate and approximate on purpose — retention is
 * housekeeping, not a guarantee.
 */
const lastRetentionRun = new Map();
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

function shouldRunRetention(request, path) {
  if (request.method === 'GET') return false;
  const isEmptyTrash = path === '/api/notes/trash' && request.method === 'DELETE';
  const isDelete = request.method === 'DELETE' && path.startsWith('/api/notes/');
  if (isEmptyTrash || isDelete) return true;
  const key = request.headers.get('x-gothwad-authuser') || 'default';
  const last = lastRetentionRun.get(key) ?? 0;
  const now = Date.now();
  if (now - last < RETENTION_INTERVAL_MS) return false;
  lastRetentionRun.set(key, now);
  return true;
}

export default {
  async fetch(request, env) {
    const config = readConfig(env);
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (request.method === 'OPTIONS') {
        return withCors(new Response(null, { status: 204 }), request, config);
      }

      if (path === '/' || path === '/health') {
        let dbStatus = 'unknown';
        let tables = 0;
        try {
          const row = await env.DB.prepare('SELECT 1 AS ok').first();
          dbStatus = row && row.ok === 1 ? 'ok' : 'unexpected';
          const count = await env.DB.prepare(
            "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('notes', 'notes_settings', 'vaults')",
          ).first();
          tables = Number(count?.n || 0);
        } catch (err) {
          dbStatus = `error: ${err.message}`;
        }
        const ready = dbStatus === 'ok';
        return withCors(
          json(
            {
              ok: ready,
              service: 'bansify-notes',
              version: '0.4.0',
              storage: 'd1:notes/notes',
              db: dbStatus,
              database: { bound: Boolean(env.DB), ready, tables },
              configured: configStatus(env),
              auth: 'bansify-account-cookie-or-oauth-pkce',
              client_id: 'gothwad-notes',
              time: new Date().toISOString(),
            },
            ready ? 200 : 503,
          ),
          request,
          config,
        );
      }

      let response;
      if (path === '/api/session') {
        response = await handleSession(request, env, config, url);
      } else if (path === '/api/session/meta') {
        response = await handleSessionMeta(request, env, config);
      } else if (path === '/api/settings') {
        response = await handleSettings(request, env, config);
      } else if (path === '/api/sync/push' || path === '/api/sync/pull') {
        response = await handleSync(request, env, config, url, path);
      } else if (path === '/api/vault') {
        response = await handleVault(request, env, config);
      } else if (path === '/api/notes' || path.startsWith('/api/notes/')) {
        response = await handleNotes(request, env, config, url, path);
      } else {
        throw new HttpError(404, 'not_found', 'Route not found.');
      }

      // Retention: purge tombstones past the window (best-effort, never blocks).
      //
      // This used to run on EVERY non-GET request and re-resolve the session
      // plus the settings first — two or three extra Accounts/D1 round-trips
      // per write, for work that only matters once a day. It is now keyed to
      // the request that actually creates tombstones (empty Trash) and to a
      // once-per-day fallback, so the cost is paid when it can do something.
      if (response.ok && shouldRunRetention(request, path)) {
        try {
          const session = await resolveSession(request, env, config).catch(() => null);
          if (session) {
            const db = await Db.from(env);
            const settings = await getSettings(db, session.username);
            await purgeTombstones(db, session.username, settings.retentionDays);
          }
        } catch {
          // Retention is best-effort only.
        }
      }

      return forwardUpstreamCookies(request, withCors(response, request, config));
    } catch (err) {
      return withCors(errorResponse(err, config), request, config);
    }
  },
};
