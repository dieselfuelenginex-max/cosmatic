# COSMATIC — API Catalogue

> Status key: **EXISTING** = present in `src/api/routes.js` /
> `src/app.js` at the audited baseline (2026-12-19, see
> `docs/reviews/MASTER-AUDIT.md`). **PLANNED** = agreed contract from
> the Master Implementation Spec, the Firebase-removal brief
> (`docs/reviews/COSMATIC-FIREBASE-REMOVAL-AND-CODE-HARDENING.md`) and
> `docs/reviews/AUTH-MIGRATION-PLAN.md`, being implemented by parallel
> workstreams — verify against the merged code before relying on it.
> Planned endpoints must never be described to users as live until
> they are implemented, tested and deployed.
> **Update during audit:** parallel workstreams landed
> `src/api/auth-routes.js`, `members-routes.js`, `platform-routes.js`,
> `shop-extras-routes.js` and migrations 0014–0016 while this
> catalogue was being written. Paths below were reconciled to those
> files; behaviour/status still require merged test evidence before
> being called verified or live.

## Conventions (existing)

- Base URL: API origin (local `http://localhost:3000`, production
  `https://cosmatic-api.onrender.com`). Paths are **not** versioned
  yet (no `/api/v1` prefix) — see audit finding; adding a version
  prefix later needs a compatibility/deprecation plan.
- JSON only. Request body limit 4 MB (payment-slip data URL).
- Money is always integer **minor units** (`amountMinor`,
  `total_minor`, …) with an ISO 4217 currency code. MMK exponent is 2
  (15,000 MMK = `1500000` minor). Never send floats for money.
  Note: responses currently serialize minor units as JSON numbers;
  values must stay within `Number.MAX_SAFE_INTEGER` (audit finding —
  safe-integer boundary enforcement is planned hardening).
- Errors: `{ "error": { "code": "...", "message": "..." } }` with a
  stable machine-readable `code`. Success bodies are endpoint-specific
  objects (no global success envelope yet).
- Pagination (list endpoints): `limit` 1–100 (default 50) +
  `offset` ≥ 0, unless stated otherwise. Some lists return `total`,
  others do not yet (noted per endpoint).
- Validation: Zod on params/query/body. Unknown body fields are
  stripped, not rejected (except `PATCH /shops/:shopId/settings`,
  which is strict). Server-side totals/prices/stock are authoritative;
  client-sent prices/totals are ignored.
- Tenant rule: `:shopId` in the path is **not** authorization. Every
  shop route checks active `shop_members` membership server-side
  inside a tenant-context (RLS) transaction. Non-members get
  `404 NOT_FOUND` (shop existence is not leaked). `OWNER`-only
  endpoints return `403 FORBIDDEN` for managers.
- Subscription gate: shop mutations are blocked with
  `403 SUBSCRIPTION_READ_ONLY` (or `LIMIT_EXCEEDED` on product/order
  create) when the subscription is past-due/expired/none; reads stay
  allowed. Plan limits (products, orders/month, managers) come from
  the approved OD-06 plans.
- Idempotency: `Idempotency-Key` header (≤200 chars) is honoured on
  owner order-create and payment-allocate (scope = shop+user+
  operation; same key + same body replays the stored response, same
  key + different body → `409 IDEMPOTENCY_CONFLICT`). It is currently
  **optional** there and **absent** on public checkout (planned fix —
  see below).
- Audit: shop/platform mutations write an `audit_logs` row in the
  same transaction.

### Error codes (existing, `src/api/http.js`)

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION` | 400 | Zod/DB-constraint validation failure |
| `UNAUTHORIZED` | 401 | Missing/invalid credentials |
| `FORBIDDEN` | 403 | Authenticated but not allowed (incl. suspended user, manager on owner-only action, non-admin on platform route) |
| `LIMIT_EXCEEDED` | 403 | Plan limit reached / no active subscription |
| `SUBSCRIPTION_READ_ONLY` | 403 | Past-due/expired subscription, mutation blocked |
| `NOT_FOUND` | 404 | Missing resource **or** non-member shop access |
| `DUPLICATE` | 409 | Unique-constraint conflict (e.g. slug) |
| `IDEMPOTENCY_CONFLICT` | 409 | Key reused with different body / in progress |
| `INVALID_TRANSITION` | 409 | Illegal order/payment state transition |
| `INSUFFICIENT_STOCK` / `OUT_OF_STOCK` | 409 | Stock cannot cover the operation |
| `ALLOCATION_CAP` / `REFUND_CAP` | 409 | Allocation/refund would exceed payable/refundable |
| `SUBSCRIPTION_EXISTS` | 409 | Second active subscription attempted |
| `NO_PRICE` / `CURRENCY_MISMATCH` | 422 | Variant has no price / currency ≠ shop currency |
| `RATE_LIMITED` | 429 | Public-endpoint rate limit (existing); auth limits planned |
| `AUTH_NOT_CONFIGURED` | 503 | Baseline Firebase verifier unconfigured (removed by planned auth) |
| `INTERNAL` | 500 | Unexpected error; no stack/SQL/secret leakage |

Planned additions (auth/hardening): `CSRF_INVALID` (403),
`EMAIL_NOT_VERIFIED` (403), generic `INVALID_CREDENTIALS` (401, same
for unknown email and wrong password), `TOKEN_INVALID_OR_EXPIRED`
(400, same for verification/reset failures). Final names must match
the merged implementation.

## Authentication

### Existing at baseline (being removed)

`Authorization: Bearer <Firebase ID token>` on `/shops`, `/categories`,
`/brands`, `/products`, `/platform` prefixes; first login
auto-provisions `users` + `user_identities(provider='firebase')`.
This is the legacy mechanism the planned first-party auth replaces.
Do not build new clients against it.

### Planned first-party auth (contract)

Owner decisions (2026-12-19): **open self-registration**;
**no email provider configured yet** (production verification/reset
delivery is blocked until one is chosen — see `docs/DEPLOYMENT.md`);
browser cookie is cross-site **`SameSite=None; Secure; HttpOnly`**
(frontend/API are different `onrender.com` subdomains) with mandatory
**CSRF synchronizer token + Origin allowlist** checks; the existing
owner account (Bernard / shop Moon) is migrated by attaching his
email to the existing `users` row and issuing a **password-setup**
token — internal user id, memberships and data are preserved, no
password is created for him, and the legacy `user_identities` row is
retained for traceability.

Session model: opaque random session secret in cookie
`cosmatic_session` (`Path=/`, no `Domain`, `HttpOnly`, `Secure` in
production, `SameSite=None` cross-site); only SHA-256 hashes of the
session and CSRF secrets are stored (`user_sessions`). Passwords are
Argon2id hashes (12–128 chars, no composition rules). Verification /
reset tokens are single-use, expiring, hashed at rest
(`auth_tokens`), and issuing a new one invalidates older ones for the
same purpose. Login/register/verify/reset are rate-limited (shared
store, planned). Responses never reveal whether an email exists.
Unverified accounts cannot create shops or perform privileged
actions. Password reset/change revokes other sessions; logout revokes
the current session; suspended/deleted users cannot authenticate.
No session secret is ever stored in `localStorage`.

| Method | Path | Auth | Contract |
|---|---|---|---|
| POST | `/auth/register` | public + Origin + rate limit | `{email, password, displayName?}` → creates user + verification token; generic response if email already registered; sets session only per merged policy for unverified users |
| POST | `/auth/login` | public + Origin + rate limit | `{email, password}` → generic `401` on unknown email **or** wrong password (dummy-hash timing); on success sets `cosmatic_session` cookie and returns `{user, csrfToken}` |
| POST | `/auth/logout` | session + CSRF + Origin | Revokes current session, clears cookie with matching attributes |
| GET | `/auth/me` | session | `{user: {id, email, displayName, emailVerified, status}, csrfToken}` — never hashes/tokens |
| GET | `/auth/csrf` | session | Returns/refreshes the CSRF token for `X-CSRF-Token` header use |
| POST | `/auth/verify-email` | public + Origin + rate limit | `{token}` → consumes one-time token, sets `email_verified_at` |
| POST | `/auth/resend-verification` | session or generic public + rate limit | Re-issues verification token; generic response; blocked in production until email provider exists |
| POST | `/auth/forgot-password` | public + Origin + rate limit | `{email}` → always generic accepted response |
| POST | `/auth/reset-password` | public + Origin + rate limit | `{token, newPassword}` → consumes token, updates Argon2id hash, revokes all sessions |
| POST | `/auth/change-password` | session + CSRF + Origin | `{currentPassword, newPassword}` → updates hash, revokes other sessions, rotates current session |
| GET | `/auth/sessions` | session | List own active sessions (created/last-seen/expiry, user-agent; no secrets) |
| DELETE | `/auth/sessions/:id` | session + CSRF + Origin | Revoke one own session |
| PATCH | `/auth/profile` | session + CSRF + Origin | Update profile fields (display name; email change needs re-verification — policy to confirm in implementation) |

CSRF/Origin rule (planned): every state-changing cookie-authenticated
request (POST/PUT/PATCH/DELETE) must send `X-CSRF-Token` matching the
session's CSRF secret **and** an `Origin` in `CORS_ALLOWED_ORIGINS`.
CORS is configured with exact-origin reflection +
`Access-Control-Allow-Credentials: true` (never `*`); CORS alone is
not CSRF protection. Public storefront POSTs carry no session
authority and must ignore any session cookie that happens to be sent.

## Existing endpoints (baseline catalogue)

Auth column: `user` = authenticated user; `member` = active shop
member (OWNER or MANAGER); `OWNER` = shop owner only;
`platform` = active `platform_admins` row; `public` = no auth.
"Mutation gate" = subscription read-only/limit gate applies.

### Health & shops

| Method | Path | Auth | Request → Response / notes |
|---|---|---|---|
| GET | `/health` | public | → `{status:"ok", service:"cosmatic", slice}`. Liveness only; does not check DB (readiness endpoint planned) |
| POST | `/shops` | user | `{name, slug, currencyCode="MMK"}` → 201 `{shop, role:"OWNER", subscriptionId}`. Creates shop + OWNER membership + settings + 14-day Trial in one tenant transaction. Duplicate slug → 409. Currency is fixed at creation (OD-04) |
| GET | `/shops` | user | → `{shops:[{id,name,slug,currency_code,status,role}]}` for active memberships |
| GET | `/shops/:shopId` | member | → `{shop:{…,payment_info}, role}` |
| PATCH | `/shops/:shopId/settings` | OWNER, mutation gate | Strict body `{slug?, paymentInfo?}`; `paymentInfo={kbzpay:{name,phone}\|null, wavepay:{name,phone}\|null}` merges per key, explicit `null` clears. Duplicate slug → 409 |

### Central catalog (read) & platform catalog (write)

| Method | Path | Auth | Request → Response / notes |
|---|---|---|---|
| GET | `/categories` | user | `limit/offset` → `{categories}` active only, ordered by name; no `total` |
| GET | `/brands` | user | `limit/offset` → `{brands}` active only; no `total` |
| GET | `/products` | user | `limit/offset` → `{products:[{…,variants:[{id,name,sku}]}]}` active products + active variants; no search/filter/`total` yet |
| POST | `/platform/categories` | platform | `{name, nameMy?, slug, parentId?, description?}` → 201 `{category}` |
| POST | `/platform/brands` | platform | `{name, nameMy?, slug, description?}` → 201 `{brand}` |
| POST | `/platform/products` | platform | `{name, nameMy?, description?, categoryId?, brandId?, variants:[{name, sku?, barcode?}]}` (1–50 variants) → 201 `{product, variants}` |

No central-catalog update/archive, ingredients, or product-image
endpoints exist yet (tables exist; see Planned).

### Shop catalog, pricing, inventory

| Method | Path | Auth | Request → Response / notes |
|---|---|---|---|
| POST | `/shops/:shopId/products` | member, product limit | Exactly one of `centralProductId` / `customName` (XOR, OD-01); `variants` 1–50, each exactly one of `centralVariantId` / `customVariantName`, optional `sku`, `priceMinor`, `stockQuantity`; optional metadata (`category` enum, `imageUrl`, `skinTypes`, `targetConcerns`, `keyIngredients`, `howToUse`, `avoidWarnings`, overrides). → 201 `{product, variants}`. Central product/variant must be active and belong together |
| GET | `/shops/:shopId/products` | member | `limit/offset` → `{products}` active listings with variants (`priceMinor`, `quantityOnHand`), first-variant `priceMinor`, summed `stockQuantity`; no `total`/search |
| POST | `/shops/:shopId/demo-seed` | member, mutation gate | Seeds 12 demo products idempotently (product-limit aware) → 201 result. **Production exposure is an audit finding** — planned to restrict/disable outside demo use |
| POST | `/shops/:shopId/assistant` | member | `{message, history?}` → deterministic rule-based Burmese reply `{reply, products}` grounded in shop data. `history` is accepted but currently ignored (stateless). No external AI provider (owner decision: provider disabled, deterministic fallback is the product behaviour) |
| PUT | `/shops/:shopId/variants/:variantId/price` | member, mutation gate | `{amountMinor ≥ 0, reason?}` → sets current price + appends `price_history` atomically; currency = shop currency |
| POST | `/shops/:shopId/variants/:variantId/movements` | member, mutation gate | `{movementType: opening\|purchase\|sale\|return\|adjustment\|reversal, quantityDelta ≠ 0, reason?}` (reason required for adjustment) → 201 balance result; negative stock rejected. Note: `damaged` from the spec/dictionary is **not** in the current CHECK/service list |
| GET | `/shops/:shopId/variants/:variantId/quantity` | member | → `{variantId, quantityOnHand}` |

No shop-product/variant edit or archive, price-history read,
inventory-history, low-stock, or reconciliation endpoint exists yet.

### Customers

| Method | Path | Auth | Request → Response / notes |
|---|---|---|---|
| POST | `/shops/:shopId/customers` | member, mutation gate | `{name, phone?, email?, notes?}` → 201 `{customer}`. Shop-scoped identity (OD-03) |
| GET | `/shops/:shopId/customers` | member | `limit/offset` → `{customers}` active only; no search/`total` |

No customer edit/archive, address, or detail endpoint exists yet
(`customer_addresses` table exists).

### Orders, payments, refunds

Order statuses (existing): `draft`, `pending_verification`,
`confirmed`, `delivering`, `completed`, `cancelled`. Draft does not
deduct stock; confirming a draft deducts (`sale` movements);
cancelling a stock-deducted order restores stock once via reversal
movements. Derived payment status from allocations − refunds:
`unpaid` / `partial` / `paid`. **Known conflation:** public COD and
transfer orders both enter `pending_verification`; separating
payment-verification state from fulfilment state is planned.

| Method | Path | Auth | Request → Response / notes |
|---|---|---|---|
| GET | `/shops/:shopId/orders` | member | `limit/offset`, `status?`, `search?` (order number / customer name / phone) → `{orders, limit, offset, total}` newest first; rows include `payment_status`, `net_paid_minor`, `payment_method`, `has_payment_slip` (slip body never in list) |
| POST | `/shops/:shopId/orders` | member, orders/month limit, idempotent | `{customerId?, items:[{variantId, quantity>0, discountMinor?}] (1–100), discountMinor=0, notes?}` → 201 `{order}` draft with name/variant/SKU/price snapshots; totals computed server-side |
| POST | `/shops/:shopId/orders/:orderId/confirm` | member, mutation gate | Draft → confirmed, deducts stock. Other statuses → 409 |
| POST | `/shops/:shopId/orders/:orderId/complete` | member, mutation gate | Confirmed → completed only (legacy narrow guard) |
| POST | `/shops/:shopId/orders/:orderId/cancel` | member, mutation gate | `{reason?}` draft/confirmed → cancelled; confirmed restores stock |
| GET | `/shops/:shopId/orders/:orderId` | member | → `{order, items, payment}` incl. customer snapshot fields and `payment_slip_url` (any member, incl. MANAGER — audit finding) |
| PATCH | `/shops/:shopId/orders/:orderId/status` | member, mutation gate | `{status: confirmed\|delivering\|completed\|cancelled, reason?}` general transition table (pending_verification/confirmed/delivering paths); never re-deducts public orders; cancel restores once |
| POST | `/shops/:shopId/payments` | member, mutation gate | `{paymentMethod: cash\|kbzpay\|wavepay\|cb_pay\|bank_transfer\|other, amountMinor>0, externalReference?, notes?}` → 201 `{payment}` recorded-only, shop currency. Not gateway-verified |
| POST | `/shops/:shopId/payments/:paymentId/allocate` | member, mutation gate, idempotent | `{orderId, amountMinor>0}` → 201 `{allocationId, orderId, payment}`; caps: allocations ≤ order total and ≤ payment amount; currency must match; cancelled order rejected |
| POST | `/shops/:shopId/orders/:orderId/refunds` | **OWNER**, mutation gate | `{paymentId?, amountMinor>0, refundMethod, reason}` → 201 `{refundId, orderId, payment}`; refunds ≤ allocated/paid (OD-09) |

No payment/refund list or history endpoint exists yet.

### Finance & subscription (shop view)

| Method | Path | Auth | Request → Response / notes |
|---|---|---|---|
| POST | `/shops/:shopId/finance/categories` | member, mutation gate | `{name, direction: income\|expense}` → 201 `{category}`; unique per shop+direction |
| GET | `/shops/:shopId/finance/categories` | member | → `{categories}` active only |
| POST | `/shops/:shopId/finance/transactions` | member, mutation gate | `{categoryId?, direction, amountMinor>0, description?, occurredAt?}` → 201 `{transaction}`; direction must match category; shop currency. Income/expense register only — not accounting (OD-13), never auto-copied from order payments |
| GET | `/shops/:shopId/finance/transactions` | member | `limit/offset` → `{transactions}` newest first; no date-range/report/`total` yet |
| GET | `/shops/:shopId/subscription` | member | → `{subscription:{subscription, effectiveStatus, readOnly, graceEndsAt, limits, usage, checks}}`. Plans (OD-06): Trial 14d free (1 manager/50 products/100 orders-mo), Basic 15,000 MMK/mo (1/200/300), Pro 30,000 MMK/mo (5/unlimited/unlimited); 7-day past-due grace, read-only |

Subscription invoice/payment **services** exist
(`src/services/subscriptions.js`) but have **no API routes or UI**
yet — see Planned platform contracts.

### Public storefront (Phase 2A, owner-approved)

Phase 2A is owner-approved live scope and **supersedes** the Master
Spec §1.1 note that listed a customer storefront as a future area.
Unknown/suspended/malformed slug → `404` (indistinguishable).
Per-IP in-memory rate limits at baseline (shared limiter planned).

| Method | Path | Auth | Request → Response / notes |
|---|---|---|---|
| GET | `/public/shops/:slug` | public | `search?`, `category?` enum, `page≥1`, `limit 1–100` → `{shop:{id,name,slug,currencyCode,paymentInfo}, products, total, page, limit}`; one row per in-stock, priced, active variant. `paymentInfo` exposes the shop's KBZPay/WavePay name+phone by design for checkout |
| POST | `/public/shops/:slug/orders` | public, 20/10min/IP | `{customerName, customerPhone, shippingAddress, customerNote?, paymentMethod: kbzpay\|wavepay\|cod, items:[{variantId, quantity 1–999}] (1–50), paymentSlip?}` → 201 `{order}` in `pending_verification`; DB prices only, duplicate variants aggregated, stock deducted immediately, customer find-or-create by phone. Slip required for kbzpay/wavepay: png/jpeg/webp data URL ≤2 MB decoded, stored base64 in PostgreSQL **interim** (R2 unconfigured — owner decision). **Baseline gaps:** no idempotency key, no subscription check, no reservation expiry, MIME checked by regex only |
| POST | `/public/shops/:slug/assistant` | public, 60/10min/IP | `{message, history?}` → same deterministic grounded reply as owner assistant, with `variantId` for add-to-cart. Baseline gap: displayed stock aggregates across variants while `variantId` is one variant |

Planned public-checkout contract changes (owner decisions):
`Idempotency-Key` required (one key per checkout attempt, reused on
retry; scope shop+operation; replay/conflict semantics as above);
**past-due (read-only) shops reject public order placement**
server-side; unpaid reservation expiry **48 hours for transfer**
(kbzpay/wavepay) and **7 days for COD**, releasing stock
transactionally and idempotently; payment state separated from
fulfilment state (COD is never "slip verification"); slip moves to
private R2 object storage with signature/size validation once R2 is
configured, base64-in-Postgres remaining only as the interim.

## Planned members contract

No member endpoints exist at baseline (`shop_members` table + role
checks only). Planned, OWNER-managed unless stated:

| Method | Path | Auth | Contract |
|---|---|---|---|
| GET | `/shops/:shopId/members` | member | List members with role/status; managers see roster, only OWNER mutates |
| POST | `/shops/:shopId/members/invite` | OWNER, mutation gate, manager limit | Invite by email → `invited` membership + token/email flow (delivery blocked until email provider exists); plan manager limit enforced server-side |
| POST | `/shops/:shopId/members/accept` | user (invitee) + CSRF + Origin | Accept invite token → `active` membership; email must match invite |
| PATCH | `/shops/:shopId/members/:userId` | OWNER, mutation gate | Change role/status within rules: exactly one active OWNER (OD-07); ownership transfer only if separately approved — otherwise explicitly unavailable |
| DELETE | `/shops/:shopId/members/:userId` | OWNER, mutation gate | Deactivate/remove member (`removed`); cannot remove the sole active OWNER; audited |

All membership changes are audited; removed/invited members get no
shop access (`404` as non-members).

## Planned platform-admin contract

Existing at baseline: only the three `POST /platform/categories|brands|products`
creates above. The parallel platform workstream landed
`src/api/platform-routes.js` + `src/api/shop-extras-routes.js`
(pending merged verification) with this shape — active
`platform_admins` row required, role-scoped, privileged actions
audited, MFA enrol/verify/challenge endpoints included, no hidden
impersonation:

| Area | Endpoints (landed in parallel work, verify after merge) |
|---|---|
| MFA | `GET /platform/mfa`, `POST /platform/mfa/enroll`, `POST /platform/mfa/verify`, `POST /platform/mfa/challenge` |
| Overview/shops | `GET /platform/overview`, `GET /platform/shops`, `PATCH /platform/shops/:id/status` |
| Central catalog | `GET/PATCH/DELETE /platform/{categories,brands,ingredients}/:id` (DELETE = archive), `POST /platform/ingredients`, `GET /platform/products/:id`, `POST /platform/products/:id/variants`, `PATCH/DELETE /platform/products/:id/variants/:variantId`, `POST /platform/products/:id/ingredients`, `DELETE /platform/products/:id/ingredients/:ingredientId` (plus baseline creates) |
| Plans/subscriptions/invoices | `GET /platform/plans`, `PATCH /platform/plans/:id`, `GET /platform/subscriptions`, `POST /platform/shops/:id/subscription`, `GET/POST /platform/invoices`, `POST /platform/invoices/:id/payments` |
| Admins/audit/ops | `GET/POST /platform/admins`, `DELETE /platform/admins/:userId`, `GET /platform/audit-logs`, `GET /platform/system-events` |
| Shop extras | `GET/POST /shops/:shopId/customers/:id/addresses`, `PATCH/DELETE …/addresses/:addressId`, `GET /shops/:shopId/finance/report`, `GET /shops/:shopId/subscription/invoices`, `GET/PATCH /shops/:shopId/ai-settings` |

Plan prices/limits remain OD-06 data — never invent values.
Exact request/response shapes must be reconciled with the merged
implementation and this catalogue updated in the same change.

## Planned AI contract

Owner decision: **runtime AI provider disabled**; the deterministic,
DB-grounded assistant above is the fallback and current behaviour.
DeepSeek is development-time help only and must never be a runtime
dependency. When/if the owner approves a provider: server-side
provider-neutral `AiProvider` adapter (timeout/retry/structured
errors, token/cost accounting), tenant-scoped grounded retrieval
(price/stock always from live authorized data), plan usage quotas +
rate limits server-side, prompt-injection/output validation, no
consequential actions (orders/prices/stock/refunds) without explicit
user-confirmed authorized workflow, no unrelated tenant data or
unnecessary PII sent to the provider, provider secrets server-side
only, usage metrics without sensitive prompt logging. Until then the
API/UI must clearly present the deterministic assistant, not pretend
an LLM is answering.

## Catalog images + visibility (migration 0017)

- Discovery: `GET /products?search=&brandId=&categoryId=&shopId=&limit=&offset=`
  (active central only; `shopId` requires membership, adds
  `alreadyAdded`/`shopProductId`; each row has `brand`, `category`,
  `primaryImage`, `imageUrl`, `variants`; response adds `total`).
  `GET /products/:id?shopId=` detail (variants, published images,
  brand, category, ingredients; 404 draft/archived).
- Duplicate select: `POST /shops/:shopId/products` with an
  already-added `centralProductId` -> `409 {error:{code:"ALREADY_ADDED"}}`.
  Create accepts optional `isPublished`.
- Listing edit: `PATCH /shops/:shopId/products/:id`
  `{isPublished,status,displayNameOverride,descriptionOverride,customName,customDescription,category,imageUrl,skinTypes,targetConcerns,keyIngredients,howToUse,avoidWarnings}`
  -> `{product}` (camelCase, incl. `source:"platform"|"custom"`).
  `DELETE` same path archives (`status:"archived"`, `isPublished:false`).
  `GET /shops/:shopId/products?status=active|inactive|archived|all`
  (default active; rows add `is_published`/`isPublished`, `source`,
  `brandName`, `categoryName`, `images`).
- Images (max 8/product, one primary, first auto-primary, delete
  primary promotes next; cross-tenant 404):
  shop `GET|POST /shops/:shopId/products/:id/images`,
  `POST .../images/upload`, `POST .../images/reorder {order:[ids]}`,
  `PATCH|DELETE .../images/:imageId`;
  platform equivalents under `/platform/products/:id/images`
  (platform-admin only). URL add body `{url,altText?,isPrimary?,displayOrder?,status?}`.
  Upload body `{contentType:"image/jpeg|png|webp",dataBase64,altText?,...}`
  (<=5MB, magic-byte + dimension validated; invalid -> 400; R2
  unconfigured -> `503 STORAGE_NOT_CONFIGURED`). Image object:
  `{id,url,altText,displayOrder,isPrimary,width,height,contentType,byteSize,status,objectKey}`.
  9th image -> `409 IMAGE_LIMIT_EXCEEDED`.
- Storefront: `GET /public/shops/:slug` now requires
  `is_published`, includes sold-out priced variants
  (`availability:"in_stock"|"sold_out"`, `stock`), and adds
  `images[]`, `brand`/`brandName`, `categoryName` per row.
  `GET /public/shops/:slug/products/:id` detail (gallery, variants
  with price/stock/availability, brand/category, description,
  howToUse; 404 unpublished/other-shop/unpriced; no private fields).
  Image resolution: shop published gallery -> central published
  gallery -> legacy `image_url`.
