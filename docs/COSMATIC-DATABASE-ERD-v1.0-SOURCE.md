# COSMATIC — Database ERD v1.0

> **Document status:** PROPOSED — OWNER REVIEW PENDING  
> **Date:** 2026-12-12  
> **Parent document:** `COSMATIC-DATABASE-ARCHITECTURE-v1.0.md`  
> **Implementation status:** NOT AUTHORIZED  
> **Notation:** Mermaid ER diagrams. Cardinalities describe proposed relationships; unresolved PRD decisions remain explicitly open.

---

## 1. Purpose and scope

This document provides the Entity Relationship Diagram (ERD) for the proposed COSMATIC Phase 1 database.

It is a companion to the Database Architecture document. It does not independently approve product scope, resolve PRD Open Decisions, authorize SQL migrations, or authorize implementation.

### Design principles

1. Central catalog data is platform-owned.
2. Shop operational data is tenant-owned and includes `shop_id`.
3. Shop-owned relationships must be tenant-safe, preferably through composite foreign keys.
4. Order lines preserve historical product, variant and price snapshots.
5. Inventory movements and audit records are historical records, not mutable balances.
6. Money is represented using integer minor units and an explicit ISO-4217 currency code.
7. The diagrams are logical. Exact SQL types, constraints, indexes and delete rules are finalized in the Database Dictionary and Security Design.

## 2. System context

```mermaid
flowchart TB
    U[Human User] --> FA[Firebase Authentication]
    FA --> API[ COSMATIC API - Node.js / Express ]
    API --> AUTH[Internal User Identity]
    API --> TEN[Tenant Authorization]
    API --> DB[(Neon PostgreSQL)]
    API --> R2[(Cloudflare R2 - File Objects)]
    DB --> CAT[Platform Central Catalog]
    DB --> SHOP[Shop-Owned Data]
    DB --> ORD[Orders and Payments]
    DB --> AUD[Audit and Operations]
```

**Important:** Firebase authenticates the user. The COSMATIC API maps the verified Firebase UID to an internal user and checks shop membership. PostgreSQL RLS and tenant-aware foreign keys provide additional database-level isolation.

Cloudflare R2 stores file objects. PostgreSQL stores object keys and metadata, not binary image files.

## 3. Domain relationship overview

```mermaid
flowchart TB
    AUTH[AUTH<br/>users, user_identities]
    TEN[TENANCY<br/>shops, shop_members, shop_settings]
    ISO[ISO<br/>currencies]
    CAT[CENTRAL CATALOG<br/>categories, brands, products, variants, ingredients]
    SCAT[SHOP CATALOG<br/>shop_products, shop_product_variants]
    PRICE[PRICING<br/>product_prices, price_history]
    INV[INVENTORY<br/>inventory_balances, inventory_movements]
    ORD[ORDERS<br/>customers, addresses, orders, order_items, status_history]
    PAY[PAYMENTS<br/>payments, payment_allocations]
    MONEY[FINANCIAL RECORDS<br/>financial_categories, financial_transactions]
    SUB[SUBSCRIPTIONS<br/>plans, subscriptions, invoices, payments]
    AUD[AUDIT<br/>audit_logs]
    OPS[OPERATIONS<br/>platform_admins, system_events, idempotency_keys]

    AUTH --> TEN
    ISO --> TEN
    CAT --> SCAT
    TEN --> SCAT
    SCAT --> PRICE
    SCAT --> INV
    TEN --> INV
    TEN --> ORD
    SCAT --> ORD
    ORD --> PAY
    TEN --> PAY
    TEN --> MONEY
    TEN --> SUB
    AUTH --> AUD
    TEN --> AUD
    AUTH --> OPS
```

These are logical domain dependencies, not PostgreSQL schema boundaries. Phase 1 is proposed to use one PostgreSQL `public` schema with domain-organized source files.

## 4. Identity and tenancy ERD

```mermaid
erDiagram
    USERS {
        uuid id PK
        text display_name
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    USER_IDENTITIES {
        uuid id PK
        uuid user_id FK
        text provider
        text provider_uid UK
        timestamptz created_at
    }

    CURRENCIES {
        char3 code PK
        text name
        smallint minor_unit_exponent
        boolean is_active
    }

    SHOPS {
        uuid id PK
        text name
        text slug UK
        char3 currency_code FK
        text status
        uuid created_by_user_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    SHOP_MEMBERS {
        uuid id PK
        uuid shop_id FK
        uuid user_id FK
        text role
        text status
        timestamptz joined_at
        timestamptz created_at
    }

    SHOP_SETTINGS {
        uuid id PK
        uuid shop_id FK,UK
        jsonb settings
        uuid updated_by_user_id FK
        timestamptz updated_at
    }

    USERS ||--o{ USER_IDENTITIES : authenticates_through
    USERS ||--o{ SHOP_MEMBERS : joins
    SHOPS ||--o{ SHOP_MEMBERS : has_members
    CURRENCIES ||--o{ SHOPS : operating_currency
    USERS ||--o{ SHOPS : creates
    SHOPS ||--o| SHOP_SETTINGS : has_settings
    USERS ||--o{ SHOP_SETTINGS : updates
```

### Tenancy constraints

- `user_identities`: unique (`provider`, `provider_uid`).
- `shop_members`: unique (`shop_id`, `user_id`).
- `shop_settings`: unique (`shop_id`).
- Shop role values are limited to the PRD roles OWNER and MANAGER unless scope is formally changed.
- Owner count and Manager limit are unresolved decisions; do not infer them from this ERD.
- `shops.currency_code` references `currencies.code`. Currency change policy remains an Owner decision.

## 5. Central product catalog ERD

```mermaid
erDiagram
    CATEGORIES {
        uuid id PK
        uuid parent_id FK
        text name
        text slug
        text description
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    BRANDS {
        uuid id PK
        text name
        text slug UK
        text description
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    PRODUCTS {
        uuid id PK
        uuid category_id FK
        uuid brand_id FK
        text name
        text description
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    PRODUCT_VARIANTS {
        uuid id PK
        uuid product_id FK
        text sku
        text name
        jsonb attributes
        text barcode
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    INGREDIENTS {
        uuid id PK
        text name
        text description
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    PRODUCT_INGREDIENTS {
        uuid product_id PK,FK
        uuid ingredient_id PK,FK
        integer display_order
        text notes
    }

    CATEGORIES o|--o{ CATEGORIES : parent_of
    CATEGORIES ||--o{ PRODUCTS : classifies
    BRANDS o|--o{ PRODUCTS : brand_of
    PRODUCTS ||--|{ PRODUCT_VARIANTS : has
    PRODUCTS ||--o{ PRODUCT_INGREDIENTS : contains
    INGREDIENTS ||--o{ PRODUCT_INGREDIENTS : referenced_by
```

### Catalog ownership

- Central catalog records are platform-owned.
- Ordinary shop users may read central catalog data but may not directly update it.
- A central product can have multiple variants.
- Ingredient data is informational in Phase 1; it must not be presented as verified medical or regulatory advice.
- Catalog localization, image metadata and SKU/barcode uniqueness scope require detailed dictionary decisions.

## 6. Shop catalog ERD

```mermaid
erDiagram
    SHOPS {
        uuid id PK
        text name
    }

    PRODUCTS {
        uuid id PK
        text name
        text status
    }

    PRODUCT_VARIANTS {
        uuid id PK
        uuid product_id FK
        text name
        text status
    }

    SHOP_PRODUCTS {
        uuid id PK
        uuid shop_id FK
        uuid central_product_id FK
        text product_type
        text custom_name
        text custom_description
        text status
        uuid created_by_user_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    SHOP_PRODUCT_VARIANTS {
        uuid id PK
        uuid shop_id
        uuid shop_product_id
        uuid central_variant_id FK
        text custom_variant_name
        jsonb attributes_override
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    SHOPS ||--o{ SHOP_PRODUCTS : owns_listing
    PRODUCTS o|--o{ SHOP_PRODUCTS : central_source
    SHOP_PRODUCTS ||--|{ SHOP_PRODUCT_VARIANTS : offers
    PRODUCT_VARIANTS o|--o{ SHOP_PRODUCT_VARIANTS : central_variant
```

### Required integrity rules

1. A `shop_products` row is either central-linked or shop-custom, not both.
2. Proposed XOR rule:
   - Central listing: `central_product_id IS NOT NULL`, custom identity fields are absent or limited according to the approved override policy.
   - Custom listing: `central_product_id IS NULL` and `custom_name IS NOT NULL`.
3. `shop_product_variants.shop_id` must equal the parent `shop_products.shop_id`.
4. Use composite FK (`shop_id`, `shop_product_id`) → `shop_products` (`shop_id`, `id`).
5. A central variant must belong to the central product linked by the parent shop product. This cross-table invariant needs a database-safe implementation, such as an additional validated reference key or trigger, not only an API check.
6. Duplicate central product listing behavior and central update propagation remain Owner decisions.

## 7. Pricing ERD

```mermaid
erDiagram
    SHOPS {
        uuid id PK
        char3 currency_code
    }

    SHOP_PRODUCT_VARIANTS {
        uuid id PK
        uuid shop_id
        uuid shop_product_id
    }

    PRODUCT_PRICES {
        uuid id PK
        uuid shop_id
        uuid shop_product_variant_id
        bigint amount_minor
        char3 currency_code
        timestamptz effective_from
        timestamptz effective_to
        uuid created_by_user_id
        timestamptz created_at
    }

    PRICE_HISTORY {
        uuid id PK
        uuid shop_id
        uuid shop_product_variant_id
        bigint old_amount_minor
        bigint new_amount_minor
        char3 currency_code
        uuid changed_by_user_id
        timestamptz changed_at
        text reason
    }

    SHOPS ||--o{ PRODUCT_PRICES : currency_context
    SHOP_PRODUCT_VARIANTS ||--o{ PRODUCT_PRICES : has_prices
    SHOP_PRODUCT_VARIANTS ||--o{ PRICE_HISTORY : price_changes
```

### Pricing rules

- Money uses integer minor units (`bigint`).
- Currency exponent comes from the currency reference table.
- Price currency must equal the shop currency in Phase 1.
- Price update and price-history insert occur in one transaction.
- Future-dated price schedules and overlapping effective periods are not assumed; decide whether Phase 1 needs them.
- Order item price snapshots remain authoritative for historical orders.

## 8. Inventory ERD

```mermaid
erDiagram
    SHOPS {
        uuid id PK
    }

    SHOP_PRODUCT_VARIANTS {
        uuid id PK
        uuid shop_id
    }

    INVENTORY_BALANCES {
        uuid id PK
        uuid shop_id
        uuid shop_product_variant_id
        bigint quantity_on_hand
        timestamptz updated_at
    }

    INVENTORY_MOVEMENTS {
        uuid id PK
        uuid shop_id
        uuid shop_product_variant_id
        text movement_type
        bigint quantity_delta
        text reason
        text reference_type
        uuid reference_id
        uuid reversal_of_movement_id FK
        uuid created_by_user_id
        timestamptz created_at
    }

    SHOPS ||--o{ INVENTORY_BALANCES : owns
    SHOP_PRODUCT_VARIANTS ||--o| INVENTORY_BALANCES : current_balance
    SHOP_PRODUCT_VARIANTS ||--o{ INVENTORY_MOVEMENTS : movement_ledger
    INVENTORY_MOVEMENTS o|--o{ INVENTORY_MOVEMENTS : reversed_by
```

### Inventory invariants

- One balance row per (`shop_id`, `shop_product_variant_id`).
- Movement history is append-only for ordinary application operations.
- Corrections use compensating/reversal movements.
- Movement insert and balance update occur atomically.
- Use row locks or equivalent concurrency control.
- Balance must reconcile to the sum of movements.
- Quantity precision and negative-stock policy are unresolved until OD-05 and unit-of-measure decisions are approved.
- The proposed Phase 1 direction is no negative stock and no reservation, but this is not yet approved.

## 9. Customer and order ERD

```mermaid
erDiagram
    SHOPS {
        uuid id PK
        char3 currency_code
    }

    CUSTOMERS {
        uuid id PK
        uuid shop_id
        text name
        text phone
        text email
        text notes
        timestamptz created_at
        timestamptz updated_at
    }

    CUSTOMER_ADDRESSES {
        uuid id PK
        uuid shop_id
        uuid customer_id
        text label
        text recipient_name
        text phone
        text address_text
        boolean is_default
        timestamptz created_at
        timestamptz updated_at
    }

    ORDERS {
        uuid id PK
        uuid shop_id
        text order_number
        uuid customer_id
        text status
        char3 currency_code
        bigint subtotal_minor
        bigint discount_minor
        bigint total_minor
        text notes
        uuid created_by_user_id
        timestamptz created_at
        timestamptz updated_at
    }

    ORDER_ITEMS {
        uuid id PK
        uuid shop_id
        uuid order_id
        uuid shop_product_variant_id
        text product_name_snapshot
        text variant_name_snapshot
        text sku_snapshot
        bigint quantity
        bigint unit_price_minor
        bigint discount_minor
        bigint line_total_minor
        timestamptz created_at
    }

    ORDER_STATUS_HISTORY {
        uuid id PK
        uuid shop_id
        uuid order_id
        text from_status
        text to_status
        uuid changed_by_user_id
        text reason
        timestamptz created_at
    }

    SHOPS ||--o{ CUSTOMERS : owns
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : has
    SHOPS ||--o{ ORDERS : receives
    CUSTOMERS o|--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    ORDER_STATUS_HISTORY }o--|| ORDERS : records_transitions
```

### Order snapshot rules

- `order_items` stores product and variant names, SKU (if available), quantity, unit price, discount and line total as snapshots.
- Historical order display must not depend on the current product catalog or current price.
- `orders.currency_code` snapshots the shop currency at order creation.
- Order totals are calculated and validated by the server, not trusted from client input.
- Tenant-aware composite FKs are required for customer and order relationships.
- Exact status list, transitions, stock deduction point, discounts, tax and quantity precision require Owner/product decisions before implementation.

## 10. Payment ERD

```mermaid
erDiagram
    SHOPS {
        uuid id PK
    }

    ORDERS {
        uuid id PK
        uuid shop_id
        bigint total_minor
        char3 currency_code
    }

    PAYMENTS {
        uuid id PK
        uuid shop_id
        text payment_method
        bigint amount_minor
        char3 currency_code
        text external_reference
        timestamptz recorded_at
        uuid recorded_by_user_id
        text status
        text notes
        timestamptz created_at
    }

    PAYMENT_ALLOCATIONS {
        uuid id PK
        uuid shop_id
        uuid payment_id
        uuid order_id
        bigint amount_minor
        timestamptz created_at
    }

    SHOPS ||--o{ PAYMENTS : records
    PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : allocated_by
    ORDERS ||--o{ PAYMENT_ALLOCATIONS : receives
```

### Payment integrity rules

- Payment and order must belong to the same shop.
- Allocation amount must be positive.
- Total allocations must not exceed the amount allowed by the order's payable balance.
- Aggregate allocation checks require transactional locking; a row-level `CHECK` is insufficient.
- Phase 1 is recorded-only: no automated gateway verification or payment processing.
- Refund representation remains open. Do not assume negative allocations are valid.

## 11. Basic financial records ERD

```mermaid
erDiagram
    SHOPS {
        uuid id PK
    }

    FINANCIAL_CATEGORIES {
        uuid id PK
        uuid shop_id
        text name
        text direction
        text status
    }

    FINANCIAL_TRANSACTIONS {
        uuid id PK
        uuid shop_id
        uuid category_id
        text direction
        bigint amount_minor
        char3 currency_code
        text description
        timestamptz occurred_at
        uuid created_by_user_id
        timestamptz created_at
    }

    SHOPS ||--o{ FINANCIAL_CATEGORIES : defines
    SHOPS ||--o{ FINANCIAL_TRANSACTIONS : records
    FINANCIAL_CATEGORIES o|--o{ FINANCIAL_TRANSACTIONS : categorizes
```

This is a basic income/expense register, not double-entry accounting. Order payments remain in the payment domain. Any reflection of order payments in financial transactions requires an explicit source/reference and reconciliation rule.

## 12. Subscription ERD

```mermaid
erDiagram
    SHOPS {
        uuid id PK
    }

    SUBSCRIPTION_PLANS {
        uuid id PK
        text code UK
        text name
        bigint price_minor
        char3 currency_code
        text billing_period
        jsonb limits
        text status
    }

    SUBSCRIPTIONS {
        uuid id PK
        uuid shop_id
        uuid plan_id
        text status
        timestamptz started_at
        timestamptz current_period_start
        timestamptz current_period_end
        timestamptz cancelled_at
    }

    SUBSCRIPTION_INVOICES {
        uuid id PK
        uuid shop_id
        uuid subscription_id
        text invoice_number
        bigint amount_minor
        char3 currency_code
        text status
        timestamptz issued_at
        timestamptz due_at
        timestamptz paid_at
    }

    SUBSCRIPTION_PAYMENTS {
        uuid id PK
        uuid shop_id
        uuid subscription_invoice_id
        bigint amount_minor
        char3 currency_code
        text payment_method
        text external_reference
        uuid recorded_by_user_id
        timestamptz recorded_at
    }

    SHOPS ||--o{ SUBSCRIPTIONS : subscribes
    SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : selected_plan
    SUBSCRIPTIONS ||--o{ SUBSCRIPTION_INVOICES : billed_by
    SUBSCRIPTION_INVOICES ||--o{ SUBSCRIPTION_PAYMENTS : paid_by
```

Subscription plan prices, limits, trial/grace behavior and lifecycle enforcement must be decided before production. Phase 1 uses manual billing only.

## 13. Audit and operations ERD

```mermaid
erDiagram
    USERS {
        uuid id PK
    }

    SHOPS {
        uuid id PK
    }

    PLATFORM_ADMINS {
        uuid id PK
        uuid user_id FK
        text role
        text status
        timestamptz created_at
        uuid created_by_user_id FK
    }

    AUDIT_LOGS {
        uuid id PK
        uuid shop_id FK
        uuid actor_user_id FK
        text action
        text entity_type
        uuid entity_id
        jsonb before_data
        jsonb after_data
        text request_id
        timestamptz created_at
    }

    SYSTEM_EVENTS {
        uuid id PK
        text event_type
        text severity
        text source
        jsonb payload
        text correlation_id
        timestamptz created_at
    }

    IDEMPOTENCY_KEYS {
        uuid id PK
        text scope
        text idempotency_key
        text request_hash
        integer response_status
        jsonb response_body
        timestamptz created_at
        timestamptz expires_at
    }

    USERS ||--o{ PLATFORM_ADMINS : assigned
    USERS o|--o{ AUDIT_LOGS : actor
    SHOPS o|--o{ AUDIT_LOGS : tenant_scope
```

### Audit and operations rules

- Platform administrator privileges are separate from shop membership.
- Ordinary application roles cannot update or delete audit rows.
- Audit payloads must exclude credentials, tokens, payment secrets and unnecessary personal data.
- Idempotency key scope must include tenant/actor and operation context.
- System event payloads must be validated and must not contain secrets.

## 14. Tenant-aware foreign key patterns

Every tenant-owned relationship must be checked for same-shop ownership. A simple FK on the referenced UUID alone is not enough to prove tenant consistency.

Example logical pattern:

```sql
-- Parent table must expose a matching unique key.
ALTER TABLE orders
  ADD CONSTRAINT orders_shop_id_id_unique
  UNIQUE (shop_id, id);

-- Child table references both tenant and parent identity.
ALTER TABLE order_items
  ADD CONSTRAINT order_items_same_shop_order_fk
  FOREIGN KEY (shop_id, order_id)
  REFERENCES orders (shop_id, id);
```

Apply the same principle to:
- `shop_product_variants` → `shop_products`
- `customer_addresses` → `customers`
- `orders` → `customers`
- `order_items` → `orders` and shop variants
- `payment_allocations` → `payments` and `orders`
- `subscription_invoices` → `subscriptions`
- `subscription_payments` → `subscription_invoices`

The exact composite constraints must be represented in the final SQL/Drizzle schema and tested.

## 15. Cardinality summary

| Relationship | Cardinality |
|---|---|
| User → User identities | 1 to many |
| User ↔ Shop | many to many through `shop_members` |
| Shop → Shop settings | 1 to 0..1 |
| Category → Child categories | 1 to many |
| Category → Products | 1 to many |
| Brand → Products | 1 to many; product brand optional |
| Product → Variants | 1 to many |
| Product ↔ Ingredients | many to many through `product_ingredients` |
| Shop → Shop products | 1 to many |
| Central product → Shop listings | 1 to many |
| Shop product → Shop variants | 1 to many |
| Shop variant → Price history | 1 to many |
| Shop variant → Inventory balance | 1 to 0..1 |
| Shop variant → Inventory movements | 1 to many |
| Shop → Customers | 1 to many |
| Customer → Addresses | 1 to many |
| Shop → Orders | 1 to many |
| Order → Order items | 1 to many |
| Order → Status history | 1 to many |
| Payment ↔ Order | many to many through `payment_allocations` |
| Shop → Subscription | 1 to many historically; active-subscription rule to be defined |
| Subscription → Invoices | 1 to many |
| Invoice → Subscription payments | 1 to many |

## 16. Open decisions affecting the ERD

| Decision | Current ERD treatment | Must be resolved before |
|---|---|---|
| OD-01 Custom product model | Central-linked OR custom listing | Shop catalog migration |
| OD-02 Central product propagation | Central source reference; overrides not finalized | Catalog implementation |
| OD-03 Customer scope | Shop-scoped customers | Customer/order implementation |
| OD-04 Currency change | Currency stored on shop and snapshotted on financial records | Shop and finance implementation |
| OD-05 Negative stock/reservation | Ledger supports movements; policy not approved | Inventory implementation |
| OD-06 Subscription plans/limits | Plan entities shown; values not invented | Subscription seed data |
| OD-07 Owner/Manager limits | Membership relation shown; count limits unresolved | Membership constraints |
| OD-08 Order states and stock timing | Status-history entity shown; transitions unresolved | Order/inventory integration |
| OD-09 Refund representation | No refund entity/negative allocation assumed | Payment implementation |

## 17. ERD review checklist

- [ ] Every table in the Architecture document is represented or explicitly deferred.
- [ ] Every tenant-owned table has `shop_id` or an explicitly justified alternative.
- [ ] Tenant-owned relationships use composite foreign keys where needed.
- [ ] Central catalog ownership and shop catalog linkage are unambiguous.
- [ ] Central/custom product XOR rule is enforceable.
- [ ] Historical order snapshots do not depend on mutable catalog records.
- [ ] Inventory movement and balance consistency is transactionally enforceable.
- [ ] Payment allocation rules are concurrency-safe.
- [ ] Currency is explicit for all financial records.
- [ ] Audit logs are append-only for ordinary application roles.
- [ ] Unresolved PRD decisions remain visible and are not silently approved.
- [ ] Owner approves this ERD before it is treated as final.
- [ ] Separate implementation authorization is granted before migrations are created or applied.

---

## 18. Next artifact

After this ERD is reviewed, prepare `DATABASE-DICTIONARY.md` with every table and column, exact PostgreSQL type, nullability, default, PK/FK, unique/check constraints, indexes, RLS classification and delete behavior.

**Approval boundary:** This ERD is a proposed design artifact only. It does not authorize database creation, migration execution, application coding or deployment.
