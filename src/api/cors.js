/**
 * CORS, hand-rolled to avoid a new dependency for a small, fixed
 * policy:
 *
 * - Allowlist only, from CORS_ALLOWED_ORIGINS (comma-separated).
 *   Default (dev): http://localhost:5173 (Vite).
 * - An allowlisted Origin is reflected exactly; anything else gets
 *   NO Access-Control-Allow-Origin header (browser blocks it).
 * - Never '*': the API uses a credentialed session cookie, and
 *   wildcard + credentials is both forbidden by browsers and unsafe.
 * - Access-Control-Allow-Credentials: true for allowlisted origins
 *   only, so the cross-site production cookie (SameSite=None;
 *   Secure) is sent on fetch(..., { credentials: 'include' }).
 * - Allowed headers include X-CSRF-Token, Idempotency-Key and
 *   X-MFA-Code (platform MFA header proof, BE-04);
 *   Authorization is gone (no Bearer tokens anymore).
 * - Preflight (OPTIONS + Access-Control-Request-Method) is answered
 *   before auth: browsers send it without cookies. Disallowed
 *   origins get a bare 204 with no CORS headers, which the browser
 *   treats as a failed preflight.
 *
 * CORS is not CSRF protection; see src/auth/csrf.js.
 */

export const DEFAULT_CORS_ORIGINS = ['http://localhost:5173'];

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS =
  'Content-Type, Idempotency-Key, X-CSRF-Token, X-MFA-Code';
const MAX_AGE_SECONDS = 600;

/**
 * Parse CORS_ALLOWED_ORIGINS into a list of exact origins.
 * Accepts a comma-separated string or an array. Empty/unset ->
 * dev default. Throws on '*' or a non-URL entry so a bad deploy
 * config fails loudly at boot instead of silently opening CORS.
 */
export function parseCorsOrigins(value) {
  if (value === undefined || value === null || value === '') {
    return [...DEFAULT_CORS_ORIGINS];
  }
  const entries = (Array.isArray(value) ? value : String(value).split(','))
    .map((entry) => String(entry).trim())
    .filter(Boolean);
  if (entries.length === 0) return [...DEFAULT_CORS_ORIGINS];
  return entries.map((entry) => {
    if (entry === '*') {
      throw new Error(
        'CORS_ALLOWED_ORIGINS must list exact origins, not "*"',
      );
    }
    let url;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`CORS_ALLOWED_ORIGINS entry is not a URL: ${entry}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`CORS_ALLOWED_ORIGINS entry must be http(s): ${entry}`);
    }
    // Origin only: drop any path/query the operator pasted.
    return url.origin;
  });
}

export function createCorsMiddleware(allowedOrigins) {
  const allowlist = new Set(allowedOrigins);
  return function cors(req, res, next) {
    const origin = req.get('origin');
    const isPreflight =
      req.method === 'OPTIONS' &&
      Boolean(req.get('access-control-request-method'));

    if (origin && allowlist.has(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Credentials', 'true');
      res.vary('Origin');
      if (isPreflight) {
        res.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
        res.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
        res.set('Access-Control-Max-Age', String(MAX_AGE_SECONDS));
        res.vary('Access-Control-Request-Method');
        res.vary('Access-Control-Request-Headers');
      }
    }
    if (isPreflight) {
      // Answered here (before auth/routes) either way; without the
      // headers above, a disallowed origin's preflight fails in the
      // browser as intended.
      return res.status(204).end();
    }
    return next();
  };
}
