/**
 * Bansify Notes API — Cloudflare Worker
 *
 * Live at https://api.notes.bansify.com (and notes.bansify.workers.dev).
 *
 * Routes:
 *   GET    /health          public health check (pings D1)
 *   GET    /api/vault       the caller's vault
 *   PUT    /api/vault       write the caller's vault  ({ notes: [] }, 5 MB cap)
 *   DELETE /api/vault       drop the caller's vault
 *
 * Auth: a Bansify Account access token (OAuth 2.0 + PKCE, public client
 * `gothwad-notes`). The token is verified with Accounts' /oauth/userinfo on
 * every call — no shared secret exists in this worker, and the browser never
 * chooses the user id: the token's `sub` does. A short KV cache (60 s) keeps
 * the upstream verification off the hot path without trusting a stale token
 * for long.
 *
 * Storage: D1 (`notes` database, table `vaults`).
 */

const ALLOWED_ORIGINS = [
  'https://notes.bansify.com',
  'https://bansifynotes.pages.dev',
  'http://localhost:3000',
  'http://localhost:5173',
];

const CLIENT_ID = 'gothwad-notes';
const REQUIRED_SCOPE = 'notes';
const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB vault cap
const VERIFY_CACHE_SECONDS = 60;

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

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer ([^\s]+)$/i.exec(header);
  return match ? match[1] : null;
}

/**
 * Verifies the caller's Bansify Account token with the Accounts provider.
 * Returns { user } on success or { error, status } on failure.
 */
async function verifyAccountToken(request, env) {
  const token = bearerToken(request);
  if (!token) return { error: 'missing_token', status: 401 };

  const authBase = (env.AUTH_HUB_URL || 'https://api.bansify.com').replace(/\/+$/, '');
  const cacheKey = `acct:${await sha256Hex(token)}`;

  if (env.VAULT) {
    try {
      const cached = await env.VAULT.get(cacheKey);
      if (cached) return { user: JSON.parse(cached).user, cached: true };
    } catch {
      // A cache miss is never a failure; fall through to the provider.
    }
  }

  let response;
  try {
    response = await fetch(`${authBase}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
  } catch {
    return { error: 'auth_unavailable', status: 503 };
  }
  if (response.status === 401 || response.status === 400) {
    return { error: 'invalid_token', status: 401 };
  }
  if (!response.ok) return { error: 'auth_unavailable', status: 503 };

  const info = await response.json().catch(() => null);
  if (!info || typeof info.sub !== 'string' || !info.sub) {
    return { error: 'invalid_token', status: 401 };
  }
  if (info.client_id && info.client_id !== CLIENT_ID) {
    return { error: 'wrong_client', status: 403 };
  }
  const scopes = String(info.scope || '').split(/\s+/).filter(Boolean);
  if (!scopes.includes(REQUIRED_SCOPE)) {
    return { error: 'missing_scope', status: 403 };
  }

  const user = info.sub.toLowerCase();
  if (env.VAULT) {
    try {
      await env.VAULT.put(cacheKey, JSON.stringify({ user }), {
        expirationTtl: VERIFY_CACHE_SECONDS,
      });
    } catch {
      // Caching is best-effort only.
    }
  }
  return { user };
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
          version: '0.3.0',
          storage: 'd1:notes/vaults',
          db,
          auth: 'bansify-account-oauth-pkce',
          client_id: CLIENT_ID,
          time: new Date().toISOString(),
        },
        db === 'ok' ? 200 : 503,
        origin,
      );
    }

    if (path !== '/api/vault') {
      return json({ ok: false, error: 'not_found' }, 404, origin);
    }

    const auth = await verifyAccountToken(request, env);
    if (auth.error) {
      return json({ ok: false, error: auth.error }, auth.status, origin);
    }
    const user = auth.user;

    if (request.method === 'GET') {
      const row = await env.DB.prepare(
        'SELECT payload, updated_at FROM vaults WHERE user = ?',
      )
        .bind(user)
        .first();
      if (!row) return json({ ok: true, user, vault: null, updatedAt: null }, 200, origin);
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
