/**
 * Bansify Notes API — Cloudflare Worker
 *
 * Scaffold for the notes sync backend. Routes:
 *   GET  /health          public health check
 *   GET  /api/vault       read the caller's vault (auth required)
 *   PUT  /api/vault       write the caller's vault (auth required)
 *
 * Auth today is a shared bearer token (env.NOTES_API_TOKEN). Until that secret
 * is set, every vault route answers 503, so a freshly deployed worker cannot be
 * used to write to KV. Swap this for Bansify Account SSO token verification
 * (accounts.bansify.com, OAuth 2.0 + PKCE) when the account flow is wired up.
 */

const ALLOWED_ORIGINS = [
  'https://bansifynotes.pages.dev',
  'http://localhost:3000',
  'http://localhost:5173',
];

const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB vault cap

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (path === '/' || path === '/health') {
      return json(
        {
          ok: true,
          service: 'bansify-notes',
          version: '0.1.0',
          auth: env.NOTES_API_TOKEN ? 'shared-token' : 'not-configured',
          time: new Date().toISOString(),
        },
        200,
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
    const user = (url.searchParams.get('user') || request.headers.get('X-Bansify-User') || '')
      .trim()
      .toLowerCase();
    if (!/^[a-z0-9._@-]{3,80}$/.test(user)) {
      return json({ ok: false, error: 'invalid_user' }, 400, origin);
    }
    const key = `vault:${user}`;

    if (request.method === 'GET') {
      const stored = await env.VAULT.get(key);
      if (!stored) return json({ ok: true, user, vault: null }, 200, origin);
      return new Response(stored, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin) },
      });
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
      const record = JSON.stringify({ user, vault: parsed, updatedAt: new Date().toISOString() });
      await env.VAULT.put(key, record);
      return json({ ok: true, user, updatedAt: JSON.parse(record).updatedAt }, 200, origin);
    }

    return json({ ok: false, error: 'method_not_allowed' }, 405, origin);
  },
};
