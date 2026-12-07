/**
 * Bansify Notes API — Cloudflare Worker
 *
 * Live at https://api.notes.bansify.com (and notes.bansify.workers.dev).
 *
 * Routes:
 *   GET    /health                public health check (also pings D1)
 *   GET    /api/vault?user=<id>   read the caller's vault
 *   PUT    /api/vault             write the caller's vault
 *   DELETE /api/vault?user=<id>   drop the caller's vault
 *
 * Storage: D1 (`notes` database, table `vaults`). The KV namespace
 * `bansifynotes-vault` stays bound as VAULT for a future read cache.
 *
 * Auth today is a shared bearer token (env.NOTES_API_TOKEN). Until that secret
 * is set, every vault route answers 503, so a freshly deployed worker cannot be
 * used to write to D1. Replace this with Bansify Account SSO token verification
 * (accounts.bansify.com, OAuth 2.0 + PKCE) when the account flow is wired up.
 */

const ALLOWED_ORIGINS = [
  'https://notes.bansify.com',
  'https://bansifynotes.pages.dev',
  'http://localhost:3000',
  'http://localhost:5173',
];

const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB vault cap

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin) },
  });
}

function authorized(request, env) {
  if (!env.NOTES_API_TOKEN) return 'unconfigured';
  const header = request.headers.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || token !== env.NOTES_API_TOKEN) return 'denied';
  return 'ok';
}

function readUser(url, request) {
  const raw = (url.searchParams.get('user') || request.headers.get('X-Bansify-User') || '')
    .trim()
    .toLowerCase();
  return /^[a-z0-9._@-]{3,80}$/.test(raw) ? raw : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (path === '/' || path === '/health') {
      let db = 'unknown';
      try {
        const row = await env.DB.prepare('SELECT 1 AS ok').first();
        db = row && row.ok === 1 ? 'ok' : 'unexpected';
      } catch (err) {
        db = `error: ${err.message}`;
      }
      return json(
        {
          ok: db === 'ok',
          service: 'bansify-notes',
          version: '0.2.0',
          storage: 'd1:notes/vaults',
          db,
          auth: env.NOTES_API_TOKEN ? 'shared-token' : 'not-configured',
          time: new Date().toISOString(),
        },
        db === 'ok' ? 200 : 503,
        origin,
      );
    }

    if (path !== '/api/vault') {
      return json({ ok: false, error: 'not_found' }, 404, origin);
    }

    const auth = authorized(request, env);
    if (auth === 'unconfigured') {
      return json(
        { ok: false, error: 'auth_not_configured', hint: 'set the NOTES_API_TOKEN secret' },
        503,
        origin,
      );
    }
    if (auth === 'denied') {
      return json({ ok: false, error: 'unauthorized' }, 401, origin);
    }

    // The vault is keyed by the caller. With SSO this becomes the account id.
    const user = readUser(url, request);
    if (!user) {
      return json({ ok: false, error: 'invalid_user' }, 400, origin);
    }

    if (request.method === 'GET') {
      const row = await env.DB.prepare(
        'SELECT payload, updated_at FROM vaults WHERE user = ?',
      )
        .bind(user)
        .first();
      if (!row) return json({ ok: true, user, vault: null }, 200, origin);
      return json(
        { ok: true, user, updatedAt: row.updated_at, vault: JSON.parse(row.payload) },
        200,
        origin,
      );
    }

    if (request.method === 'PUT') {
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) {
        return json({ ok: false, error: 'vault_too_large', limit: MAX_BODY_BYTES }, 413, origin);
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return json({ ok: false, error: 'invalid_json' }, 400, origin);
      }
      if (!parsed || !Array.isArray(parsed.notes)) {
        return json({ ok: false, error: 'invalid_vault', expected: '{ notes: [] }' }, 400, origin);
      }
      const updatedAt = new Date().toISOString();
      const payload = JSON.stringify(parsed);
      await env.DB.prepare(
        `INSERT INTO vaults (user, payload, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      )
        .bind(user, payload, updatedAt)
        .run();
      return json({ ok: true, user, updatedAt, notes: parsed.notes.length }, 200, origin);
    }

    if (request.method === 'DELETE') {
      const res = await env.DB.prepare('DELETE FROM vaults WHERE user = ?').bind(user).run();
      return json({ ok: true, user, deleted: res.meta ? res.meta.changes : 0 }, 200, origin);
    }

    return json({ ok: false, error: 'method_not_allowed' }, 405, origin);
  },
};
