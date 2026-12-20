# COSMATIC Authentication & Security Audit — Part 2 (2026-12-20)

Local code audit only; production not touched. Verified = read in
code and/or covered by the local test suite. Unverified = needs
live/browser/production checks.

## Verified good
- First-party auth: Argon2id passwords, hashed session tokens,
  HttpOnly cookie (`SameSite=None;Secure` prod / `Lax` dev), CSRF
  synchronizer token + Origin allowlist on state-changing requests,
  public routes exempt and ignore session identity.
- CORS: exact-origin allowlist, `*` rejected, preflight before auth,
  `X-MFA-Code` allowed (P0 fix present).
- Rate limiting: PG-backed fixed-window buckets for auth scopes
  (register/login/verify/reset/change-password), public orders
  (20/10min/IP) and assistant (60/10min/IP), MFA attempts; MFA
  lockout 5 fails/15min DB-persisted + hashed one-time recovery
  codes (P0 fix present).
- Platform authorization: DB role only, permission matrix
  default-deny on platform routes (P0 fix present); forged client
  roles ignored.
- SQL: parameterized throughout; RLS ENABLE+FORCE, fail-closed
  context; slip storage private prefix + presigned owner reads,
  no public URL (P0 fix; prod still needs private R2_SLIP_BUCKET).
- No Firebase / DeepSeek / LLM runtime; no auth tokens in
  localStorage (CSRF token memory-only).

## Fixed in Part 2
- Security headers middleware on every response: `nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Resource-Policy: same-site`, HSTS in production
  only, `Cache-Control: no-store` on auth/shop/platform surfaces.
  Regression tests in `tests/audit-part2.test.js`.
- Image URL fields reject non-http(s) schemes (`javascript:`/`data:`).
- `.env.example` now documents MFA_ENCRYPTION_KEY etc.

## Open / unverified
- P1: MFA enrollment not forced for super_admin (policy decision).
- P1 BE-12: RLS trusts `app.is_platform_admin`; any DB login can
  set it. `cosmatic_readonly` exposure needs prod role review.
- P2 BE-21: session rotation on privilege change, register
  enumeration (409), change-password same-as-current.
- P2 BE-16/27: rate-limit gaps on some authenticated mutations;
  unhandled-error logging may include pg detail; no request IDs;
  no graceful shutdown.
- Email verification/reset/invite delivery: no provider (blocked).
- Unverified: live cross-site cookie/MFA in a real browser, live
  login after cutover, Argon2 native module on Render, dependency
  vulnerabilities (`npm audit` endpoint 403 policy_denied).
