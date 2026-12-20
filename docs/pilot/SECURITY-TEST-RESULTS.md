# Security Test Results
Automated: tests/pilot-journeys.test.js 25/25 (PGlite, migrations 0001–0019, seed twice idempotent).
Verified: cross-tenant IDOR denied (product/variant/customer/address/order/refund/images/price/movement), forged role ignored, unauth 401, expired/revoked session denied, MFA challenge + 5-failure lockout, slip magic/size validation, cross-shop + unauth private-slip denial, manager denied owner/platform actions, forged checkout price ignored (DB price used).
Not verified live: staging Render/R2, real slip upload to private bucket, email flows (no provider), CSP (absent), backup restore beyond branch drill (6h history).
