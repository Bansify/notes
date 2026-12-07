// =============================================================================
// Small HTTP helpers: JSON replies, errors, CORS and the CSRF origin check.
//
// Why the CSRF check: the session can be a cookie (Accounts sets cookies on
// .bansify.com, so they reach this Worker on notes.bansify.com). Any site could
// try to POST to /api/notes and the browser would attach the cookie. So for
// every write we require the Origin header to be one of our own origins —
// unless the caller sends a Bearer token, which a page on another site cannot
// attach on its own. Same rule as Bansify Mail (worker/src/http.ts).
// =============================================================================

export class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.extra = extra || {};
  }
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

export function errorResponse(err, config) {
  if (err instanceof HttpError) {
    return json({ ok: false, error: err.code, message: err.message, ...err.extra }, err.status);
  }
  // Never leak internals. Full error goes to the Worker log (no secrets in it).
  console.error('unhandled_error', err instanceof Error ? err.message : String(err));
  return json(
    {
      ok: false,
      error: 'internal_error',
      message: 'Something went wrong. Please try again.',
      ...(config && config.isProduction ? {} : { debug: err instanceof Error ? err.message : String(err) }),
    },
    500,
  );
}

export function corsHeaders(origin, config) {
  if (!origin || !config.allowedOrigins.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization, x-gothwad-authuser, x-bansify-authuser',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

/** Writes must come from our own origin when using cookies (CSRF guard). */
export function assertSafeWrite(request, config) {
  if (request.headers.get('authorization')) return; // Bearer callers are not CSRF-able
  const origin = request.headers.get('origin');
  if (!origin || !config.allowedOrigins.includes(origin)) {
    throw new HttpError(403, 'bad_origin', 'Write request from an unknown origin.');
  }
  const type = request.headers.get('content-type') || '';
  // Every modern browser sends Origin on cross-site writes, so the origin check
  // above is the primary defence. The content-type check is for legacy clients
  // that send no Origin: if they DO declare one, it must be JSON — a cross-site
  // HTML form cannot send application/json. A bodiless DELETE/restore (no
  // content-type at all) is allowed: forms cannot send DELETE, and our own
  // frontend sends content-type only with a body (same as Mail).
  if (type && !type.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'unsupported_media_type', 'Send JSON with content-type application/json.');
  }
}

/** Reads a JSON body with a size cap so one request cannot exhaust memory. */
export async function readJson(request, maxBytes = 256 * 1024) {
  const declared = Number(request.headers.get('content-length') || '0');
  if (declared > maxBytes) throw new HttpError(413, 'payload_too_large');
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new HttpError(413, 'payload_too_large');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body is not valid JSON.');
  }
}
