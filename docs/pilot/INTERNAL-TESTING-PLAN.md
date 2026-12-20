# Internal Testing Plan

Status 2026-12-20: HEAD 0910a42 deployed; health/storefront 200; ledger 19, scheduler, API security headers live (CSP pending).
Staging DB branch `staging` (br-ancient-morning-bizkjmdb) created; see STAGING-ENVIRONMENT.md. It is a prod copy — scrub/invalidate sessions before inviting testers (owner decision, not done).
Render staging services + R2 staging buckets: NOT created (owner approval).

## Roles & journeys (automated in tests/pilot-journeys.test.js, PGlite)
Platform admin, Owner A/B, Manager/staff A/B, Customer (public). Two shops pilot-a/pilot-b.
Covered: admin overview/catalog, owner products/inventory/pricing/members/customers/orders/settings/subscription, manager permitted+denied, storefront browse/search/detail/COD checkout, cross-tenant IDOR, forged role, 401, slip validation/private access, expired/revoked session, MFA challenge+lockout.

## Manual staging pass (after Render staging + seed)
1. Seed dry-run, then apply with env passwords. 2. Login each role. 3. Owner: add central+custom product, price, stock, publish. 4. Customer: /s/pilot-a COD order. 5. Staff: confirm→delivering→completed. 6. Slip order with test image; owner views slip. 7. Repeat isolation spot-checks pilot-b.
