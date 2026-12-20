# P0 Remediation Report (2026-12-20, local only)
No prod migration/deploy/push. Migration 0018 additive, apply before deploy.

## P0-1 R2/slip — FIXED BUT NOT FULLY VERIFIED (external: private slip bucket)
Root cause: getSlipStorage returned UnimplementedR2SlipStorage when image-R2 env set; store() threw 503.
Fix: R2SlipStorage SigV4 PUT private/payment-slips/{shopId}/{uuid}.{ext}, key in orders.payment_slip_storage_key, no public URL; owner detail returns 5-min presigned GET (member authz, cross-tenant 404); upload before tx, compensating delete; COD no-slip both configs; validation mime/signature/size pre-upload; inline base64 only when R2 unconfigured.
BLOCKER: prod image bucket is public (r2.dev) — set R2_SLIP_BUCKET to a separate PRIVATE bucket before enabling transfer checkout in prod, else keys are publicly fetchable if known.
Files: src/storage/{slip-storage,product-images}.js, src/services/{storefront,idempotency}.js, .env.example. Tests: tests/p0-remediation.test.js (mocked R2).

## P0-2 Platform roles — FIXED AND VERIFIED (local)
Root cause: matrix defined, never checked.
Fix: platformRoute(fn,permission) on all 40 platform routes, default-deny, DB active admin role only, forged roles ignored, super-only shops/subscriptions/billing/admins write, audit asserted.
Files: src/api/{context,platform-routes,routes,catalog-routes}.js, src/services/platform-admin.js.

## P0-3 Members — FIXED AND VERIFIED (local)
Root cause: FE sent membership id, BE expects userId; list anonymous (users RLS).
Fix: list joins users (userId/email/displayName), FE sends userId; last-owner/manager-limit/self-escalation/audit verified; re-invite-at-limit, reactivation, duplicate-invite, advisory lock fixes.
Files: src/services/members.js, frontend/src/pages/Members.jsx, tests/members-contract.test.js (5).

## P0-4 Platform forms — FIXED AND VERIFIED (local)
Root cause: FE payloads vs strict Zod mismatch (variants, slug, plan fields).
Fix: frontend/src/lib/platform-forms.js builders exact-match schemas, variant editor, slug validation, minor units, Burmese errors. Backend not weakened.
Tests: platform-forms.test.js 15 + tests/platform-forms-contract.test.js 5.

## P0-5 MFA — FIXED BUT NOT FULLY VERIFIED (no live browser E2E)
Root cause: no challenge UI, no lockout/rate-limit, CORS/cookie mismatch.
Fix: migration 0018 lockout (5 fails/15min DB-persisted) + hashed recovery codes (8, one-time, regenerate, super reset audited), rate limit 10/15min, CORS X-MFA-Code, cookie None;Secure prod; FE challenge modal + retry, status fetch, recovery display. MFA enrollment still not forced for super_admin.
Files: migrations/0018, src/services/platform-admin.js, src/api/{platform-routes,cors}.js, src/auth/rate-limit.js, frontend Platform.jsx/api.js.
