# GLOVERA Payment System Engineering Audit

Date: 2027-01-01. Mode: READ-ONLY audit. No code, migration, database write,
infrastructure, environment, commit, push, or deployment change was made.
Production Neon metadata, deployed env values, and Cloudflare bucket settings
were NOT inspected in this run; anything depending on them is marked unverified.
No secrets or customer personal data are included.

## A. Executive Summary

Verdict: **LIMITED SHOP PILOT READY** for COD-first and carefully supervised
manual-transfer pilot shops. Not public-launch ready for payment operations.

The order/stock/tenant core is strong: DB-priced checkout, row-locked stock,
atomic promo/loyalty claims, checkout idempotency, composite tenant FKs,
FORCE RLS on 47 tables, private slip bucket design with 5-minute signed URLs,
first-party auth (Firebase is removed; only a comment remains at
`src/api/context.js:24-29`).

The money-verification loop is only half-modelled. Four P1 defects dominate:

1. **Two disjoint ledgers.** Approving a public slip only flips
   `orders.payment_status='paid'` (`src/services/orders.js:68-70`); no
   `payments`/`payment_allocations` row is created. A verified public order
   therefore shows `net_paid_minor=0` / derived `unpaid`
   (`src/api/routes.js:1224-1248`), cannot be refunded (refund cap is
   allocated=0, `src/services/payments.js:143-149`), and double-counts if the
   owner also records it manually.
2. **No structured payment claim.** Checkout collects no transaction
   reference, claimed amount, sender, or transfer time
   (`src/api/routes.js:505-528`). The slip image is the only evidence; reuse
   across orders/shops is undetectable; partial/overpayment cannot be
   represented; approval always means "paid in full".
3. **Payment destination config is minimal and unenforced.**
   `payment_info` is only `{kbzpay,wavepay} x {name,phone}`
   (`src/services/storefront.js:34-48`, `src/api/routes.js:266-287`): no bank
   transfer, QR, instructions, enable/disable, display order, or COD control.
   `placePublicOrder` never checks it, so customers can select an unconfigured
   method and COD is always offered. No destination snapshot is stored.
4. **No explicit verification decision.** There is no approve/reject/
   request-new-slip endpoint, no rejected status, no verified_by/at/reason.
   Reject = cancel the whole order (`src/api/routes.js:1414-1443`), terminal
   for the customer. Any MANAGER can verify money; refunds are owner-only.

Plus one HIGH security finding outside payments proper: loyalty points can be
redeemed at public checkout by anyone who knows the customer's phone number,
with no OTP/ownership check (`src/api/routes.js:500-525`,
`src/services/storefront.js:573-607`, `src/services/promotions.js:62-82`).

## B. Verified Existing Architecture

- Stack verified in repo: JavaScript ESM, React+Vite frontend, Node+Express,
  Drizzle ORM + `pg`, Zod, Vitest, Cloudflare R2 (`package.json`). Firebase
  Auth is NOT present; auth is first-party Argon2id/scrypt + opaque hashed
  cookie sessions + CSRF/Origin checks (`src/auth/password.js:29-35`,
  `src/auth/session.js:30-32,53-74`, `src/api/context.js:70-76`). The master
  prompt's Firebase line is stale.
- 22 migrations (`migrations/0001`..`0022`), 47 `CREATE TABLE`s, 47
  `FORCE ROW LEVEL SECURITY` statements.
- Money: integer minor units, BIGINT, MMK exponent 2 (15,000 MMK =
  1,500,000 minor), BigInt-safe arithmetic with overflow rejection
  (`src/services/money.js:3-15,32-83`). DB checks enforce
  `total = subtotal - discount` and line totals
  (`src/db/schema/orders.js:178-186,220-226`). A few `Number()` conversions
  remain in subscriptions/finance/pricing (LOW, harmless at MMK scale).
- Tenant model: shop-scoped everything; membership checked before handlers,
  non-members get 404 (`src/api/context.js:107-125`); transaction-local
  `SET LOCAL ROLE cosmatic_app` + GUCs (`src/db/tenant-context.js:12-35`);
  missing context fails closed via NULLIF policies
  (`migrations/0004_rls_grants.sql:75-103`).
- Platform Admin is separate: role read from DB `platform_admins`, never from
  client input; default-deny permission matrix; billing/subscription writes
  super_admin only (`src/api/context.js:172-193`,
  `src/services/platform-admin.js:67-95`). MFA (TOTP) exists but is optional;
  if not enrolled the destructive-action gate is a no-op
  (`src/services/platform-admin.js:540-542`).
- Central catalog + shop custom products coexist (XOR), shops publish
  selections to their storefront; verified in prior slices and schema.
- R2: public image bucket and separate private slip bucket by design; slip
  config fails closed in production if missing/identical to public bucket
  (`src/storage/slip-storage.js:163-182,293-302`). Actual Cloudflare bucket
  privacy and deployed env: **unverified in this run**.
- Env names only were inspected (`.env.example`); values never read. Env
  schema does not boot-validate R2/MFA/CORS/HTTPS requirements
  (`src/config/env.js:4-35`) — MEDIUM.

## C. Current Payment Workflow

Trace (frontend -> API -> service -> DB -> R2):

1. Customer checkout `frontend/src/pages/Storefront.jsx:995-1216`: method
   radios KBZPay/WavePay/COD always render; configured account name/phone and
   copy-phone shown; **amount to pay is not shown in the payment panel and the
   summary total does not subtract promo/loyalty** (`Storefront.jsx:1096-1146,
   1164-1183`) — wrong-amount risk. Slip upload with client resize/preview
   (`Storefront.jsx:193-218,1187-1202`). One idempotency key per payload,
   reused on retry (`Storefront.jsx:1001-1005,1057-1059`).
2. `POST /public/shops/:slug/orders` (`src/api/routes.js:500-595`): Zod body
   (name/phone/address/note, method enum, items, slip, promo, loyalty); slip
   required+magic-byte validated for transfer (`routes.js:145-159,529`);
   slip uploaded to private R2 (or inline legacy), compensating delete on
   failure/replay (`routes.js:580-593`); idempotency claim + order atomic in
   one tenant transaction (`src/services/idempotency.js:151-225`).
3. `placePublicOrder` (`src/services/storefront.js:419-745`): subscription
   gate, DB prices only, sorted variant `FOR UPDATE` stock lock + immediate
   deduction, customer find-or-create by phone under advisory lock, atomic
   promo claim + loyalty debit, order + snapshot items, history + audit.
   Transfer -> fulfillment+payment `pending_verification`, 48h reservation;
   COD -> `confirmed` + `cod_pending`, 7-day reservation
   (`storefront.js:375-376,481-486`).
4. Owner verification is implicit: PATCH order status
   (`routes.js:1414-1443`); `pending_verification -> confirmed|delivering|
   completed` flips payment to `paid` (`orders.js:60-76,406-413`);
   `cod_pending -> completed` flips to `paid`; cancel restores stock once and
   reverses promo/loyalty. Slip viewed via 5-minute signed URL in order
   detail (`routes.js:1350-1406`); list card allows one-tap confirm without
   opening the slip (`frontend/src/pages/Orders.jsx:191-201,278-289`).
5. Separate internal ledger: `POST /payments` (unlinked), allocate to order,
   owner-only refunds (`routes.js:1469-1592`, `src/services/payments.js:51-170`)
   with allocation/refund caps and currency match under row locks. Public
   verified payments never enter this ledger (Section A.1).
6. Subscription billing is a separate domain: platform admin records manual
   payments against invoices (`src/services/subscriptions.js:106-236`);
   shop-facing page is read-only and gives no platform account/QR/slip
   submission path (`frontend/src/pages/ShopLayout.jsx:1097-1142`).
7. Finance register is manual income/expense only; order payments never
   auto-post (`src/services/finance.js:5-9`).
8. Customer notification: none for verification result. Confirmation is a
   static thank-you (`Storefront.jsx:1225-1263`); no order tracking, no
   rejection reason delivery, no resubmission.

## D. Database and ERD Review

Existing payment-relevant tables: `shops` (jsonb `payment_info`),
`orders`, `order_items`, `order_status_history`, `payments`,
`payment_allocations`, `refunds`, `customers`, `subscription_plans`,
`subscriptions`, `subscription_invoices`, `subscription_payments`,
`financial_transactions`, `audit_logs`, `idempotency_keys`, promo/loyalty
tables (migration 0022). Composite tenant FKs on
orders/payments/allocations/refunds (`migrations/0007:92-180`).

Strengths: allocation caps (<= order total, <= payment amount), refund cap
(<= allocated), currency match, row locking order-then-payment
(`src/services/payments.js:21-149`); append-only audit/history grants.

Gaps: no `shop_payment_methods` table; no payment evidence/claim columns
(txn ref, claimed amount, sender, transfer time, slip hash); no verification
history; `external_reference` not unique on payments or subscription payments
(`src/db/schema/orders.js:269,278-284`); no delivery fee/tax columns; no
`created_by` on allocations; customers lack unique `(shop_id, phone)`
(dedupe relies on advisory lock); `voided` statuses exist with no void
endpoint; invoice `payments[]` history is rendered by UI but never returned
by API (dead code, `frontend/src/pages/Platform.jsx:828-841` vs
`src/services/platform-admin.js:1216-1235`).

Proposed smallest safe schema (design only, not implemented):

- `shop_payment_methods` (id, shop_id FK, method enum
  kbzpay/wavepay/bank_transfer/cod/other, account_holder_name,
  account_number, bank_name nullable, qr_object_key nullable (public image
  bucket), instructions, is_enabled, display_order, created/updated_by/at;
  unique partial index one enabled row per (shop_id, method, account_number);
  RLS tenant policy + FORCE; owner-only writes).
- `order_payment_claims` (id, shop_id, order_id composite FK,
  payment_method_id FK + destination snapshot jsonb, claimed_amount_minor
  bigint >0, currency, transaction_reference, sender_name, sender_account,
  transferred_at, slip_object_key, slip_sha256, status
  pending_verification/verified/rejected/expired, verified_by/at,
  rejected_by/at/reason, verified_amount_minor; unique
  (shop_id, method, transaction_reference) where reference not null; unique
  (shop_id, slip_sha256) warning-level; RLS + FORCE).
- On verify: atomically create `payments` + `payment_allocations` rows from
  the claim so one ledger serves public and manual payments, refunds, and
  finance. Keep `orders.payment_status` as a derived cache only.
- `refunds` additions: external_reference, refunded_at, destination_account,
  method; unique (shop_id, external_reference) where not null.
- `orders` additions: delivery_fee_minor bigint default 0 with total check
  updated; COD collected amount/at/by on completion.

```mermaid
erDiagram
  SHOPS ||--o{ SHOP_PAYMENT_METHODS : configures
  SHOPS ||--o{ ORDERS : owns
  ORDERS ||--o{ ORDER_ITEMS : contains
  ORDERS ||--o{ ORDER_PAYMENT_CLAIMS : "customer claims"
  SHOP_PAYMENT_METHODS ||--o{ ORDER_PAYMENT_CLAIMS : "destination snapshot"
  ORDERS ||--o{ PAYMENT_ALLOCATIONS : "settled by"
  PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : allocated
  ORDER_PAYMENT_CLAIMS ||--o| PAYMENTS : "verified creates"
  ORDERS ||--o{ REFUNDS : refunded
  SHOPS ||--o{ CUSTOMERS : owns
  SHOPS ||--|| SUBSCRIPTIONS : subscribes
  SUBSCRIPTIONS ||--o{ SUBSCRIPTION_INVOICES : billed
  SUBSCRIPTION_INVOICES ||--o{ SUBSCRIPTION_PAYMENTS : "platform manual"
```

## E. Multi-Tenant Security Review

Verified strong: membership-first 404, shop-scoped queries everywhere
inspected, composite FKs, FORCE RLS 47 tables, fail-closed missing context,
transaction-local role/GUC (no pool leak), platform role from DB with
default-deny, CSRF+Origin on authenticated mutations, exact-origin CORS,
Argon2id, hashed sessions/tokens, PG-backed rate limits.

Attack scenarios (code-level outcome):
1. Shop A member requests Shop B order under A shopId -> 404, no slip URL
   (`routes.js:1354-1406`). Blocked.
2. Direct Shop B shopId as non-member -> 404 before handler
   (`context.js:114-121`). Blocked.
3. Cross-tenant payment/order IDs in allocate/refund -> shop-scoped locks,
   not found (`payments.js:21-68,132-141`). Blocked.
4. Cross-tenant approve/status -> shop-scoped lock (`orders.js:41-53`).
   Blocked.
5. Slip key tampering: signed-URL key shop segment is not re-checked against
   the order's shop (`slip-storage.js:224-231,287-290`); client cannot set
   the key today, so no direct exploit; defense-in-depth gap (LOW).
6. DB credential leak: RLS trusts session-set GUC
   `app.is_platform_admin` (`migrations/0004:50-69`); anyone with DB login can
   set it. RLS is not a boundary against credential leak/SQLi. Roles are
   NOLOGIN NOBYPASSRLS in migrations (`0001:19-27`); production LOGIN grants
   unverified. `cosmatic_readonly` has broad SELECT incl. payments/customers
   (`0008:188-190`, `0011:130-134`) — HIGH if that credential was ever issued.
7. Insider: MANAGER can view slips, approve orders, record+allocate payments
   (`context.js:114-125`, `routes.js:1350-1553`); no four-eyes. Audit only.
8. Loyalty theft by phone number (Section A) — HIGH, unauthenticated.
9. Fake-order stock DoS: 20 orders/10min/IP, qty up to 999, 48h/7d
   reservation (`rate-limit.js:30-33`, `routes.js:503,514-522`). IP rotation
   can lock a shop's stock. MEDIUM.
10. Platform audit read is granted to catalog_admin/support and returns full
    before/after data incl. payment account name/phone
    (`platform-admin.js:67-86,1305-1337`, `routes.js:362-366`). LOW-MEDIUM.

## F. Payment Security Review

- Fake slips: cannot be prevented; mitigation is owner verification, but UI
  allows confirm without viewing slip and shows no claimed amount/ref to
  match (P1 UX). OCR/AI must remain assist-only; none exists today.
- Reused slip/txn ref: undetectable today (no hash, no ref field, no
  uniqueness). P1.
- Duplicate submission: checkout idempotency is atomic and correct when the
  key is sent (frontend sends it); key is optional at API level. Payments,
  refunds, finance, status transitions have no idempotency; UI record+
  allocate is two POSTs, retry duplicates the payment
  (`Orders.jsx:862-865`). MEDIUM.
- Amount manipulation: server prices from DB; customer cannot set total.
  But customer can send wrong amount undetected (no claimed amount), and
  checkout display may induce overpayment (promo/loyalty not subtracted).
- Currency mismatch: allocation checks currency; checkout currency is shop
  currency. OK.
- Unauthorized approval: cross-tenant blocked; manager approval allowed by
  design (owner decision needed).
- Replay: idempotency replay/conflict handled; slip in hash means re-encoded
  slip retry becomes 409 (`routes.js:529-537`).
- Race/concurrent approval: status transitions lock the order row; double
  approve is idempotent in effect. Concurrent allocate/refund capped under
  locks. Real concurrency is untested (Section J).
- Refunds: owner-only, capped, but no destination/ref/date, paymentId not
  checked as allocated to that order, allowed on any order status, no
  idempotency (`payments.js:114-149`). MEDIUM.
- R2 slips: private bucket design, fail-closed, magic-byte + 2MB limit,
  server-generated random keys `private/payment-slips/{shopId}/{uuid}`,
  raw key never returned, 5-min signed URL (hard cap 15), compensating
  delete. No presigned upload (server-mediated data URL; 8MB JSON body).
  No full decode/re-encode, no EXIF strip, no slip dimension check
  (`slip-storage.js:49-121`). Legacy inline slips return full data URL with
  no expiry (`slip-storage.js:316-324`).
- Reservation expiry can auto-cancel a genuinely paid order after 48h if the
  owner is slow to verify (`orders.js:482-538`). MEDIUM.

## G. Payment State Machine

Current (verified): fulfillment `draft, pending_verification, confirmed,
delivering, completed, cancelled`; order payment `unpaid,
pending_verification, cod_pending, partial, paid, refunded`; payments/refunds
`recorded|voided`. Payment status is partly a side-effect of fulfillment
transitions — the core modelling flaw. Derived status from allocations can
disagree with stored status (public paid vs derived unpaid; fully refunded
derives `unpaid`, never `refunded`, `payments.js:183-187`).

Recommended separation: claim status (pending_verification -> verified |
rejected | expired; rejected -> new claim allowed), payment record
(recorded -> voided), allocation (immutable; reversal row), refund
(requested -> recorded -> voided), order payment status derived only
(unpaid/partial/paid/refunded/partially_refunded), subscription invoice
(unpaid/partial/paid/void). Forbidden: verified claim re-decided; refund >
allocated - refunded; allocation to cancelled order; COD claim with slip
verification semantics.

```mermaid
stateDiagram-v2
  [*] --> PendingVerification: customer submits claim+slip
  PendingVerification --> Verified: owner/manager approves (creates payment+allocation)
  PendingVerification --> Rejected: owner rejects with reason
  PendingVerification --> Expired: reservation window passes
  Rejected --> PendingVerification: customer resubmits new claim
  Verified --> PartiallyRefunded: partial refund recorded
  Verified --> Refunded: full refund recorded
  PartiallyRefunded --> Refunded: remaining refunded
  Verified --> [*]
  Refunded --> [*]
```

## H. Financial Integrity Review

Scenario outcomes today: wrong amount — undetectable, approve = paid in full;
duplicate txn ref — no field, undetectable; same slip twice — undetectable;
partial payment — only via manual allocation, overwrites pending_verification
semantics; overpayment — no representation, subscription overpayment allowed
(`subscriptions.js:209-217`); double approve — safe (row lock, idempotent
flip); simultaneous staff approve — safe in code, untested; cancel while
pending — stock/promo/loyalty reversed, slip orphan retained in R2; refund
after confirm — impossible for public orders (ledger split), capped for
manual; partial refund — works, status `partial`, no partially_refunded;
expiry before verification — auto-cancel even if money received; wrong-order
allocation — possible by staff error, no reversal endpoint (voided status
unused). Zero-total orders still demand a slip and never derive paid (LOW).
Delivery fee/tax absent, so "amount to send/collect" is ambiguous (MEDIUM).
Finance never auto-posts; duplicate finance entries double-count.

## I. Frontend / UX Review

Customer: mobile basics strong (54px inputs, 48px targets, copy-phone,
single-column). Missing: QR display, amount-to-pay in payment panel, correct
discounted total, txn ref/amount/date inputs, slip guidance, order tracking,
rejection reason, resubmission, payment history. Unconfigured methods shown
then blocked instead of hidden.
Owner: pending tab default, slip lightbox (no zoom), tel/sms actions.
Missing: verification queue with claim data, approve confirmation, reject
with reason + resubmit request, payment/refund history, verifier attribution,
remaining-balance hints, external reference input (backend supports, UI never
sends, `Orders.jsx:862-863`).
Settings: name+phone only, no format validation, no QR, COD hard-coded on,
slug+payments saved together (`StorefrontSettings.jsx:23-32,197-338`).
Platform/subscription: shop cannot pay in-app; invoice history dead code;
invoice-create amount inputs silently ignored (`Platform.jsx:894-919`);
lists truncate at 100 without pagination in several places.

## J. Test Coverage

Executed in this audit: backend `npm test` — **315/315 passed** (25 files);
frontend `npm test` — **92/92 passed** (13 files). No other execution claimed.

Covered well: slip required/invalid/oversized, COD vs transfer separation,
reservation expiry, slip private storage + fail-closed + compensating delete,
checkout idempotency replay/conflict, allocation/refund caps, manager cannot
refund, RLS isolation incl. WITH CHECK, cross-tenant IDOR, subscription
lifecycle/invoice/partial payment, finance report.

Missing: all real concurrency (explicitly disclaimed
`tests/db09.test.js:10-12`); slip reuse / duplicate txn ref / wrong amount
(no fields exist); refund idempotency, partial->full sequence, cross-tenant
refund; reject-payment flow (does not exist); frontend payment interaction
tests (checkout, verification, settings, finance, platform) — zero; E2E —
none; payment history endpoints/UI; shop subscription self-pay (absent);
loyalty-by-phone abuse test.

Required security test matrix (acceptance for roadmap): tenant A cannot
view/download/approve tenant B payment or slip; unauthorized staff cannot
approve (per owner decision); duplicate txn ref rejected/warned; invalid/
partial/over amount handled per policy; expired signed URL rejected;
concurrent approve/allocate/refund/checkout produce single financial record;
allocations consistent; refunds capped; loyalty redeem requires ownership
proof; verified public payment creates allocation and is refundable.

## K. Risk Register

P0 (critical security/financial): none verified exploitable cross-tenant.
Closest: loyalty redeem by phone number (HIGH; small monetary value, real
abuse) — treat as P0 if loyalty is enabled for pilot shops.

P1 (controlled pilot): PAY-01 ledger split / public refund impossible;
PAY-02 no claim fields (ref/amount/sender/time) + slip reuse; PAY-03 payment
method config (bank/QR/enabled/order/COD) + checkout enforcement + snapshot;
PAY-04 explicit verify/reject/resubmit + decision audit; PAY-05 checkout
amount display correctness; PAY-06 loyalty ownership; PAY-07 idempotency on
payments/refunds/finance/status; PAY-08 subscription self-pay submission or
documented out-of-band process; PAY-09 reservation expiry vs paid order.

P2 (public launch): PAY-10 delivery fee + COD collection record; PAY-11
refund destination/ref/date + reversal/void; PAY-12 payment/refund history
API+UI; PAY-13 manager permission matrix/four-eyes; PAY-14 platform MFA
mandatory + catalog-write MFA policy; PAY-15 env boot validation + R2/email
timeouts + external calls out of DB transactions; PAY-16 fake-order DoS
controls (shop+phone limits); PAY-17 image decode/re-encode/EXIF; PAY-18
concurrency + frontend payment tests + E2E; PAY-19 invoice history/amount UI
bugs; PAY-20 audit-read least privilege.

P3 (future): OCR assist (never auto-approve), provider-neutral gateway
adapter if Myanmar APIs ever exist, reconciliation exports, multi-branch.

## L. Recommended Architecture

Keep the existing architecture; do not rewrite. Add the claim-based manual
verification loop (Section D schema), unify the ledger by creating
payment+allocation on verification, derive order payment status, keep slips
private in R2 with signed URLs, keep subscription billing separate but reuse
the same claim pattern for shop->platform payments. Provider-neutral only as
a `method` enum + claim fields; no fake gateway/webhook. OCR, if added,
pre-fills claim fields for owner confirmation only.

```mermaid
flowchart LR
  C[Customer storefront] -->|method + claim + slip| API[Express API]
  API -->|private object| R2[(R2 private slip bucket)]
  API --> DB[(Neon PostgreSQL + RLS)]
  O[Shop owner] -->|verify / reject with reason| API
  API -->|verified: payment + allocation| DB
  P[Platform admin] -->|subscription billing separate| API
```

## M. Implementation Roadmap

Each task: small, reviewable, tests required, no prod migration without
backup branch + owner approval.

- PAY-01 P1 Unify ledger: verify creates payment+allocation; backfill plan
  for existing paid public orders. DB+API. Accept: verified order shows
  net_paid=total, refundable, no double count.
- PAY-02 P1 Claim fields + slip hash + duplicate ref/slip detection.
  DB+API+UI. Accept: duplicate ref blocked/warned per policy.
- PAY-03 P1 Shop payment methods table + settings UI + checkout enforcement
  + destination snapshot. Accept: unconfigured/disabled method not offered;
  QR/instructions shown.
- PAY-04 P1 Verify/reject/resubmit endpoints + decision audit + customer
  status view. Accept: reject keeps order alive, reason visible, resubmit
  works, verifier recorded.
- PAY-05 P1 Checkout totals: discounted amount-to-pay prominent + copy
  amount. Accept: promo/loyalty total matches server total.
- PAY-06 P0/P1 Loyalty ownership: OTP or disable redeem until verified.
  Accept: phone-only redeem impossible.
- PAY-07 P1 Idempotency keys on payments/refunds/finance/status; atomic
  record+allocate UI. Accept: retry creates one record.
- PAY-08 P1 Subscription payment submission (claim pattern) or documented
  manual process. Accept: shop can submit slip+ref in-app.
- PAY-09 P1 Expiry grace for slip-submitted orders + owner warning.
- PAY-10..PAY-20 P2 as listed in Section K, each with the Section J tests.
- PAY-21 P3 OCR assist design only after P1 loop is live.

Complexity: PAY-01/02/03/04 medium each (schema+API+UI+tests); PAY-05/06/07
small-medium; PAY-08 medium; P2 items small-medium individually.

## N. Owner Decisions Required

1. Loyalty redeem: OTP now, or disable redeem until OTP exists?
2. Who may verify payments: owner only, or owner+manager? Four-eyes?
3. Duplicate txn ref / reused slip: hard block or warn-and-allow?
4. Partial payment: allow (order stays partial) or full-amount only?
5. Overpayment: credit/refund/keep? Who records it?
6. Reject policy: resubmit window, max attempts, stock held how long?
7. Reservation expiry: extend when slip submitted? Owner alert channel?
8. Delivery fee model: flat/per-township/free-above? COD fee?
9. Refund destination verification and who may refund (owner-only today)?
10. Subscription payment: in-app claim submission, and platform account/QR?
11. Manager access to slips/finance: keep or restrict?
12. Platform MFA mandatory for super_admin before pilot?

## O. Final Engineering Verdict

**LIMITED SHOP PILOT READY** — COD-first, plus manual transfer for a small
number of supervised shops whose owners verify slips in their wallet before
confirming, with loyalty redeem disabled or accepted as a known abuse risk,
and refunds handled out-of-band until PAY-01 lands.

Evidence: 315/315 backend and 92/92 frontend tests pass; tenant isolation,
RLS, idempotent checkout, private slips, and allocation/refund caps are
verified in code and tests. Blocking public launch: ledger split, missing
claim/verification model, minimal payment config, no subscription self-pay,
untested concurrency, and zero frontend payment tests.

STOP. No implementation without explicit owner approval.
