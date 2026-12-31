# GLOVERA Full Payment + Optional Free COD — Implementation Report

Date: 2027-01-01. Local implementation only. NOT pushed, NOT deployed,
production/staging Neon and Cloudflare untouched. Migration 0023 created,
not applied to any live database.

## Business rules implemented
- Full payment only: claimed/verified/collected amount below order total
  is rejected (UNDERPAYMENT); partial payment cannot mark an order paid.
- Overpayment is flagged (`is_overpayment`), approval requires an owner
  resolution note; ledger payment records the full verified amount while
  allocation is capped at the order total (excess stays unallocated).
- COD is a free core feature on every plan (no plan check anywhere),
  disabled by default for new shops, owner-only toggle in Payment
  Settings, backend-enforced at checkout, existing orders keep their
  method + destination snapshot after COD is disabled.
- COD order stays `cod_pending` until full collection is recorded with
  amount/collector/timestamp/audit; duplicate collection is idempotent.
- Transfer verification creates `payments` + `payment_allocations`
  atomically in the same transaction (unified ledger); COD collection
  does the same (`cash`, external_reference `cod:<orderId>`).
- Reject keeps the order alive with reason + actor; customer resubmits
  a new claim (phone must match the order).
- Duplicate transaction reference / slip SHA-256 blocked by partial
  unique indexes (pending/verified claims).
- Payment methods per shop: KBZPay, WavePay, Bank Transfer, COD with
  enabled, holder, number, bank name, QR image URL, instructions,
  display order. Owner-only writes; legacy `payment_info` kept in sync.
- Tenant isolation: shop_id scoping, composite FKs, FORCE RLS on both
  new tables, fail-closed tenant context unchanged.

## Schema
Migration `0023_full_payment_cod.sql`: `shop_payment_methods`,
`order_payment_claims`, orders snapshot + COD collection columns,
payment_method extended with bank_transfer, payment_status extended
with payment_rejected, backfill for pre-existing shops (configured
KBZ/Wave enabled; COD preserved enabled for pre-existing shops only).

## API
- GET/PUT `/shops/:shopId/payment-methods` (PUT owner-only)
- POST `/shops/:shopId/orders/:orderId/payment/verify|reject|collect-cod`
- GET `/shops/:shopId/orders/:orderId/payment` (claim/history)
- POST `/public/shops/:slug/orders/:orderNumber/payment-claim` (resubmit)
- Checkout: bank_transfer + claimedAmountMinor/transactionReference/
  senderName/senderAccount/transferredAt; method enforcement + snapshot
- Public shop view: enabled `paymentMethods` only

## Manual steps before deployment (owner approval required)
1. Neon backup branch (prod + staging).
2. Apply migration 0023 to staging, verify, then prod (ledger row).
3. Push + deploy backend, then frontend; verify glovera.app checkout
   with COD disabled/enabled and a transfer slip end-to-end.
4. Existing shops: COD stays enabled from backfill — owner may disable.
5. Enter KBZ/Wave/Bank details + QR in Payment Settings per shop.

## Remaining risks
- Claimed amount/reference are required in the UI; the API still accepts
  legacy clients without them (approval then defaults to order total and
  relies on owner wallet check). Tighten after frontend is live.
- One account per method type per shop (unique shop+method); frontend
  can show extra accounts but only one row per method persists.
- Loyalty redeem by phone number (prior HIGH finding) unchanged.
- Real concurrency (PGlite is single-connection) and live R2 slip flow
  unverified locally.
