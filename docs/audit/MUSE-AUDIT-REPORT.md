# GLOVERA — Muse Independent Audit Report
Date: 2026-12-29. Scope: backend src (14,741 lines), migrations 0001–0022, routes, tenant scoping, tests. Backend tests: 314/314 pass (24 files, run 2026-12-29). npm audit: registry 403 policy_denied — dependency vulns UNVERIFIED.

## Strengths verified
- Tenant isolation: shopRoute membership check + 404 non-member (src/api/context.js:110-125), RLS FORCE incl. new promo_codes/loyalty_ledger (migrations/0022), composite FKs.
- Auth: Argon2id, hashed opaque sessions, CSRF+Origin, rate limits (IP+email, email-only), MFA lockout.
- Money: DB prices only, safe-integer minor units, atomic promo claim / loyalty debit, idempotent checkout.
- Uploads: magic-byte validation, private slip bucket, signed links, fail-closed.
- Security headers, CORS allowlist, x-powered-by off, trust proxy 1, JSON 8mb cap.
- No eval/innerHTML/dangerouslySetInnerHTML, no hardcoded secrets, parameterized SQL throughout (grep verified).

## Findings

### M-1 HIGH — Loyalty points spendable by phone number alone
- File: src/services/storefront.js:604-608, src/api/promo-routes.js:160-168
- Evidence: public checkout find-or-creates customer by customerPhone (storefront.js:583-596) then redeems that customer's points; no OTP/auth. Promo-preview returns loyalty balance for any phone.
- Repro: POST /public/shops/:slug/promo-preview {code,subtotalMinor,customerPhone:"09..."} → balance. POST order with victim phone + loyaltyPointsRedeem → discount.
- Impact: anyone who knows/guesses a customer's phone steals up to 20% discount per order; balance disclosure.
- Fix: do not disclose balance by phone; gate redemption (owner-confirmed or verified channel). Interim: remove balance from preview; require redemption only when... (see remediation).
- Verification: test preview returns no balance; checkout redeem without verification rejected/ignored.

### M-2 MEDIUM — Promo code enumeration via preview
- File: src/api/promo-routes.js:151-170
- Evidence: unauthenticated preview confirms code validity + discount; rate-limited (publicOrders bucket) but codes can be dictionary-attacked across IPs.
- Impact: discovery of private codes.
- Fix: keep rate limit, consider generic response / higher entropy guidance; accept residual.
- Verification: rate-limit test exists for publicOrders.

### M-3 MEDIUM — 100% promo percent allowed
- File: src/api/promo-routes.js:11, migrations/0022 percent BETWEEN 1 AND 100
- Evidence: owner can create 100% code with no max_discount/usage_limit → free orders if leaked. Owner-only creation mitigates.
- Impact: revenue loss if code leaks.
- Fix: cap percent at 90 or require max_discount/usage_limit for >50. Owner decision.
- Verification: validation test.

### M-4 LOW — Loyalty reversal ledger delta can mismatch balance
- File: src/services/promotions.js:143-151 (reverseOrderPromotions)
- Evidence: GREATEST(balance+net,0) clamps, but ledger writes full net delta; if earned points already spent, balance_after inconsistent with delta sum.
- Impact: audit trail inaccuracy, no money loss.
- Fix: compute applied delta = new-old, ledger that.
- Verification: unit/integration test cancel-after-spend.

### M-5 LOW — Promo delete destroys usage history
- File: src/api/promo-routes.js:68-74
- Evidence: hard DELETE; orders keep promo_code text but used_count history lost; reversal after delete no-ops (promotions.js:133-137).
- Impact: reporting/audit gap.
- Fix: soft-delete (active=false) when used_count>0.
- Verification: test delete used promo → deactivated not deleted.

### M-6 LOW — Marketplace runs platform-admin context for public route
- File: src/api/promo-routes.js:126-146
- Evidence: withTenantContext isPlatformAdmin:true; query itself filters status='active' and selects public fields only. Safe today, fragile if query edited.
- Impact: future edit could leak cross-tenant data.
- Fix: comment/guard test asserting only public fields; keep query minimal.
- Verification: existing marketplace test + field assertion.

### M-7 INFO — Dependency vulnerabilities unverified
- npm audit 403 in this environment (both packages). CI should run audit.
- Verification: CI audit step (workflow exists locally, not pushed).

### M-8 INFO — Known accepted risks (prior audits)
- DB runtime connects as owner, RLS via SET LOCAL ROLE; Neon history 6h; free-tier sleep/bandwidth; frontend CSP missing; stale Firebase env vars in Render.
