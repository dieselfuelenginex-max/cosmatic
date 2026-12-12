# COSMATIC — Database Architecture v1.0

> **Document status:** PROPOSED — OWNER REVIEW PENDING  
> **Date:** 2026-12-12  
> **Source of requirements:** `COSMATIC Phase 1 Product Requirements Document (PRD)`, DRAFT v1.0  
> **Implementation status:** NOT AUTHORIZED  
> **Purpose:** Define a secure, maintainable PostgreSQL database design for COSMATIC Phase 1. This document is a design proposal, not approval to create or migrate a database.

---

## 1. Document purpose and governing rules

This document translates the Phase 1 PRD into a proposed relational database architecture. It is intentionally limited to the PRD's Phase 1 scope.

The following rules govern this design:

1. The PRD remains the source of truth for product scope.
2. An unresolved PRD Open Decision is not silently treated as an approved requirement.
3. Where a concrete schema shape is needed to explain the design, it is labelled **proposed** and linked to the relevant Open Decision.
4. No SQL migration, production database change, application implementation, or deployment is authorized by this document.
5. The PRD's technology decisions are retained: Neon PostgreSQL, Drizzle ORM + Drizzle Kit, Node.js + Express, JavaScript ESM, Zod, Firebase Auth, Cloudflare R2, and Vitest.
6. PostgreSQL uses one `public` schema for Phase 1; code is organized by domain. Separate PostgreSQL schemas can be considered later if justified.

## 2. Architecture decisions inherited from the PRD

| Area | PRD requirement / decision | Database implication |
|---|---|---|
| Product model | Central Product Catalog shared by shops | Platform-owned catalog tables are separate from shop-owned records |
| Shop operations | Each shop owns its prices, stock, customers and orders | Shop-owned tables carry `shop_id` |
| Tenant security | A shop must not see or modify another shop's data | Application authorization + PostgreSQL RLS + constraints |
| Currency | One currency per shop, ISO-4217 | Currency code is stored on the shop; money is stored as integer minor units |
| Authentication | Firebase Auth | Internal user records map to Firebase UIDs; passwords are not stored in PostgreSQL |
| Catalog | Central products plus shop custom products | Central catalog and shop catalog are separate domains |
| Inventory | Ledger-based movements and balances | Immutable movement history plus transactionally maintained balance |
| Orders | Product/variant/price snapshot | Historical order lines do not depend on current catalog or price |
| Payments | Recorded-only in Phase 1 | Record payment evidence; no gateway integration or automatic verification |
| Billing | Manual SaaS subscription billing | Subscription, invoice and recorded payment tables; no automated billing |
| Audit | Append-only | Dedicated audit writer/permissions and immutable event records |
| Marketplace | Future-ready foundation, not Phase 1 storefront | Avoid implementing marketplace checkout, buyer accounts or cross-shop cart now |

## 3. Recommended technology layout

| Layer | Technology | Responsibility |
|---|---|---|
| Cloud database | Neon PostgreSQL | Durable relational business data |
| ORM | Drizzle ORM | Typed schema definitions and queries |
| Migration | Drizzle Kit | Versioned schema changes |
| API | Node.js + Express (JavaScript ESM) | Business rules and authorization |
| Validation | Zod | Validate API input before database operations |
| Authentication | Firebase Auth | Authenticate human users |
| File storage | Cloudflare R2 | Product images and uploaded files; store object keys in PostgreSQL |
| Tests | Vitest | Unit, integration, migration and tenant-isolation tests |
| AI | DeepSeek | Development assistance only; not a Phase 1 runtime dependency |

### 3.1 Important database connection rule

The application must use a database connection strategy compatible with Neon and transaction-scoped tenant context. Tenant context must be set inside the same database transaction that performs the protected query. Do not set a tenant variable on an arbitrary pooled connection and assume the next query uses that same connection.

## 4. Logical architecture

Phase 1 has 13 logical domains. These are code/domain boundaries, not 13 PostgreSQL schemas.

```text
COSMATIC
│
├── AUTH       users, user_identities
├── ISO        currencies (and currency metadata)
├── TEN        shops, shop_members, shop_settings
├── CAT        categories, brands, products, variants, ingredients
├── SCAT       shop_products, shop_product_variants
├── PRICE      product_prices, price_history
├── INV        inventory_balances, inventory_movements
├── ORD        customers, customer_addresses, orders,
│              order_items, order_status_history
├── PAY        payments, payment_allocations
├── MONEY      financial_categories, financial_transactions
├── SUB        subscription_plans, subscriptions,
│              subscription_invoices, subscription_payments
├── AUD        audit_logs
└── PADM-OPS   platform_admins, system_events, idempotency_keys
```

Recommended source organization:

```text
database/
├── schema/
│   ├── auth/
│   ├── iso/
│   ├── tenancy/
│   ├── catalog/
│   ├── shop-catalog/
│   ├── pricing/
│   ├── inventory/
│   ├── orders/
│   ├── payments/
│   ├── money/
│   ├── subscriptions/
│   ├── audit/
│   └── operations/
├── relations/
├── policies/
├── seeds/
├── tests/
├── drizzle/
│   └── migrations/
├── drizzle.config.js
└── index.js
```

## 5. Core entity relationship model

The diagram below is conceptual. Exact column types, nullability, indexes and constraints are specified in later sections and must be confirmed during detailed review.

```mermaid
erDiagram
    USERS ||--o{ USER_IDENTITIES : has
    USERS ||--o{ SHOP_MEMBERS : joins
    SHOPS ||--o{ SHOP_MEMBERS : contains
    SHOPS ||--o{ SHOP_SETTINGS : configures

    CATEGORIES ||--o{ PRODUCTS : classifies
    BRANDS ||--o{ PRODUCTS : brands
    PRODUCTS ||--o{ PRODUCT_VARIANTS : has
    PRODUCTS ||--o{ PRODUCT_INGREDIENTS : contains
    INGREDIENTS ||--o{ PRODUCT_INGREDIENTS : referenced_by

    SHOPS ||--o{ SHOP_PRODUCTS : lists
    PRODUCTS o|--o{ SHOP_PRODUCTS : central_source
    SHOP_PRODUCTS ||--o{ SHOP_PRODUCT_VARIANTS : offers
    PRODUCT_VARIANTS o|--o{ SHOP_PRODUCT_VARIANTS : central_variant

    SHOP_PRODUCT_VARIANTS ||--o{ PRODUCT_PRICES : priced_by
    PRODUCT_PRICES ||--o{ PRICE_HISTORY : history

    SHOPS ||--o{ INVENTORY_BALANCES : owns
    SHOP_PRODUCT_VARIANTS ||--o{ INVENTORY_BALANCES : balance_for
    SHOP_PRODUCT_VARIANTS ||--o{ INVENTORY_MOVEMENTS : movement_for

    SHOPS ||--o{ CUSTOMERS : records
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : has
    SHOPS ||--o{ ORDERS : receives
    ORDERS ||--|{ ORDER_ITEMS : contains
    SHOP_PRODUCT_VARIANTS o|--o{ ORDER_ITEMS : current_reference
    ORDERS ||--o{ ORDER_STATUS_HISTORY : status_changes

    ORDERS ||--o{ PAYMENT_ALLOCATIONS : allocated
    PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : applied

    SHOPS ||--o{ FINANCIAL_TRANSACTIONS : records
    SHOPS ||--o{ SUBSCRIPTIONS : subscribes
    SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : selected
    SUBSCRIPTIONS ||--o{ SUBSCRIPTION_INVOICES : billed
    SUBSCRIPTION_INVOICES ||--o{ SUBSCRIPTION_PAYMENTS : paid_by

    SHOPS o|--o{ AUDIT_LOGS : scope
    USERS o|--o{ AUDIT_LOGS : actor
```

**Relationship note:** Optional relationships in this conceptual diagram represent proposed nullable references, not permission to create cross-tenant links. Composite tenant-aware foreign keys are required where shop-owned records reference other shop-owned records.

## 6. Data conventions

### 6.1 Primary keys

- Use UUID primary keys for application entities.
- Generate UUIDs in the application or with PostgreSQL defaults consistently.
- Do not expose sequential internal IDs as public identifiers.
- Use a separate human-readable order/invoice number if the UI needs one; do not use it as the primary key.

### 6.2 Timestamps

- Store instants as `timestamptz` in UTC.
- Use `created_at` and `updated_at` where applicable.
- Immutable ledger/event tables generally need `created_at` but should not have an ordinary mutable `updated_at`.
- Keep shop timezone as an IANA timezone identifier in shop settings if local-time display is required.

### 6.3 Money and currency

- Store monetary amounts as `bigint` integer minor units, never floating-point.
- Store an ISO-4217 currency code with each financial document or record where needed for historical interpretation.
- Maintain currency exponent metadata, because not all currencies use two decimal places.
- A shop's currency is selected at creation and is proposed to be immutable after it has financial activity. This is PRD OD-04 and requires Owner confirmation.
- Never add amounts in different currencies without an explicit conversion record and exchange-rate policy. Currency conversion is not included in Phase 1.

### 6.4 Status values

- Use controlled values (PostgreSQL enum or validated text with check constraints).
- Prefer explicit status history tables for important state transitions.
- Do not allow arbitrary client-provided status transitions; validate transitions in the service layer and, where practical, enforce invariants in the database.

### 6.5 Soft deletion

- Do not use soft deletion as a substitute for lifecycle design.
- Use `status` / `archived_at` for catalog or shop records that must be deactivated while retaining references.
- Do not physically delete financial, order, inventory movement or audit history records through ordinary application operations.
- Retention and erasure requirements need a separate policy before production.

## 7. Proposed table dictionary

The following is the proposed Phase 1 table set. Names are illustrative implementation names and should be normalized during the final Drizzle schema review.

### 7.1 AUTH — identity

#### `users`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `display_name` | text | User display name |
| `status` | text/enum | active, disabled, pending |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Do not assume that email is the user's unique identity unless the authentication/product requirements explicitly say so. Firebase identity is mapped through `user_identities`.

#### `user_identities`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `user_id` | uuid | FK → users |
| `provider` | text | e.g. `firebase` |
| `provider_uid` | text | Firebase UID |
| `created_at` | timestamptz | Required |

Constraints: unique (`provider`, `provider_uid`). Do not store passwords, Firebase private keys or tokens in this table.

### 7.2 ISO — reference data

#### `currencies`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `code` | char(3) | PK; ISO-4217 code |
| `name` | text | Currency name |
| `minor_unit_exponent` | smallint | Currency decimal exponent |
| `is_active` | boolean | Whether selectable |

Seed and maintain this reference data from a verified ISO-4217 source. Do not assume every currency has exponent 2.

### 7.3 TEN — tenant / shop

#### `shops`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `name` | text | Required |
| `slug` | text | Unique, normalized |
| `currency_code` | char(3) | FK → currencies |
| `status` | text/enum | lifecycle status |
| `created_by_user_id` | uuid | FK → users |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

`currency_code` is the shop's operating currency. Whether it can ever be changed is OD-04.

#### `shop_members`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `shop_id` | uuid | FK → shops |
| `user_id` | uuid | FK → users |
| `role` | text/enum | OWNER or MANAGER |
| `status` | text/enum | invited, active, disabled |
| `joined_at` | timestamptz | Nullable until accepted |
| `created_at` | timestamptz | Required |

Constraints: unique (`shop_id`, `user_id`). The PRD names OWNER and MANAGER only. Do not add STAFF/VIEWER roles without a scope change. Enforce the Owner/Manager count and transfer rules after OD-07 is decided.

#### `shop_settings`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `shop_id` | uuid | FK → shops; unique |
| `settings` | jsonb | Validated settings only |
| `updated_by_user_id` | uuid | FK → users |
| `updated_at` | timestamptz | Required |

Keep security-critical permissions and financial rules in typed columns/policies, not arbitrary JSON settings. Who may edit each setting is OD-related and must be decided.

### 7.4 CAT — central catalog

#### `categories`

`id`, `parent_id` (nullable self-FK), `name`, `slug`, `description`, `status`, timestamps.

Constraints: unique slug within the chosen category scope. The catalog's category localization and hierarchy policy need a later dictionary decision.

#### `brands`

`id`, `name`, `slug`, `description`, `status`, timestamps.

Constraints: unique normalized slug.

#### `products`

`id`, `category_id`, `brand_id` (nullable if unbranded), `name`, `description`, `status`, `created_at`, `updated_at`.

Central catalog records are platform-managed. Shop users have read-only access through application policy. A shop must not update central product fields directly.

#### `product_variants`

`id`, `product_id`, `sku` (optional platform SKU), `name`, `attributes` (validated jsonb for shade/size/volume), `barcode` (optional), `status`, timestamps.

A variant represents a sellable central catalog option. Attribute structure must be validated and standardized; do not let arbitrary JSON become an unsearchable replacement for core fields.

#### `ingredients`

`id`, `name`, `description`, `status`, timestamps.

#### `product_ingredients`

`product_id`, `ingredient_id`, optional `display_order` / `notes`.

Composite PK or unique (`product_id`, `ingredient_id`). Ingredient data is informational in Phase 1; do not imply regulatory or medical verification.

### 7.5 SCAT — shop catalog

#### Recommended logical model

Use one shop-owned `shop_products` record for each listing, and one or more `shop_product_variants` for the shop's sellable variants.

A shop product must be exactly one of:
- linked to a central product (`central_product_id` set, custom fields absent/limited), or
- a shop-owned custom product (`central_product_id` null, custom name/details supplied).

This is the proposed implementation of OD-01. Enforce the either/or rule with a database `CHECK` constraint. The exact custom-field override model remains subject to Owner decision.

#### `shop_products`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `shop_id` | uuid | Tenant owner |
| `central_product_id` | uuid nullable | FK → products |
| `product_type` | text/enum | central or custom; may be derivable |
| `custom_name` | text nullable | Required for custom product |
| `custom_description` | text nullable | Shop-specific description |
| `status` | text/enum | active/inactive |
| `created_by_user_id` | uuid | FK → users |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Constraints:
- Unique (`shop_id`, `id`) to support composite tenant FKs.
- Central/custom XOR check.
- A shop cannot create duplicate listings of the same central product unless the product requirements explicitly allow it; proposed unique (`shop_id`, `central_product_id`) with PostgreSQL's nullable uniqueness behavior considered.
- Central catalog update propagation is OD-02; this table must not silently copy every central field without a defined policy.

#### `shop_product_variants`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `shop_id` | uuid | Tenant owner, duplicated for composite integrity |
| `shop_product_id` | uuid | FK scoped to same shop |
| `central_variant_id` | uuid nullable | FK → product_variants for central listing |
| `custom_variant_name` | text nullable | For custom variant |
| `attributes_override` | jsonb nullable | Validated shop override if approved |
| `status` | text/enum | active/inactive |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

Constraints:
- Composite FK (`shop_id`, `shop_product_id`) → `shop_products` (`shop_id`, `id`).
- Central/custom variant rules must be consistent with the parent `shop_products` type.
- Unique shop listing / central variant combination where appropriate.
- Do not rely on an application-only check for parent/child tenant consistency.

### 7.6 PRICE — pricing

#### `product_prices`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `shop_id` | uuid | Tenant scope |
| `shop_product_variant_id` | uuid | Shop variant being priced |
| `amount_minor` | bigint | Non-negative integer |
| `currency_code` | char(3) | Must equal shop currency |
| `effective_from` | timestamptz | Required |
| `effective_to` | timestamptz nullable | End of validity |
| `created_by_user_id` | uuid | FK → users |
| `created_at` | timestamptz | Required |

Proposed rule: one current price per shop variant. Enforce non-overlapping effective periods if scheduled pricing is supported; otherwise simplify to current price plus append-only history. The PRD requires price history but does not specify future-dated prices.

#### `price_history`

Store each price change as an immutable record: `id`, `shop_id`, `shop_product_variant_id`, `old_amount_minor`, `new_amount_minor`, `currency_code`, `changed_by_user_id`, `changed_at`, `reason` (optional).

The price update and history insert must occur in one transaction. Do not permit a price update without its history record.

### 7.7 INV — inventory

#### `inventory_balances`

`id`, `shop_id`, `shop_product_variant_id`, `quantity_on_hand`, `updated_at`.

Constraints: unique (`shop_id`, `shop_product_variant_id`); quantity uses a precisely selected integer/decimal unit model. For ordinary packaged cosmetics, integer quantity may be sufficient, but fractional/unit-of-measure needs confirmation before implementation.

#### `inventory_movements`

`id`, `shop_id`, `shop_product_variant_id`, `movement_type`, `quantity_delta`, `reason`, `reference_type`, `reference_id`, `reversal_of_movement_id` (nullable), `created_by_user_id`, `created_at`.

Rules:
- Movement rows are immutable to ordinary application roles.
- Corrections are new reversal/adjustment movements, not edits/deletes.
- Insert movement and update balance in the same transaction with row locking or an equivalent concurrency-safe strategy.
- Reconciliation must compare balance with the sum of movements.
- Negative stock is not allowed in the recommended OD-05 option, but remains an Owner decision until approved.
- Reservation is out of Phase 1 under the recommended OD-05 option.

Movement types must cover the PRD list: opening, purchase, sale, return, damaged and adjustment. Reversal should be represented explicitly and retain a link to the original movement.

### 7.8 ORD — customers and orders

#### `customers`

`id`, `shop_id`, `name`, `phone` (nullable), `email` (nullable), `notes` (nullable), `created_at`, `updated_at`.

Customer identity is shop-scoped in Phase 1 (OD-03 recommendation). Do not create a global customer identity or cross-shop customer matching now.

#### `customer_addresses`

`id`, `shop_id`, `customer_id`, `label` (nullable), `recipient_name`, `phone`, address fields, `is_default`, timestamps.

Composite FK must ensure the customer belongs to the same shop.

#### `orders`

| Column | Proposed type | Rules / purpose |
|---|---|---|
| `id` | uuid | PK |
| `shop_id` | uuid | Tenant scope |
| `order_number` | text | Unique within shop |
| `customer_id` | uuid nullable | Same-shop customer |
| `status` | text/enum | Approved state machine required |
| `currency_code` | char(3) | Snapshot of shop currency at order creation |
| `subtotal_minor` | bigint | Snapshot total |
| `discount_minor` | bigint | Default 0 |
| `total_minor` | bigint | Snapshot total |
| `notes` | text nullable | Optional |
| `created_by_user_id` | uuid | FK → users |
| `created_at` | timestamptz | Required |
| `updated_at` | timestamptz | Required |

The currency and totals are snapshots. They must not change if the shop's current settings or catalog data change. Shop currency change policy is OD-04.

#### `order_items`

`id`, `shop_id`, `order_id`, `shop_product_variant_id` (nullable only if policy permits), `product_name_snapshot`, `variant_name_snapshot`, `sku_snapshot` (nullable), `quantity`, `unit_price_minor`, `discount_minor`, `line_total_minor`, `created_at`.

Rules:
- Store enough snapshot fields to reproduce the historical order without joining the live catalog.
- Use a composite FK to ensure order belongs to `shop_id`.
- If the live shop variant is retained as a reference, enforce same-shop ownership. Historical snapshots remain authoritative.
- Define quantity precision and rounding rules before implementation.
- Do not allow order totals to be trusted from client input; calculate and validate server-side.

#### `order_status_history`

`id`, `shop_id`, `order_id`, `from_status`, `to_status`, `changed_by_user_id`, `reason`, `created_at`.

Every valid transition is recorded in the same transaction as the order status update. Exact statuses and allowed transitions are OD-08.

### 7.9 PAY — recorded payments

#### `payments`

`id`, `shop_id`, `payment_method`, `amount_minor`, `currency_code`, `external_reference` (nullable), `recorded_at`, `recorded_by_user_id`, `status` (if required), `notes` (nullable), `created_at`.

Payment methods include the PRD examples: KBZPay, WavePay, CB Pay, cash and bank transfer. Use a controlled method registry or enum that can be extended without schema churn.

#### `payment_allocations`

`id`, `shop_id`, `payment_id`, `order_id`, `amount_minor`, `created_at`.

Constraints and rules:
- Composite tenant FKs ensure payment and order belong to the same shop.
- Allocation amount must be positive.
- Allocation sum must not exceed the relevant order's payable total, accounting for prior allocations and any approved refund policy.
- Enforce allocation limits transactionally; a simple row-level `CHECK` cannot enforce a sum across rows.
- Payment and allocation creation must be concurrency-safe.
- Refund representation is OD-09 and must be decided before payment schema is finalized. Do not implement negative allocations until approved.

### 7.10 MONEY — basic financial records

#### `financial_categories`

`id`, `shop_id` (nullable only if platform-wide defaults are approved), `name`, `direction` (income/expense), `status`, timestamps.

#### `financial_transactions`

`id`, `shop_id`, `category_id`, `direction`, `amount_minor`, `currency_code`, `description`, `occurred_at`, `created_by_user_id`, `created_at`.

Rules:
- This is a basic income/expense register, not double-entry accounting.
- Keep order payment records separate as required by FR-MONEY-02.
- If an order payment is also reflected in the financial register, define an explicit source/reference and reconciliation rule; do not duplicate it silently.
- Amounts use the shop currency in Phase 1.

### 7.11 SUB — SaaS subscription

#### `subscription_plans`

`id`, `code`, `name`, `description`, `price_minor`, `currency_code`, `billing_period`, `limits` (validated jsonb or normalized plan-limit table), `status`, timestamps.

Plan prices and limits are Owner decisions (OD-06). Do not seed invented commercial values.

#### `subscriptions`

`id`, `shop_id`, `plan_id`, `status`, `started_at`, `current_period_start`, `current_period_end`, `cancelled_at` (nullable), timestamps.

The PRD says each shop has a subscription. Define trial, grace period, expiry and suspension behavior before enforcement.

#### `subscription_invoices`

`id`, `shop_id`, `subscription_id`, `invoice_number`, `amount_minor`, `currency_code`, `status`, `issued_at`, `due_at`, `paid_at` (nullable), timestamps.

#### `subscription_payments`

`id`, `shop_id`, `subscription_invoice_id`, `amount_minor`, `currency_code`, `payment_method`, `external_reference` (nullable), `recorded_by_user_id`, `recorded_at`, `created_at`.

Manual billing only. No gateway integration or automated recurring charge in Phase 1.

### 7.12 AUD — audit logs

#### `audit_logs`

`id`, `shop_id` (nullable for platform-wide events), `actor_user_id` (nullable for system actor), `action`, `entity_type`, `entity_id`, `before_data` (jsonb nullable), `after_data` (jsonb nullable), `request_id` (nullable), `created_at`.

Rules:
- Application DB role must not have UPDATE or DELETE permission on audit rows.
- Use a narrowly scoped writer function/role or trusted service path for inserts.
- Do not store passwords, access tokens, payment secrets or unnecessary sensitive personal data in audit payloads.
- Audit records should be written in the same transaction as the business action where atomicity is required.
- Audit logs are not a replacement for inventory, price or order history tables.

### 7.13 PADM-OPS — platform administration and operations

#### `platform_admins`

`id`, `user_id`, `role`, `status`, `created_at`, `created_by_user_id`.

Platform-admin authorization must be separate from shop membership. A shop OWNER must not become a platform admin implicitly.

#### `system_events`

`id`, `event_type`, `severity`, `source`, `payload` (validated jsonb), `correlation_id`, `created_at`.

Avoid secrets and personal data in event payloads.

#### `idempotency_keys`

`id`, `scope`, `idempotency_key`, `request_hash`, `response_status`, `response_body` (only if safe and necessary), `created_at`, `expires_at`.

Constraints: unique (`scope`, `idempotency_key`). Scope must include the authenticated actor and/or tenant and operation so keys cannot collide across unrelated users or shops. Define retention and replay behavior. Do not store sensitive response data unnecessarily.

## 8. Multi-tenant security architecture

### 8.1 Three complementary controls

1. **Application authorization:** verify Firebase token, map Firebase UID to internal user, verify active shop membership and role for every shop-scoped operation.
2. **PostgreSQL Row-Level Security:** apply RLS to every tenant-owned table.
3. **Relational integrity:** use composite unique keys and composite foreign keys so a row in Shop A cannot reference a Shop B record.

RLS does not replace application authorization, and application filters do not replace RLS.

### 8.2 Tenant-owned tables

At minimum, the following tables are tenant-owned and require `shop_id` plus RLS:
- shop_members (membership policy requires special care)
- shop_settings
- shop_products
- shop_product_variants
- product_prices
- price_history
- inventory_balances
- inventory_movements
- customers
- customer_addresses
- orders
- order_items
- order_status_history
- payments
- payment_allocations
- financial_categories (if shop-specific)
- financial_transactions
- subscriptions
- subscription_invoices
- subscription_payments
- shop-scoped audit records

Global catalog tables are platform-owned and read-only to ordinary shop users. Platform administration uses a separate privileged access path.

### 8.3 RLS session context

Proposed pattern:

- Start a database transaction.
- Set a transaction-local tenant context using `SET LOCAL` or `set_config(..., true)`.
- Perform protected queries in that same transaction.
- Commit/rollback; transaction-local context then ends.

The tenant ID must come from a server-verified membership check, never directly from an untrusted request body. Test behavior under the actual Neon pooling/connection mode.

### 8.4 Database roles

Proposed minimum roles:
- `cosmatic_migrator`: migration-only role; not used by the running API.
- `cosmatic_app`: normal application role; no RLS bypass, no superuser, no table ownership.
- `cosmatic_audit_writer` or narrowly scoped audit insert mechanism: insert-only access where practical.
- A tightly controlled platform-admin service path for platform-owned catalog and admin actions.

Do not use the Neon owner role or migration credentials in the public application runtime.

### 8.5 RLS policy review requirements

Before implementation, prove with integration tests that:
- No tenant context returns no tenant rows.
- Shop A cannot SELECT, INSERT, UPDATE or DELETE Shop B records.
- A Shop A order cannot reference a Shop B customer, payment or variant.
- Membership removal takes effect on the next authorized transaction.
- A pooled connection cannot leak a previous request's tenant context.
- Platform-admin access is explicit and audited.
- Ordinary app role cannot bypass RLS or mutate append-only tables.

## 9. Transaction and consistency boundaries

The following operations must be atomic:

| Operation | Same transaction must include |
|---|---|
| Create shop | Shop + creator OWNER membership + initial settings |
| Add central product to shop | Shop product + shop variants |
| Change price | Current price update + price history + audit event |
| Stock receipt/adjustment | Inventory movement + balance update + audit event |
| Create order | Order + order items + order status history + required stock movement, according to approved order flow |
| Record payment | Payment + allocations + audit event |
| Change order status | Order update + status history + audit event |
| Subscription payment | Payment record + invoice status update + audit event |

Use row locks or another concurrency-safe method for inventory balance and payment allocation checks. A read-check-write sequence without locking is not sufficient when two requests may run concurrently.

### 9.1 Order and stock workflow clarification

The PRD's sample flow says order creation, sale movement and payment recording occur in sequence. It does not fully define whether stock is deducted at draft, confirmation, or another status. This must be resolved with OD-08 and the order workflow before implementing inventory integration.

## 10. Indexing strategy

Indexes must be based on actual query patterns and verified with `EXPLAIN (ANALYZE, BUFFERS)` in a representative environment. Initial candidates:

| Table | Candidate index / constraint |
|---|---|
| `user_identities` | unique (`provider`, `provider_uid`) |
| `shops` | unique (`slug`) |
| `shop_members` | unique (`shop_id`, `user_id`); index (`user_id`, `status`) |
| `products` | index (`category_id`, `status`); index (`brand_id`, `status`) |
| `product_variants` | index (`product_id`, `status`) |
| `shop_products` | index (`shop_id`, `status`); unique central-product listing per shop if approved |
| `shop_product_variants` | index (`shop_id`, `shop_product_id`, `status`) |
| `product_prices` | index (`shop_id`, `shop_product_variant_id`, `effective_from`) |
| `inventory_balances` | unique (`shop_id`, `shop_product_variant_id`) |
| `inventory_movements` | index (`shop_id`, `shop_product_variant_id`, `created_at`) |
| `customers` | index (`shop_id`, normalized phone) if phone search is required |
| `orders` | unique (`shop_id`, `order_number`); index (`shop_id`, `created_at`); index (`shop_id`, `status`, `created_at`) |
| `order_items` | index (`shop_id`, `order_id`) |
| `payments` | index (`shop_id`, `recorded_at`) |
| `payment_allocations` | index (`shop_id`, `order_id`); index (`payment_id`) |
| `financial_transactions` | index (`shop_id`, `occurred_at`) |
| `subscriptions` | index (`shop_id`, `status`) |
| `audit_logs` | index (`shop_id`, `created_at`); index (`entity_type`, `entity_id`) |
| `idempotency_keys` | unique (`scope`, `idempotency_key`); index (`expires_at`) |

Do not add every possible index pre-emptively. Indexes increase write cost and storage; confirm with workload tests.

## 11. Data integrity requirements

The detailed schema review must include:

- Foreign keys for all relational references.
- Composite tenant-aware foreign keys for shop-owned relationships.
- `NOT NULL` for required values.
- `CHECK` constraints for non-negative amounts, valid quantity rules and allowed states where appropriate.
- Unique constraints for shop slug, membership, order number and idempotency scope.
- Explicit `ON DELETE` behavior. Financial and history records should generally restrict deletion; catalog references may use deactivation rather than cascade deletion.
- Transactional consistency for denormalized balances and totals.
- No floating-point types for money.
- No arbitrary client-supplied tenant ID as an authorization source.

## 12. Backup, recovery and operations

The PRD requires Neon backup / point-in-time restore planning but leaves retention open.

Before production:
- Confirm the Neon plan's actual backup and point-in-time recovery capabilities and retention.
- Set a recovery point objective (RPO) and recovery time objective (RTO).
- Document restore steps and test a restore into a separate environment.
- Keep migrations in Git and test both clean database creation and upgrade from the previous migration.
- Monitor connection count, slow queries, failed migrations, storage and database errors.
- Keep credentials in deployment secrets, never in Git or client code.

Do not claim a backup or restore guarantee until the selected Neon plan and configuration have been verified.

## 13. Testing and acceptance criteria

Database work is not accepted merely because migrations run successfully.

### 13.1 Required test groups

1. **Migration tests:** clean install, upgrade path, rollback/recovery procedure where supported.
2. **Constraint tests:** foreign keys, unique constraints, check constraints and deletion rules.
3. **Tenant isolation tests:** cross-shop read/write attempts for every tenant-owned table.
4. **RLS pooling tests:** transaction-local tenant context cannot leak across pooled requests.
5. **Inventory tests:** concurrent movements, reversals, no unauthorized negative stock, reconciliation.
6. **Pricing tests:** price history always written with price changes.
7. **Order tests:** snapshots remain unchanged after catalog/price changes; totals are server-calculated.
8. **Payment tests:** allocation cannot exceed payable amount under concurrent requests.
9. **Audit tests:** ordinary application role cannot update/delete audit history.
10. **Idempotency tests:** repeated request with same key does not duplicate the business operation.
11. **Backup/restore test:** restore a known backup into a non-production environment.

### 13.2 Proposed acceptance gates

| Gate | Acceptance condition |
|---|---|
| Schema integrity | All FK, unique and check constraints pass |
| Tenant isolation | 100% of defined cross-tenant tests pass |
| RLS | Every tenant-owned table has tested policies |
| Inventory | Balance reconciles to movement ledger |
| Pricing | Every price change has corresponding history |
| Orders | Historical snapshots are stable |
| Payments | Allocation limits hold under concurrency |
| Audit | App runtime role cannot update/delete audit rows |
| Migration | Fresh install and upgrade tests pass |
| Recovery | Restore procedure demonstrated |

## 14. Database delivery plan

No phase starts until its gate is approved.

| Phase | Scope | Exit gate |
|---|---|---|
| DB-01 | Foundation: extensions, UUID conventions, currency reference data, common constraints | Schema conventions reviewed |
| DB-02 | Auth, tenancy, membership and RLS | Tenant isolation tests pass |
| DB-03 | Central catalog | Catalog constraints and access policy pass |
| DB-04 | Shop catalog and pricing | Central/custom model and price history pass |
| DB-05 | Inventory | Ledger, concurrency and reconciliation pass |
| DB-06 | Customers, orders and recorded payments | Snapshot, status and allocation tests pass |
| DB-07 | Basic financial records and manual subscriptions | Scope and billing rules pass |
| DB-08 | Audit and operations | Append-only and idempotency tests pass |
| DB-09 | Full verification, performance and recovery | Owner review and release gate pass |

## 15. PRD Open Decisions that block final schema approval

These decisions remain open in the supplied PRD. The recommendations below are proposals, not approved decisions.

| PRD ID | Decision | Recommended direction | Database impact |
|---|---|---|---|
| OD-01 | Shop custom product model | Central link OR shop-owned custom product; explicit XOR constraint | `shop_products`, `shop_product_variants` |
| OD-02 | Central product update propagation | Live central reference; shop-specific overrides only where explicitly supported; order snapshot remains authoritative | Catalog and shop catalog fields |
| OD-03 | Customer identity scope | Shop-specific customer records in Phase 1 | `customers` unique/search scope |
| OD-04 | Shop currency change | Disallow after financial activity; safest initial rule is immutable after shop creation | `shops.currency_code`, historical money |
| OD-05 | Negative stock / reservation | No negative stock; no reservation in Phase 1 | Inventory transaction rules |
| OD-06 | Subscription plans, limits and price | Owner supplies actual plans and commercial values | `subscription_plans` |
| OD-07 | Owner count / Manager limit | Define one-owner or multi-owner model and manager cap | `shop_members` constraints/service rules |
| OD-08 | Order status list | Define exact statuses and allowed transitions; decide when stock is deducted | `orders`, `order_status_history`, inventory integration |
| OD-09 | Refund recording | Define a refund model before choosing negative allocations | `payments`, `payment_allocations` or separate refunds |
| OD-10 | Frontend framework | Outside database design, but needed for end-to-end implementation | No direct schema impact |
| OD-11 | Hosting | Select deployment target compatible with Neon and secrets | Connection/runtime configuration |
| OD-12 | Backup retention | Set RPO/RTO and verify Neon plan capabilities | Operations |
| OD-13 | Financial record scope | Basic income/expense register only; no double-entry accounting | `financial_transactions` |

### Additional technical decisions needed during detailed schema review

These are not new product features; they are implementation details that the PRD does not fully specify:

- Quantity precision and unit-of-measure support.
- Product and variant SKU/barcode uniqueness scope.
- Central catalog localization and image metadata.
- Shop-specific product override fields.
- Price effective-date behavior.
- Order quantity precision, discounts, tax and rounding rules.
- Whether partial payment, overpayment and payment reversal are supported.
- Financial record relationship to order payments.
- Subscription trial, grace, expiry and suspension lifecycle.
- Customer personal-data retention and deletion policy.
- Audit payload retention and access policy.
- Idempotency key retention and replay semantics.

## 16. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Cross-tenant data exposure | Critical | RLS + app authorization + composite FKs + adversarial tests |
| Central catalog edits unexpectedly alter shop listings | High | Decide OD-02; immutable order snapshots |
| Custom and central products become inconsistent | High | OD-01 XOR model and explicit override rules |
| Inventory balance drifts from ledger | High | Atomic transaction, concurrency control, reconciliation |
| Payment allocation race condition | High | Lock order/payment rows and validate aggregate in transaction |
| Currency exponent or mixed-currency arithmetic error | High | ISO currency metadata, integer minor units, no implicit conversion |
| Scope expands beyond Phase 1 | High | Enforce PRD non-goals and phase gates |
| Database credentials leaked | Critical | Separate roles, secret manager, no secrets in Git/client |
| Restore assumptions are wrong | High | Verify selected Neon plan and conduct restore drills |

## 17. Approval checklist

This document is **not approved** until the Owner has reviewed the architecture and its unresolved decisions.

- [ ] Confirm one PostgreSQL `public` schema with domain-based code organization.
- [ ] Confirm UUID, timestamp and money conventions.
- [ ] Review central catalog / shop catalog relationship.
- [ ] Decide OD-01 through OD-09 where they affect the schema.
- [ ] Review RLS strategy, database roles and transaction-local tenant context.
- [ ] Review inventory ledger and stock deduction timing.
- [ ] Review order snapshots and status transitions.
- [ ] Review payment allocation and refund representation.
- [ ] Review audit append-only enforcement.
- [ ] Review backup, recovery and operational requirements.
- [ ] Approve the detailed ERD and complete database dictionary.
- [ ] Approve the migration plan.
- [ ] Explicitly authorize implementation in a separate decision.

**PRD approval is not database implementation authorization. Database Architecture approval is not implementation authorization unless the Owner explicitly grants it.**

---

## 18. Next required artifacts

After this architecture review, prepare these artifacts in order:

1. `DATABASE-ERD.md` — detailed entities, cardinalities and tenant-aware relationships.
2. `DATABASE-DICTIONARY.md` — every table, column, type, nullability, default, constraint and index.
3. `DATABASE-SECURITY.md` — RLS policies, roles, transaction context and threat-focused tests.
4. `DATABASE-MIGRATION-PLAN.md` — migration order, dependencies, seed data and verification gates.
5. `DATABASE-REVIEW-REPORT.md` — findings, severity, evidence, disposition and unresolved decisions.

Only after Owner approval and explicit implementation authorization may DB-01 begin.
