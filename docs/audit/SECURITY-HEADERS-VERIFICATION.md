# Security Headers Verification

API (src/api/security-headers.js, all responses):
- X-Content-Type-Options: nosniff
- X-Frame-Options: DENY
- Referrer-Policy: strict-origin-when-cross-origin
- Permissions-Policy: camera/microphone/geolocation/payment off
- Cross-Origin-Resource-Policy: same-site
- Strict-Transport-Security: production only, 1y + includeSubDomains
- Cache-Control: no-store on /auth /shops /platform /categories /brands /products

Verified by tests/audit-part2.test.js (incl. HSTS prod-only, no-store on 401).
Compatibility: JSON API serves no HTML; CORP same-site does not block the
cross-site frontend fetch (CORS governs that) nor R2 image <img> loads
(images come from r2.dev, not the API). Auth cookies unaffected.

Gaps:
- No Content-Security-Policy on API: acceptable for JSON-only, add
  `default-src 'none'` as P2 hardening.
- Frontend static site has no header config (no render.yaml/_headers):
  CSP/HSTS for HTML depend on Render defaults — unverified. P1 follow-up:
  add static headers via Render config with img-src allowing r2.dev +
  connect-src API origin, tested against storefront/checkout before enforcing.

Classification: API headers READY FOR PRODUCTION; frontend CSP BLOCKED on
staging verification.
