# COSMATIC API & Frontend Audit — Part 2 (2026-12-20)

## API (verified)
- Route groups: auth, shops/products/orders/payments/finance,
  members, platform, catalog/images, public storefront. Zod
  validation; strict bodies on auth/platform, non-strict elsewhere
  (unknown fields stripped — safe, P2 consistency item).
- Pagination: `limit` 1..100 everywhere; `offset` was unbounded —
  now capped at 10000 in routes/platform/shop-extras (Part 2 fix).
- Body size: 8mb JSON cap, 413/400 JSON errors; unknown route 404 JSON.
- Idempotency: public checkout + authenticated mutations where
  wired; partial coverage remains P2 (BE-15).
- Fixed in Part 2: security headers + no-store on authenticated
  surfaces; http(s)-only image URLs; invalid finance-report date
  returns 400 (was 500 via thrown Error in Zod transform).

## Frontend (verified by code read + unit tests; no browser E2E)
- React 19 SPA, EN/MM i18n, cart in localStorage (no auth tokens),
  `credentials:'include'`, CSRF header on mutations, one
  refresh+retry preserving idempotency key.
- A11y basics: 54 aria/role/alt occurrences; all `<img>` carry
  `alt` (decorative `alt=""` where appropriate) and `loading=lazy`;
  buttons are real `<button>` in shared UI. Still open (FE-12):
  contrast, focus management in dialogs, live regions — needs
  browser/manual verification, not done here.
- Open P1s from CURRENT audit, re-confirmed present by code shape
  and NOT fixed here (need product decisions / larger change):
  FE-05 silent limit=100 truncation, FE-06 payment record+allocate
  retry, FE-07 finance month off-by-one in Asia/Rangoon, FE-09
  `/auth/me` failure treated as logout + no fetch timeout, FE-10
  email-sent copy without provider, FE-11 dead/misleading controls,
  FE-15 dashboard sales definition, FE-16 order search scope.
- No mock product/customer/order data found in frontend.

## Email / jobs / scheduler
- Email: provider absent by owner decision; dev sink outside prod,
  blocked (never logs tokens) in prod. Launch blocker for
  self-serve signup until a provider adapter is configured.
- Jobs: previously only keepalive timer. Part 2 adds the
  reservation-expiry scheduler (env-gated, default on in prod).
  Still absent: subscription/invoice state transitions, expired
  session/token/invite/idempotency cleanup, any queue/worker —
  these remain manual/computed-on-read (BE-10 remainder).
