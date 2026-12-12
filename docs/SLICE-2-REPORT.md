# COSMATIC — Slice 2 Report (DB-04 … DB-06)

> **Date:** 2026-12-12  
> **Authorization:** Bernard authorized Slice 2 local implementation
> on 2026-12-12  
> **Scope held:** local code only — no GitHub repo/push, no
> Neon/production database, no deploy, no frontend, no DB-07..DB-09

## 1. Built

### Schema (`src/db/schema/`, by domain)
14 new tables (total now **28**):
- DB-04 SCAT+PRICE: `shop_products`, `shop_product_variants`,
  `product_prices`, `price_history`
- DB-05 INV: `inventory_balances`, `inventory_movements`
- DB-06 ORD+PAY: `customers`, `customer_addresses`, `orders`,
  `order_items`, `order_status_history`, `payments`,
  `payment_allocations`, `refunds`

Dictionary-faithful: XOR checks (OD-01), duplicate central
listing/variant uniques, shop SKU unique, composite tenant FKs,
order total / line total CHECKs, payment method CHECK list,
one-default-address partial unique, `(shop_id, id)` uniques.

### Migrations (`migrations/`, hand-numbered SQL, continuing Slice 1)
- `0005_db04_shop_catalog_pricing.sql` — 4 tables + two triggers:
  central variant must belong to parent central product;
  price currency must equal shop currency
- `0006_db05_inventory.sql` — ledger tables, balance >= 0,
  delta <> 0, reversal composite FK
- `0007_db06_customers_orders_payments.sql` — 8 tables
- `0008_rls_grants_slice2.sql` — ENABLE + FORCE RLS on all 14 new
  tables, TENANT policies with the Slice 1 NULLIF fail-closed
  pattern, append-only grants (INSERT + SELECT only) for
  `price_history`, `inventory_movements`, `order_status_history`

### Service layer (`src/services/`)
Framework-light functions taking a query client inside a
tenant-context transaction (`withTenantContext`):
- `pricing.js` — `setPrice`: variant row lock, current price +
  `price_history` written atomically, currency from shop
- `inventory.js` — `applyInventoryMovement`: balance row lock
  (`FOR UPDATE`), movement + balance atomic, negative stock
  rejected (OD-05), adjustment requires reason
- `orders.js` — `createDraftOrder` (snapshot lines from current
  prices, `ORD-YYYYMMDD-XXXXXX` base32 number with unique-retry
  via savepoint), `confirmOrder` (sale movements deduct stock),
  `completeOrder`, `cancelOrder` (confirmed → reversal movements
  restore stock, reason required; draft cancel touches no stock)
- `payments.js` — `allocatePayment` (order + payment row locks;
  caps: allocations <= order total, allocations <= payment
  amount; currency must match), `recordRefund` (cap: recorded
  refunds <= allocated/paid amount, OD-09), derived
  `getOrderPaymentStatus` (unpaid/partial/paid from
  allocated − refunded)
- `errors.js` — `ServiceError` with stable codes
  (VALIDATION, NOT_FOUND, INSUFFICIENT_STOCK, INVALID_TRANSITION,
  ALLOCATION_CAP, REFUND_CAP, CURRENCY_MISMATCH, NO_PRICE)

## 2. Test results

Real migration SQL on PGlite (WASM PostgreSQL), app role +
transaction-local RLS context, service functions exercised
end-to-end:

```text
Test Files  3 passed (3)
     Tests  51 passed (51)
```

26 Slice 1 tests still pass (table-count assertions updated
14 → 28); 25 new Slice 2 tests cover:
- XOR violations, duplicate central listing, shop SKU unique
- Central-variant mismatch trigger; price currency trigger
- setPrice history (first price old=NULL, change records old/new)
- Append-only: UPDATE/DELETE on price_history and
  inventory_movements denied for app role
- Inventory: balance update, negative rejected, adjustment
  reason, zero delta, balance = movement sum reconciliation
- Orders: number format, draft snapshots + no stock deduction,
  confirm deducts, double-confirm rejected, insufficient-stock
  confirm fails atomically (order stays draft), total CHECK
- Payments: allocation cap (order total), partial → paid
  derivation, refund cap, refund moves status back to partial
- Cancel confirmed order restores stock via linked reversal
- Tenant isolation: shop B reads 0 of shop A rows on new tables,
  no-context 0 rows, cross-shop insert rejected by RLS,
  composite FK rejects cross-shop reference even as superuser
- One default customer address

## 3. Deviations / decisions worth noting

1. **Allocation cap definition.** Allocations to an order are
   capped at the order total (not total + refunds): a refund does
   not reopen allocation headroom beyond the order total, since
   the customer already paid that money once. Refunds are capped
   at the allocated (paid) amount. Net paid for status derivation
   is allocated − refunded. Flagged here for owner review if a
   different commercial rule is wanted.
2. **Price currency trigger also covers `price_history`**, not
   only `product_prices`, for the same one-currency-per-shop rule.
3. **Order/payment currency consistency** is enforced in the
   service layer (allocation currency must match order currency);
   no extra DB trigger was added beyond the dictionary.
4. Migrations remain hand-numbered SQL (stage split + triggers +
   RLS explicit), consistent with Slice 1.

## 4. Limitations — not yet verified

- **PGlite ≠ Neon.** RLS over Neon pooled connections is still
  UNTESTED (DB-09 gate). Concurrency behavior of row locks under
  real parallel connections is also untested (PGlite is
  single-connection; lock SQL is in place but not load-verified).
- No API routes for the new services yet; no auth/Firebase
  integration; no frontend.
- Drizzle schema and hand-written SQL kept in sync manually.

## 5. Next gate

DB-07 (finance + subscriptions), DB-08 (audit/ops), DB-09 (full
verification) require **new explicit authorization** from Bernard.
Nothing in DB-07..DB-09 was built.
