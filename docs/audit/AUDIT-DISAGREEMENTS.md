# Audit Disagreements — investigated against code/tests
Date: 2026-12-29. Muse vs DeepSeek (reasoner chunk1 + chat chunks2-5).

## Agreed / both found
- Loyalty balance disclosure by phone (M-1 = DS chunk2 HIGH). VERIFIED, fixed disclosure.
- 100% promo (M-3 = DS chunk5 MEDIUM). Owner decision, not changed.
- Loyalty reversal ledger mismatch (M-4 = DS chunk3 HIGH, overstated: reversal zeroes fields + FOR UPDATE, double-cancel cannot re-apply because fields zeroed; clamp mismatch real). Fixed applied-delta.

## DeepSeek findings verified TRUE (Muse missed)
- D-1 MEDIUM Auth path normalization: Express case-insensitive/trailing-slash vs exact req.path. POST /shops/ bypassed prod email-verification gate (prefix matched, gate equality failed). POST /SHOPS skipped auth then crashed on req.user (500, no data leak). FIXED: normalized path in requireAuth.
- D-2 LOW withPlatformFlag reset corrupts platform context. FIXED: save/restore.
- D-3 LOW variant meta 'in b' undefined clears fields. FIXED: !== undefined.
- D-4 LOW expiryState invalid date → ok. FIXED + test.

## DeepSeek findings FALSE POSITIVE / overstated (evidence)
- Auth prefix allowlist HIGH: all routes are /shops /platform /auth /public /products /categories /brands /health (grep census); /auth has own handlers, /public intended, others in prefix list. Residual: future-route footgun only. Mitigated partly by normalization; full invert = refactor risk, deferred.
- Membership any-role MEDIUM: DB CHECK role IN ('OWNER','MANAGER') migrations/0002:40. No STAFF role exists.
- Promo claim race HIGH: claimPromoCode is single conditional UPDATE ... used_count<usage_limit RETURNING (promotions.js:29-40), same transaction as order.
- Loyalty earn missing HIGH: earn on completion awardLoyaltyOnComplete, tested competitor-features.
- Ledger crash HIGH: same DB transaction as order insert; crash rolls back both.
- Promo both-fields MEDIUM: refine XOR + DB XOR CHECK reject; insert cannot persist both.
- Expiry join duplicates MEDIUM: inventory_balances unique (shop_id, variant) via ON CONFLICT usage; one row per variant.
- CSRF /public/../ MEDIUM: Express normalizes path before routing; req.path is decoded/normalized, route would 404.
- Rate-limit trust proxy MEDIUM: app.set('trust proxy',1) src/app.js:36.
- Session suspended MEDIUM: requireAuth checks status!=='active' → 403 context.js:66-68.
- Concurrent earn double-award HIGH: orders row FOR UPDATE serializes; second sees earned>0.
- capBaseMinor caller MEDIUM: sole caller passes subtotal-promoDiscount storefront.js:606; promoDiscount clamped ≤subtotal in promoDiscountMinor.

## Muse findings DeepSeek missed
- M-2 promo enumeration, M-5 promo hard-delete history (FIXED soft-delete), M-6 marketplace platform context, M-7 npm audit unverified.
