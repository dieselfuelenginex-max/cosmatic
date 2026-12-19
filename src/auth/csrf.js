import { AuthError } from './errors.js';
import { verifyCsrfToken } from './session.js';

/**
 * CSRF + Origin defense for cookie-authenticated requests.
 *
 * State-changing cookie-auth requests must carry the synchronizer
 * token in `x-csrf-token` (see session.js for derivation) AND, when
 * an Origin header is present, it must be on the CORS allowlist.
 * CORS alone is not CSRF protection — this is the load-bearing check
 * under the production SameSite=None cookie.
 *
 * Exempt (no session cookie is trusted there): /auth/login,
 * /auth/register, /auth/forgot-password, /auth/reset-password,
 * /auth/verify-email, and the public storefront (/public/*).
 * The exempt auth endpoints still get the Origin check when an
 * Origin header is present (login-CSRF defense); public storefront
 * is fully exempt and must ignore session identity entirely.
 */

export const CSRF_HEADER = 'x-csrf-token';
export const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const CSRF_EXEMPT_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/verify-email',
]);

export function isStateChanging(req) {
  return STATE_CHANGING_METHODS.has(req.method);
}

export function isCsrfExemptPath(path) {
  return CSRF_EXEMPT_PATHS.has(path) || path.startsWith('/public/');
}

/** Throw 403 when a present Origin is not allowlisted. */
export function assertOriginAllowed(req, allowedOrigins) {
  const origin = req.get('origin');
  if (!origin) return;
  if (!allowedOrigins.includes(origin)) {
    throw new AuthError('FORBIDDEN', 'origin not allowed');
  }
}

/**
 * Full guard for an authenticated state-changing request.
 * `auth` = { rawToken, session } resolved from the cookie.
 */
export function assertCsrf(req, auth, allowedOrigins) {
  assertOriginAllowed(req, allowedOrigins);
  if (!verifyCsrfToken(auth.rawToken, auth.session, req.get(CSRF_HEADER))) {
    throw new AuthError('FORBIDDEN', 'missing or invalid CSRF token');
  }
}
