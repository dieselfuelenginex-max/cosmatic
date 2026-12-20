# COSMATIC Current Test Coverage

- Date: 2026-12-20 · Repo dieselfuelenginex-max/cosmatic · stated HEAD bfbc035 (local tree has no .git; HEAD not independently verified)
- Audit only: no fixes, no production changes, no push.

## Verified test results (run 2026-12-20 by auditor)
- Backend `npm test`: **218/218 passed, 13 files** (182s).
- Frontend `npm test`: **54/54 passed, 8 files**.
- Frontend `npm run build`: **passed** (chunk >500kB warning).
- Production read-only: `/health` ok, `/s/moon` 200, public API returns Moon with paymentInfo kbzpay/wavepay null.
- Unverified: backup restore, R2 upload end-to-end by owner, email delivery (no provider), live login after cutover, expiry scheduler (absent), CI green on GitHub.

## Coverage assessment
- Strong: DB/RLS isolation, auth/session/CSRF, orders/payments/inventory, storefront/catalog contracts (218 backend tests); frontend unit/empty-render/i18n (54).
- Missing/weak (findings in repository audit): UI↔API contract tests (FE-02/03 would have been caught), browser E2E (login→shop→product→order→payment), real-Neon integration, R2 upload/slip e2e (BE-01/FE-01), concurrency under real Postgres, platform-admin role matrix (BE-02), MFA flow (BE-04/FE-04), email flows, backup/restore drill, accessibility tests, load/perf.
- Every P0/P1 finding in CURRENT-REPOSITORY-AUDIT.md carries its own acceptance + verification method; add those as regression tests before fixing.
