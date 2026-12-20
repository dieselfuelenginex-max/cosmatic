/**
 * Security response headers (audit BE-27). JSON API only — no HTML
 * is served here, so frame denial + nosniff are always safe.
 * HSTS is production-only (local http dev must not be pinned).
 * Authenticated surfaces get Cache-Control: no-store so session /
 * order / payment payloads are never stored by shared caches.
 */
const NO_STORE_PREFIXES = ['/auth', '/shops', '/platform', '/categories', '/brands', '/products'];

export function createSecurityHeaders({ nodeEnv = 'development' } = {}) {
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=()',
    );
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (nodeEnv === 'production') {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    if (NO_STORE_PREFIXES.some((p) => req.path === p || req.path.startsWith(`${p}/`))) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  };
}
