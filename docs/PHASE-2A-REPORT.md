# COSMATIC Phase 2A — Public Storefront + Cart + Slip Checkout

Status: implemented locally, tests passing. **Not pushed, not deployed,
migration NOT applied to Neon** (parent applies + deploys).

Adaptation note: the generic Phase 2A spec assumed fresh `shops`/`orders`
tables. The existing schema won: `shops.slug` already unique, orders already
exist with minor-unit money + snapshot items + `ORD-YYYYMMDD-XXXXXX` numbers.
No multer/local uploads (Render ephemeral) — payment slip is a base64 data
URL stored in `orders.payment_slip_url`.

## Schema — migration `0013_phase2a_storefront.sql` (additive)

- `shops.payment_info jsonb NOT NULL DEFAULT '{}'` — API normalizes to
  `{kbzpay:{name,phone}|null, wavepay:{name,phone}|null}`.
- `orders` += `customer_name`, `customer_phone`, `shipping_address`,
  `customer_note`, `payment_method` CHECK (`kbzpay|wavepay|cod`, nullable —
  owner-created orders have none), `payment_slip_url`; CHECK slip required
  when method is kbzpay/wavepay.
- Order status CHECK extended: `draft, pending_verification, confirmed,
  delivering, completed, cancelled`.
- Actor columns DROP NOT NULL (`orders.created_by_user_id`,
  `order_status_history.changed_by_user_id`,
  `inventory_movements.created_by_user_id`) — NULL actor = public customer.
  `audit_logs.actor_user_id` was already nullable.
- Index `orders_shop_status_created_idx (shop_id, status, created_at DESC)`.
  Slug already unique (no duplicate index). Table count unchanged (37).
- Drizzle schema updated (`tenancy.js`, `orders.js`, `inventory.js`);
  `docs/MIGRATION-MANIFEST.md` regenerated (13 migrations).

### Apply instructions (parent, Neon)

Apply BEFORE deploying backend code that reads the new columns, via the
Neon HTTPS SQL endpoint batch (direct 5432 blocked from VM) or
`scripts/migrate-http.js` flow used for 0012. The migration is additive and
safe on live data: existing shops get `payment_info='{}'`, existing orders
keep status/NULL payment fields. Verify after apply: `\d orders` shows new
columns + status CHECK; `SELECT slug, payment_info FROM shops;`.

## API

Public (no auth; slug resolved in platform context, work runs in tenant
context for that shop only; per-IP in-memory rate limits):

- `GET /public/shops/:slug?search&category&page&limit`
  → `{shop:{id,name,slug,currencyCode,paymentInfo}, products[], total, page, limit}`
  One row per in-stock, priced, active variant:
  `{id, variantId, name, variantName, sku, category, imageUrl, skinTypes,
  targetConcerns, keyIngredients, description, howToUse, avoidWarnings,
  priceMinor, stock}`. Unknown/suspended/malformed slug → 404.
- `POST /public/shops/:slug/orders` (20/10min/IP)
  Body `{customerName, customerPhone, shippingAddress, customerNote?,
  paymentMethod, items:[{variantId,quantity}], paymentSlip?}`.
  Slip: png/jpeg/webp data URL ≤2MB decoded, required for kbzpay/wavepay.
  Transaction: duplicate variants aggregated, variants verified in-shop,
  prices from DB only, balance rows locked, `OUT_OF_STOCK` 409 naming the
  product, customer find-or-create by phone, order `pending_verification`,
  snapshot items, stock deducted immediately (sale movements, NULL actor),
  audit with NULL actor (no slip/phone/address in payload).
  → 201 `{order:{orderId, orderNumber, status, subtotalMinor, totalMinor,
  currencyCode, paymentMethod, items[]}}`.
- `POST /public/shops/:slug/assistant` (60/10min/IP) `{message}` →
  existing rule-based reply; products now include `variantId` (cheapest
  in-stock priced variant) for add-to-cart. Owner assistant shares the
  same product-fetch helper.

Owner (existing shop auth/scope):

- `GET /shops/:shopId/orders` — new statuses in filter, `?search=`
  (order number / customer name / phone); rows add `customer_name`
  (snapshot→customer COALESCE), `customer_phone`, `payment_method`,
  `has_payment_slip` (slip body never in list), `shipping_address`.
- `GET /shops/:shopId/orders/:orderId` — adds customer/payment fields incl.
  `payment_slip_url` and confirmed/completed/cancelled timestamps.
- `PATCH /shops/:shopId/orders/:orderId/status` `{status, reason?}` —
  pending_verification→confirmed/delivering/completed/cancelled,
  confirmed→delivering/completed/cancelled, delivering→completed/cancelled,
  draft→confirmed (deducts stock) / draft→cancelled (no stock).
  Public orders never re-deduct. Cancel restores only not-yet-reversed
  sale movements (once-only); completed/cancelled → 409 INVALID_TRANSITION.
  Legacy POST confirm/complete/cancel keep exact old guards.
- `PATCH /shops/:shopId/settings` (OWNER only) `{slug?, paymentInfo?}` —
  slug kebab-case, duplicate → 409 DUPLICATE; paymentInfo merges per key,
  explicit null clears. `GET /shops/:shopId` now includes `payment_info`.
- `src/app.js`: JSON body limit 1mb→4mb (slip data URL), 413 VALIDATION,
  `trust proxy: 1` for correct per-IP rate limiting behind Render.

## Frontend

- Public `/s/:slug` (outside auth): shop header + LangToggle + cart badge,
  debounced search, category pills, product grid (image/placeholder, price,
  stock, skin/concern badges, Add to Cart capped at stock), pagination
  (limit 20). Cart drawer (localStorage `cosmatic-cart-<slug>`, qty +/−,
  remove, subtotal). Checkout: KBZPay/WavePay/COD selector, account
  name+phone with copy button, slip upload with preview + canvas
  resize/compress (≤1200px JPEG, re-compress if >~1.5MB), form validation,
  confirmation with order number. Floating AI advisor chat (public
  assistant endpoint, quick prompts, add-to-cart on recommendations).
  Friendly 404 for unknown shop.
- Owner Orders: pending_verification/delivering tabs + chips + KPIs,
  customer phone/payment-method in list, customer info + View Payment Slip
  lightbox in detail, actions Confirm Payment / Mark Delivering / Complete /
  Cancel via PATCH (draft keeps legacy POST actions).
- Storefront settings `/shops/:shopId/storefront-settings` (sidebar MANAGE
  + More): public link copy/open, slug edit, KBZPay/WavePay name+phone form,
  owner-only disabling.
- EN/MM i18n for all new strings; new icons (cart, x, copy, check, truck,
  image, minus, trash) in existing style; dark-green design tokens.

## Verification (local, this run)

- Backend `npm test`: **137/137 passed (9 files)**, incl. new
  `tests/phase2a-storefront.test.js` (22 tests: public fetch/search/
  category/pagination/404, settings owner-only/merge/duplicate-slug,
  kbzpay+slip order with DB prices + stock + customer reuse, COD, slip
  required/invalid/oversized, OUT_OF_STOCK, cross-shop variant, assistant
  variantId, transition chain without re-deduction, cancel-restores-once,
  draft PATCH paths, suspended shop 404, rate-limit 429).
- Frontend `npm test`: **25/25 passed (5 files)** incl. new cart unit
  tests (6) and existing empty-render (5). `npm run build` OK.

## Decisions / unverified

- Public order placement does **not** check subscription read-only or
  `orders_per_month` limits (unspecified) — decide if past_due shops
  should stop taking public orders. Owner PATCH/settings respect read-only.
- No idempotency key on public orders: double-submit = two orders
  (frontend disables submit; rate limit caps abuse). Add later if needed.
- Rate limiter is single-process in-memory (fine for one Render instance).
- Slips stored as data URLs in Postgres text (2MB cap) — move to R2 if
  volume grows; slip images are only returned in owner order detail.
- Unverified live: migration on Neon, `/s/moon` with real 100 products,
  real slip upload from phone, clipboard/canvas compression in mobile
  browser, concurrency under real Postgres (balance locking tested via
  PGlite only), Render SPA rewrite for `/s/:slug` deep link.
- Owner must set KBZPay/WavePay numbers in Storefront settings before
  customers can pay by transfer (checkout blocks unconfigured method;
  COD works without).
