# COSMATIC — Database ERD

> **Status:** MERGED v1.0 — Adopted by Bernard on 2026-12-12
> (local ERD decisions + uploaded ERD attributes for dictionary;
> `product_images` နဲ့ localization field တွေက အကြံပြုချက်အဖြစ်
> dictionary review မှာ အတည်ပြုရန် ကျန်သေး)  
> **Date:** 2026-12-12  
> **Based on:** Phase 1 PRD v1.0 (APPROVED),
> Database Architecture v1.0 (PROPOSED),
> Group A open decisions (APPROVED 2026-12-12)  
> **Implementation:** NOT authorized

## 1. အကျဉ်းချုပ်

- Table စုစုပေါင်း: **၃၇ ခု** (domain ၁၃ ခု)
- PostgreSQL `public` schema တစ်ခုတည်း
- Shop-owned table တိုင်းမှာ `shop_id` ပါတယ်
- Shop-owned relationship တွေမှာ composite FK သုံးတယ်
  (Shop A record က Shop B record ကို ချိတ်လို့ မရအောင်)
- Group B decisions (OD-06, 10, 11, 12) က ERD ကို မပိတ်ထားဘူး

## 2. ERD — Auth, Tenancy, Catalog

```mermaid
erDiagram
    USERS ||--o{ USER_IDENTITIES : has
    USERS ||--o{ SHOP_MEMBERS : joins
    USERS ||--o{ PLATFORM_ADMINS : may_be
    SHOPS ||--o{ SHOP_MEMBERS : contains
    SHOPS ||--|| SHOP_SETTINGS : has
    CURRENCIES ||--o{ SHOPS : denominates

    CATEGORIES ||--o{ CATEGORIES : parent_of
    CATEGORIES ||--o{ PRODUCTS : classifies
    BRANDS ||--o{ PRODUCTS : brands
    PRODUCTS ||--o{ PRODUCT_VARIANTS : has
    PRODUCTS ||--o{ PRODUCT_INGREDIENTS : contains
    INGREDIENTS ||--o{ PRODUCT_INGREDIENTS : in
    PRODUCTS ||--o{ PRODUCT_IMAGES : pictured
    PRODUCT_VARIANTS ||--o{ PRODUCT_IMAGES : pictured
```

## 3. ERD — Shop Catalog, Pricing, Inventory

```mermaid
erDiagram
    SHOPS ||--o{ SHOP_PRODUCTS : lists
    PRODUCTS o|--o{ SHOP_PRODUCTS : central_source
    SHOP_PRODUCTS ||--o{ SHOP_PRODUCT_VARIANTS : offers
    PRODUCT_VARIANTS o|--o{ SHOP_PRODUCT_VARIANTS : central_variant

    SHOP_PRODUCT_VARIANTS ||--|| PRODUCT_PRICES : current_price
    SHOP_PRODUCT_VARIANTS ||--o{ PRICE_HISTORY : price_changes
    SHOP_PRODUCT_VARIANTS ||--|| INVENTORY_BALANCES : balance
    SHOP_PRODUCT_VARIANTS ||--o{ INVENTORY_MOVEMENTS : movements
    INVENTORY_MOVEMENTS o|--o{ INVENTORY_MOVEMENTS : reversal_of
```

မှတ်ချက်:
- `product_prices` က လက်ရှိဈေး တစ်ခုတည်း (variant တစ်ခုကို တစ်ခု)။
  Effective-period pricing ကို Phase 1 မှာ မသုံးဘူး —
  ဈေးပြောင်းမှတ်တမ်းက `price_history` မှာ ရှိတယ်။
  (Reconciliation gap G-04 ကို ရိုးရှင်းအောင် ဆုံးဖြတ်ထားတဲ့ အကြံပြုချက်)
- `product_images` က အကြံပြုချက် အသစ် (gap G-02)။
  R2 object key ကို သိမ်းမယ်။ Owner review လိုတယ်။

## 4. ERD — Orders, Payments, Finance, Subscription

```mermaid
erDiagram
    SHOPS ||--o{ CUSTOMERS : records
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : has
    SHOPS ||--o{ ORDERS : receives
    CUSTOMERS o|--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    SHOP_PRODUCT_VARIANTS o|--o{ ORDER_ITEMS : reference
    ORDERS ||--o{ ORDER_STATUS_HISTORY : changes

    SHOPS ||--o{ PAYMENTS : records
    PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : applied
    ORDERS ||--o{ PAYMENT_ALLOCATIONS : paid_by
    ORDERS ||--o{ REFUNDS : refunded
    PAYMENTS o|--o{ REFUNDS : source

    SHOPS ||--o{ FINANCIAL_CATEGORIES : defines
    FINANCIAL_CATEGORIES ||--o{ FINANCIAL_TRANSACTIONS : groups
    SHOPS ||--o{ FINANCIAL_TRANSACTIONS : records

    SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : selected
    SHOPS ||--o{ SUBSCRIPTIONS : subscribes
    SUBSCRIPTIONS ||--o{ SUBSCRIPTION_INVOICES : billed
    SUBSCRIPTION_INVOICES ||--o{ SUBSCRIPTION_PAYMENTS : paid_by

    SHOPS o|--o{ AUDIT_LOGS : scope
    USERS o|--o{ AUDIT_LOGS : actor
```

မှတ်ချက်:
- `refunds` table က OD-09 approved ဆုံးဖြတ်ချက်အရ ထည့်ထားတယ်။
- `financial_categories` က shop အလိုက် သီးသန့်
  (platform default နဲ့ မရောဘူး — gap G-08 ရှင်းထားတယ်)။

## 5. Table စာရင်း (37)

| Domain | Tables |
|---|---|
| AUTH | users, user_identities |
| ISO | currencies |
| TEN | shops, shop_members, shop_settings |
| CAT | categories, brands, products, product_variants, ingredients, product_ingredients, product_images* |
| SCAT | shop_products, shop_product_variants |
| PRICE | product_prices, price_history |
| INV | inventory_balances, inventory_movements |
| ORD | customers, customer_addresses, orders, order_items, order_status_history |
| PAY | payments, payment_allocations, refunds |
| MONEY | financial_categories, financial_transactions |
| SUB | subscription_plans, subscriptions, subscription_invoices, subscription_payments |
| AUD | audit_logs |
| PADM-OPS | platform_admins, system_events, idempotency_keys |

`*` product_images က အကြံပြုချက်၊ owner review လိုတယ်။

## 6. Relationship စည်းမျဉ်းများ

### 6.1 Tenant-aware composite FK
Shop-owned child table တိုင်းမှာ `(shop_id, parent_id)` composite FK
သုံးရမယ်။ Parent table မှာ unique `(shop_id, id)` ရှိရမယ်။

ဥပမာ:
- `shop_product_variants (shop_id, shop_product_id)`
  → `shop_products (shop_id, id)`
- `order_items (shop_id, order_id)` → `orders (shop_id, id)`
- `payment_allocations (shop_id, order_id)` → `orders (shop_id, id)`
- `customer_addresses (shop_id, customer_id)`
  → `customers (shop_id, id)`

### 6.2 Central / custom XOR (OD-01 approved)
- `shop_products`: `central_product_id` ရှိရင် custom fields မရှိရ၊
  မရှိရင် `custom_name` မဖြစ်မနေ ရှိရမယ် (CHECK constraint)
- `shop_product_variants`: parent type နဲ့ ကိုက်ရမယ်
- Shop တစ်ခုက central product တစ်ခုကို listing နှစ်ခု မလုပ်ရ
  (unique `(shop_id, central_product_id)`)

### 6.3 Owner စည်းမျဉ်း (OD-07 approved)
- Shop တစ်ခုမှာ active OWNER တစ်ယောက်ပဲ
  (partial unique index: `WHERE role='OWNER' AND status='active'`)
- Manager အရေအတွက်ကို subscription plan limit နဲ့ ထိန်းမယ်

### 6.4 Subscription စည်းမျဉ်း
- Shop တစ်ခုမှာ active subscription တစ်ခုပဲ
  (partial unique index)
- Invoice number က shop အတွင်း unique

### 6.5 Order စည်းမျဉ်း (OD-08 approved)
```text
draft → confirmed → completed
draft → cancelled
confirmed → cancelled (stock reversal)
```
- Draft: stock မနှုတ်
- Confirmed: sale movement နဲ့ stock နှုတ်
- Cancelled (confirmed ကနေ): reversal movement နဲ့ stock ပြန်ထည့်
- Payment status: unpaid / partial / paid (allocation ကနေ တွက်)

### 6.6 Money စည်းမျဉ်း
- Amount အားလုံး `bigint` minor units
- Currency exponent က `currencies` table က ယူတယ်
- Shop currency က ဆောက်ပြီးရင် ပြောင်းမရ (OD-04 approved)
- Order/payment/refund မှာ currency snapshot သိမ်းတယ်

### 6.7 Delete စည်းမျဉ်း
- Financial / order / inventory movement / audit record ကို
  hard delete မလုပ်ရ (ON DELETE RESTRICT)
- Catalog / shop record က status/archive နဲ့ ပိတ်တယ်
- Cascade delete ကို tenant data မှာ မသုံးဘူး

## 7. Localization (အကြံပြုချက်)

PRD က Burmese-first ဖြစ်လို့ catalog table တွေမှာ
`name_my` / `description_my` field ထည့်ဖို့ အကြံပြုတယ်
(categories, brands, products, ingredients)။
Owner review မှာ အတည်ပြုရန် လိုတယ်။ (Gap G-01)

## 8. မပါသေးတဲ့ အရာ

- Skin type / concern taxonomy — PRD scope မှာ မပါသေးလို့
  ERD မှာ မထည့်ထားဘူး။ Search/filter feature လိုလာရင်
  PRD amendment နဲ့ ထည့်ရမယ်။ (Gap G-03)
- Marketplace table များ — နောင်အဆင့်
- Multi-branch inventory — နောင်အဆင့်

## 9. နောက်အဆင့်

```text
ERD review (ဒီ document)
  → DATABASE-DICTIONARY.md
  → DATABASE-SECURITY.md
  → DATABASE-MIGRATION-PLAN.md
  → DATABASE-REVIEW-REPORT.md
  → Owner approval
  → Implementation authorization (သီးသန့်)
```
