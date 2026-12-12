# COSMATIC Slice 4 Report — API Routes + Auth

Date: 2026-12-12 · Authorized by Bernard (local only)
Status: DONE locally. Not pushed, not deployed, no Firebase project,
no Neon database, no frontend.

## Scope delivered

- Auth boundary `src/auth/verifier.js`: `verifyIdToken(token) ->
  { uid, email, name }`. Production implementation uses Firebase
  Admin (`firebase-admin@14.6.0`, lazy-loaded). Without
  `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` /
  `FIREBASE_PRIVATE_KEY` it fails closed with
  `AUTH_NOT_CONFIGURED` (HTTP 503) — no token is ever accepted.
- Auth middleware `src/api/context.js`: Bearer token → verified uid
  → internal user via `user_identities` (provider `firebase`).
  401 on missing/invalid token; suspended/deleted users get 403.
- Shop context: every shop route runs in ONE tenant-context
  transaction (`withTenantContext`); active OWNER/MANAGER membership
  is verified inside it. Non-members get **404** (shop existence not
  leaked). Platform routes require an active `platform_admins` row.
- Zod validation on every route; error envelope
  `{ error: { code, message } }`; ServiceError codes mapped to HTTP
  status; DB constraint errors mapped generically; no stack/secret
  leakage.
- Audit log write on every mutation (same transaction).
- Idempotency-Key support on order-create and payment-allocate
  (replay returns stored response; different body with same key →
  409 `IDEMPOTENCY_CONFLICT`).
- Subscription enforcement: `assertWithinLimit` on product-create
  (`products`) and order-create (`orders_per_month`); past_due /
  expired / no subscription = read-only: mutations 403
  `SUBSCRIPTION_READ_ONLY`, reads allowed.

## Routes

| Method | Path | Who |
|---|---|---|
| GET | `/health` | public |
| POST | `/shops` (shop + OWNER + settings + trial) | any user |
| GET | `/shops` (my shops) | any user |
| GET | `/shops/:shopId` | member |
| GET | `/categories`, `/brands`, `/products` (paginated) | any user |
| POST/GET | `/shops/:shopId/products` | member |
| PUT | `/shops/:shopId/variants/:variantId/price` | member |
| POST | `/shops/:shopId/variants/:variantId/movements` | member |
| GET | `/shops/:shopId/variants/:variantId/quantity` | member |
| POST/GET | `/shops/:shopId/customers` | member |
| POST | `/shops/:shopId/orders` (draft, idempotent) | member |
| POST | `/shops/:shopId/orders/:orderId/confirm|complete|cancel` | member |
| GET | `/shops/:shopId/orders/:orderId` (+items, payment status) | member |
| POST | `/shops/:shopId/payments` (record payment) | member |
| POST | `/shops/:shopId/payments/:paymentId/allocate` (idempotent) | member |
| POST | `/shops/:shopId/orders/:orderId/refunds` | **OWNER only** |
| POST/GET | `/shops/:shopId/finance/categories` | member |
| POST/GET | `/shops/:shopId/finance/transactions` | member |
| GET | `/shops/:shopId/subscription` | member |
| POST | `/platform/categories|brands|products` | platform admin |

Money is integer minor units everywhere. Pagination: `limit`
(1–100, default 50) + `offset`.

## Decisions where docs were silent

1. **First-login provisioning**: a verified token for an unknown uid
   auto-creates `users` + `user_identities` in one transaction
   (display name from token name/email). Firebase already proved
   identity; a separate registration step adds friction, no security.
   Concurrent first logins resolve via the unique constraint.
2. **Non-member = 404**, not 403, so shop existence is not leaked.
3. **Owner-only action**: refunds (money leaving the shop). Managers
   can do all other core work. PRD only specified member management
   as owner work; that route is not in this slice.
4. **Identity lookup / my-shops / platform check run in platform
   RLS context**: `user_identities` and `platform_admins` are
   platform-class tables and `shop_members` has no self-lookup
   policy. These are trusted server flows filtered by the internal
   user id only — the Firebase uid is never a tenant key.
5. **Idempotency inside the tenant transaction**: `idempotency_keys`
   is platform-class, so claim/complete briefly flip the
   transaction-local `app.is_platform_admin` flag; tenant work runs
   with it off. This keeps claim + work + complete atomic (a failed
   request rolls back its claim). Scope = shop+user+operation.
6. **Shop creation** generates the shop UUID in the app so the whole
   create (shop, OWNER membership, settings, trial, audit) runs in
   tenant context for the new shop.
7. **Shop product create requires an explicit variants array**
   (central variants for central products, custom names for custom
   products, XOR enforced) — no implicit default variant.
8. **Payment record route added** (`POST /payments`): allocation
   needs an existing recorded payment; currency is taken from the
   shop. Finance transactions likewise use shop currency.
9. **Error status mapping**: VALIDATION 400, UNAUTHORIZED 401,
   FORBIDDEN/LIMIT_EXCEEDED/SUBSCRIPTION_READ_ONLY 403, NOT_FOUND
   404, conflicts/caps/stock 409, NO_PRICE/CURRENCY_MISMATCH 422,
   AUTH_NOT_CONFIGURED 503.
10. **Read-only gate vs limits**: product/order create use
    `assertWithinLimit` (which also rejects read-only subscriptions
    as `LIMIT_EXCEEDED`); all other mutations use the
    `SUBSCRIPTION_READ_ONLY` gate. Idempotency replay is checked
    before the limit gate, so a replay still returns its stored
    response.

## Tests

`tests/slice4-api.test.js` — 18 API integration tests (supertest,
fake verifier, PGlite with a serialized pool adapter that sets the
`cosmatic_app` role inside each transaction, same pattern as the
service tests). Covered: 401 missing/invalid token, verifier
fail-closed without credentials, first-login provisioning (once),
400 validation, shop+trial creation, duplicate slug 409, non-member
404, platform-admin guard 403 + admin catalog create, central
product adoption + price + stock, cross-shop isolation via API,
draft→confirm stock deduction, idempotency replay + conflict
(order and allocate), allocation/refund caps, manager refund 403 +
manager ordinary work, cancel restores stock, finance flow,
product-limit block, past_due read-only (reads OK, mutation 403,
recovery), audit rows present.

Actual run (2026-12-12, `npm test`):

```
Test Files  6 passed (6)
     Tests  96 passed (96)
```

78 previous tests still pass; 18 new. No failures.

## Limitations (not verified / not built)

- **No real Firebase verification has run.** No Firebase project or
  credentials exist; the Admin path is code-complete but untested
  against Google. Tests use a fake verifier; the fail-closed path
  is unit-tested.
- **Neon pooled-connection RLS still untested** (DB-09 gate from
  Slice 3). API tests run on PGlite (single connection, serialized).
- No rate limiting, no CORS configuration, no security headers
  beyond `x-powered-by` disabled and a 1 MB JSON body limit.
- No member-management routes (invite/remove manager), no shop
  settings update, no subscription invoice/payment API routes, no
  order list endpoint, no product/customer update or archive.
- Manager-limit enforcement on member add is not applicable yet
  (no member-add route).
- Trial product limit was lowered to 2 in the test database only
  (plan limits are data) to exercise the limit path.

## Next steps (each needs Bernard's authorization)

1. Push Slice 4 to GitHub `cosmatic` main.
2. Firebase project + service account → real token verification test.
3. Neon database → pooled RLS verification (DB-09 gate), deploy API.
4. Frontend (React + Vite + Tailwind, Cloudflare Pages per OD-10/11).
5. Member management + subscription billing API routes.
