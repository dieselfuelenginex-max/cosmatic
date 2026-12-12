# COSMATIC — Database Migration Plan

> **Status:** APPROVED v1.0 — Bernard approved on 2026-12-12
> (MMK exponent ISO 2 အကြံပြုချက်အပါအဝင်)  
> **Date:** 2026-12-12  
> **Based on:** PRD v1.0 (APPROVED), Merged ERD v1.0 (adopted),
> Dictionary v1.0 (APPROVED), Security v1.0 (APPROVED)  
> **Implementation:** NOT authorized — ဒီ plan ကို approve လုပ်တာက
> implementation authorization မဟုတ်ပါ

## 1. စည်းမျဉ်းများ

- Migration ကို Drizzle Kit နဲ့ version ထိန်းပြီး Git မှာ သိမ်းမယ်
- RLS policy / trigger / grant က custom SQL migration နဲ့ ရေးမယ်
- Migration ကို Neon **direct connection** နဲ့ run မယ်
  (pooled connection က runtime အတွက်)
- Runtime က `cosmatic_app` role၊ migration က
  `cosmatic_migrator` role — ခွဲထားရမယ်
- Production migration မလုပ်ခင် backup/snapshot စစ်ရမယ်
- Destructive change (column/table ဖျက်) ကို
  expand-contract နည်းနဲ့သာ လုပ်ရမယ်၊ owner approval လိုတယ်
- Migration file ကို run ပြီးရင် ပြင်လို့ မရရ —
  ပြင်ချင်ရင် migration အသစ် ထပ်ရေးရမယ်

## 2. Environment များ

| Environment | သုံးတာ | Data |
|---|---|---|
| local/dev | Development + test | Seed + test data သာ |
| staging | Production မတိုင်ခင် စမ်းသပ် | Test data သာ၊ production data မကူးရ |
| production | အမှန်တကယ် သုံး | Customer data အစစ် |

Neon branch feature ကို staging အတွက် သုံးနိုင်မလား
implementation အဆင့်မှာ plan အစစ်နဲ့ စစ်ရမယ်။
Hosting ဆုံးဖြတ်ချက် OD-11 ကျန်သေးတယ်။

## 3. Migration အဆင့်များ (DB-01 … DB-09)

### DB-01 Foundation
- Extension: `pgcrypto` (gen_random_uuid)
- `currencies` table + seed
- Common convention: timestamp, status check ပုံစံ
- DB roles: app / migrator / readonly
- Gate: schema convention review pass

⚠️ Seed မလုပ်ခင် ဆုံးဖြတ်ရန်: MMK minor unit exponent
- ISO-4217 အရ MMK exponent က 2 (1 ကျပ် = 100 ပြား)
- လက်တွေ့မှာ ပြား မသုံးတော့လို့ exponent 0 ထားတဲ့
  system တွေလည်း ရှိတယ်
- အကြံပြုချက်: ISO အတိုင်း 2 ထားပြီး UI မှာ ကျပ်အဖြစ် ပြပါ
  (နောင်မှာ ပြောင်းရင် data conversion ကြီးတယ်)
- Owner ဆုံးဖြတ်ချက် လိုတယ်

### DB-02 Auth + Tenancy + RLS
- Tables: users, user_identities, shops, shop_members,
  shop_settings, platform_admins
- RLS enable + FORCE + policy များ
- Partial unique: active OWNER တစ်ယောက်
- Gate: tenant isolation test pass
  (security doc Section 9 စာရင်း)

### DB-03 Central Catalog
- Tables: categories, brands, products, product_variants,
  ingredients, product_ingredients, product_images
- GLOBAL_READ policy၊ platform write policy
- SKU/barcode partial unique
- Gate: catalog constraint + access policy test pass

### DB-04 Shop Catalog + Pricing
- Tables: shop_products, shop_product_variants,
  product_prices, price_history
- XOR check၊ composite FK၊ central variant invariant trigger
- Gate: central/custom model + price history test pass

### DB-05 Inventory
- Tables: inventory_balances, inventory_movements
- Append-only grant၊ balance >= 0 check
- Gate: ledger + concurrency + reconciliation test pass
  (balance = movement sum)

### DB-06 Customers + Orders + Payments
- Tables: customers, customer_addresses, orders, order_items,
  order_status_history, payments, payment_allocations, refunds
- Snapshot စည်းမျဉ်း၊ allocation/refund limit lock
- Gate: snapshot + status transition + allocation test pass

Order/invoice number (အကြံပြု):
- Format: `ORD-YYYYMMDD-XXXXXX` (random base32 6 လုံး)
- Unique `(shop_id, order_number)` က အတည်၊
  တိုက်မိရင် retry
- Counter table အသစ် မလိုဘူး (dictionary 37 tables မပြောင်း)

### DB-07 Finance + Subscription
- Tables: financial_categories, financial_transactions,
  subscription_plans, subscriptions, subscription_invoices,
  subscription_payments
- Partial unique: active subscription တစ်ခု
- Gate: finance scope + manual billing rule test pass
- ⚠️ Plan seed တန်ဖိုးက OD-06 ဆုံးဖြတ်ပြီးမှ ထည့်နိုင်မယ်

### DB-08 Audit + Operations
- Tables: audit_logs, system_events, idempotency_keys
- Append-only grant၊ idempotency unique + expiry index
- Gate: append-only + idempotency test pass

### DB-09 Full Verification
- Clean install test (DB အသစ်ကနေ အစကနေ run)
- Upgrade test (အရင် version ကနေ တက်)
- Tenant isolation test အကုန် ပြန် run
- RLS + Neon pooled connection အမှန်တကယ် စမ်းသပ်
- Performance: index သုံးမသုံး EXPLAIN စစ်
  (order list, inventory, catalog search query များ)
- Backup restore စမ်းသပ်
- Gate: owner review + release gate pass

## 4. Seed data

| Data | အချိန် | မှတ်ချက် |
|---|---|---|
| currencies | DB-01 | MMK exponent ဆုံးဖြတ်ပြီးမှ |
| subscription_plans | DB-07 နောက် | OD-06 တန်ဖိုး လိုတယ် |
| central catalog အစပျိုး | DB-03 နောက် | Platform admin က ထည့်မယ်၊ seed အတင်းမထည့် |
| platform admin ပထမဆုံး | DB-02 နောက် | လုံခြုံတဲ့ နည်းနဲ့ သီးသန့် လုပ်ရမယ် |

Test data ကို production မှာ လုံးဝ မထည့်ရ။

## 5. Rollback / Recovery

- Migration တိုင်းမှာ rollback နည်း မှတ်ထားရမယ်
  (down migration ဒါမှမဟုတ် restore point)
- Data ပါတဲ့ migration ဆိုရင် Neon snapshot/branch
  အရင် ယူထားရမယ်
- Rollback လုပ်လို့ မရတဲ့ change (data ဖျက်တာ) ကို
  owner approval မရှိဘဲ မလုပ်ရ
- Recovery ကို DB-09 မှာ အမှန်တကယ် စမ်းသပ်ရမယ်

## 6. နောင် schema change စည်းမျဉ်း

1. Dictionary ကို အရင် update လုပ် (owner review)
2. Drizzle schema ပြင် → migration generate
3. Custom SQL လိုရင် (RLS/trigger) သီးသန့် migration
4. Local + staging မှာ clean/upgrade test
5. Backup စစ်ပြီး production run
6. Run ပြီးရင် verification query နဲ့ အတည်ပြု

## 7. Owner review အချက်

- [x] MMK exponent: ISO 2 (plan approval နဲ့ အတည်)
- [x] Order number format `ORD-YYYYMMDD-XXXXXX` လက်ခံလား
- [x] Environment သုံးခု (dev/staging/production) လက်ခံလား

## 8. နောက်အဆင့်

```text
Migration plan review (ဒီ document)
  → DATABASE-REVIEW-REPORT.md
  → Owner approval (design package တစ်ခုလုံး)
  → Implementation authorization (သီးသန့်)
  → DB-01 စတင်
```

Group B ကျန်သေးတာ: OD-06 subscription တန်ဖိုး၊
OD-10 frontend၊ OD-11 hosting၊ OD-12 backup target။
DB-01..DB-06 ကို မပိတ်ထားပေမဲ့ production မတိုင်ခင်
ဆုံးဖြတ်ရမယ်။
