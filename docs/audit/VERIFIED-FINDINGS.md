# Verified Findings — GLOVERA dual audit 2026-12-29
Format: severity | file:line | evidence | repro | impact | fix | verification

## V-1 HIGH (partially fixed) Loyalty spend/disclosure by phone
src/api/promo-routes.js promo-preview; src/services/storefront.js:604-608
Evidence: balance returned for any phone; checkout redeems by phone identity only.
Repro: promo-preview with victim phone → balance (before fix).
Impact: balance enumeration; points theft up to 20%/order.
Fix applied: balance no longer disclosed (loyaltyPoints:null). Redemption-by-phone remains — needs owner decision (OTP vs accept risk; owner sees order phone/address).
Verification: competitor-features test updated, passes.

## V-2 MEDIUM (fixed) Auth path normalization / email gate bypass
src/api/context.js:51-53,79
Evidence: POST /shops/ in prod skipped email-verified gate; /SHOPS skipped auth → 500.
Fix: lowercased, trailing-slash-stripped normPath for prefix + gate.
Verification: code inspection + full test suite (below).

## V-3 LOW (fixed) withPlatformFlag context corruption
src/api/context.js withPlatformFlag. Fix save/restore previous flag.

## V-4 LOW (fixed) Variant meta undefined clears expiry/barcode
src/api/promo-routes.js meta PATCH. Fix !== undefined checks.

## V-5 LOW (fixed) expiryState invalid → ok
src/services/promotions.js expiryState. Fix invalid state. Test tests/dual-audit.test.js passes.

## V-6 LOW (fixed) Loyalty reversal ledger delta mismatch
src/services/promotions.js reverseOrderPromotions. Fix applied-delta ledger.

## V-7 LOW (fixed) Promo hard-delete loses history
src/api/promo-routes.js DELETE. Fix: used promo → deactivate only.

## V-8 MEDIUM (open, owner decision) 100% promo percent
Owner-only creation; cap or require limits if desired.

## V-9 MEDIUM (open) Promo enumeration via preview
Rate-limited; residual dictionary risk across IPs.

## V-10 INFO (open) npm audit unverified (registry 403), frontend CSP, DB owner-role RLS, Neon 6h history, stale Firebase env.
