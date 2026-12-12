# COSMATIC — Database Dictionary

> **Status:** APPROVED v1.0 — Bernard approved on 2026-12-12
> (`product_images`၊ localization field၊ integer quantity၊
> tax field မပါတာ အပါအဝင်)  
> **Date:** 2026-12-12  
> **Based on:** PRD v1.0 (APPROVED), Merged ERD v1.0 (adopted
> 2026-12-12), Group A decisions (APPROVED)  
> **Implementation:** NOT authorized

## 1. Global conventions

- PK: `uuid DEFAULT gen_random_uuid()` (currencies ကလွဲ)
- Timestamp: `timestamptz`, default `now()`
- Money: `bigint` minor units၊ `>= 0` check (movement delta ကလွဲ)
- Currency: `char(3)` ISO-4217၊ `currencies.code` ကို FK
- Status/role/type: `text` + CHECK constraint (enum type မသုံးဘူး —
  migration လွယ်အောင်)
- Shop-owned table တိုင်းမှာ unique `(shop_id, id)` ရှိရမယ်
  (composite FK အတွက်)
- Delete: tenant/financial record မှာ hard delete မရှိ၊
  FK တွေက `ON DELETE RESTRICT` (သီးသန့် ဖော်ပြထားတာကလွဲ)
- RLS class:
  - `TENANT` — `shop_id = app.shop_id` မှ ဖတ်/ရေးရ
  - `GLOBAL_READ` — shop user ဖတ်ရ၊ platform admin ပဲ ရေးရ
  - `PLATFORM` — platform admin / system ပဲ
  - `SELF` — ကိုယ့်� record ကိုယ်ပဲ

အကြံပြုချက် အဖြစ် မှတ်ထားတဲ့ အရာ:
- `product_images` table နဲ့ `name_my` / `description_my`
  localization field များ — owner အတည်ပြုရန် ကျန်
- Quantity က integer unit (အလုံး/ဘူး) — အလေးချိန်နဲ့ ရောင်းတာ
  Phase 1 မှာ မပါ
- Tax field မပါ — လိုရင် PRD amendment လိုတယ်။
  Total = subtotal − discount

---

## 2. AUTH

### users — RLS: SELF
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| display_name | text | YES | | |
| status | text | NO | 'active' | CHECK active/suspended/deleted |
| created_at | timestamptz | NO | now() | |
| updated_at | timestamptz | NO | now() | |

### user_identities — RLS: PLATFORM
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | NO | | FK users |
| provider | text | NO | | 'firebase' |
| provider_uid | text | NO | | Firebase UID |
| created_at | timestamptz | NO | now() | |

Unique: `(provider, provider_uid)`။
Firebase UID ကို tenant authorization အတွက် တိုက်ရိုက် မယုံရ —
internal user + shop membership ကနေ စစ်ရမယ်။

## 3. ISO

### currencies — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| code | char(3) | NO | | PK, ISO-4217 |
| name | text | NO | | |
| minor_unit_exponent | smallint | NO | | CHECK 0..3 (MMK=0? seed မှာ အတည်ပြုရန်) |
| is_active | boolean | NO | true | |

## 4. TEN

### shops — RLS: TENANT (id = app.shop_id)
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO | | |
| slug | text | NO | | Unique |
| currency_code | char(3) | NO | | FK currencies၊ ဆောက်ပြီးရင် ပြောင်းမရ (OD-04) |
| status | text | NO | 'active' | CHECK active/suspended/closed |
| created_by_user_id | uuid | NO | | FK users |
| created_at / updated_at | timestamptz | NO | now() | |

### shop_members — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| user_id | uuid | NO | | FK users |
| role | text | NO | | CHECK OWNER/MANAGER |
| status | text | NO | 'active' | CHECK active/invited/removed |
| joined_at | timestamptz | YES | | |
| created_at | timestamptz | NO | now() | |

Unique: `(shop_id, user_id)`။
Partial unique: `(shop_id) WHERE role='OWNER' AND status='active'`
— active owner တစ်ယောက်ပဲ (OD-07)။

### shop_settings — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops, Unique |
| settings | jsonb | NO | '{}' | Zod schema နဲ့ validate |
| updated_by_user_id | uuid | YES | | FK users |
| updated_at | timestamptz | NO | now() | |

## 5. CAT (central catalog)

### categories — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| parent_id | uuid | YES | | FK categories (self) |
| name | text | NO | | |
| name_my | text | YES | | အကြံပြုချက် |
| slug | text | NO | | Unique `(parent_id, slug)` |
| description / description_my | text | YES | | description_my အကြံပြုချက် |
| status | text | NO | 'active' | CHECK active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

Index: `(parent_id)`, `(status)`။

### brands — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO | | |
| name_my | text | YES | | အကြံပြုချက် |
| slug | text | NO | | Unique |
| description | text | YES | | |
| status | text | NO | 'active' | CHECK active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

### products — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| category_id | uuid | YES | | FK categories |
| brand_id | uuid | YES | | FK brands |
| name | text | NO | | |
| name_my | text | YES | | အကြံပြုချက် |
| description / description_my | text | YES | | |
| status | text | NO | 'active' | CHECK draft/active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

Index: `(category_id)`, `(brand_id)`, `(status)`။
Archive လုပ်ရင် shop listing အသစ် မလုပ်ရ၊ ရှိပြီးသား listing
inactive ဖြစ်မယ် (OD-02) — application rule + audit။

### product_variants — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| product_id | uuid | NO | | FK products |
| sku | text | YES | | Unique WHERE NOT NULL |
| barcode | text | YES | | Unique WHERE NOT NULL |
| name | text | NO | | ဥပမာ "50ml" |
| attributes | jsonb | NO | '{}' | shade/size စသည် |
| status | text | NO | 'active' | CHECK active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

Unique: `(product_id, id)` — shop variant composite FK အတွက်။
Index: `(product_id)`။

### ingredients — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO | | |
| name_my | text | YES | | အကြံပြုချက် |
| description | text | YES | | ဆေးပညာ အကြံပြုချက် အဖြစ် မပြရ |
| status | text | NO | 'active' | CHECK active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

### product_ingredients — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| product_id | uuid | NO | | PK, FK products |
| ingredient_id | uuid | NO | | PK, FK ingredients |
| display_order | integer | NO | 0 | |
| notes | text | YES | | |

### product_images — RLS: GLOBAL_READ (အကြံပြုချက် table)
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| product_id | uuid | NO | | FK products |
| product_variant_id | uuid | YES | | FK product_variants |
| object_key | text | NO | | Cloudflare R2 key, Unique |
| alt_text | text | YES | | |
| display_order | integer | NO | 0 | |
| is_primary | boolean | NO | false | |
| created_at | timestamptz | NO | now() | |

Partial unique: `(product_id) WHERE is_primary`။
Binary ကို DB ထဲ မသိမ်းဘူး — R2 မှာ သိမ်းတယ်။

## 6. SCAT (shop catalog)

### shop_products — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| central_product_id | uuid | YES | | FK products |
| display_name_override | text | YES | | OD-02 limited override |
| description_override | text | YES | | OD-02 limited override |
| custom_name | text | YES | | Custom listing အတွက် |
| custom_description | text | YES | | |
| status | text | NO | 'active' | CHECK active/inactive/archived |
| created_by_user_id | uuid | NO | | FK users |
| created_at / updated_at | timestamptz | NO | now() | |

CHECK XOR (OD-01):
- Central: `central_product_id IS NOT NULL AND custom_name IS NULL`
- Custom: `central_product_id IS NULL AND custom_name IS NOT NULL`

Unique: `(shop_id, central_product_id)` WHERE central မဟုတ်ရင်
မသက်ဆိုင်၊ `(shop_id, id)`။
Index: `(shop_id, status)`။

### shop_product_variants — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| shop_product_id | uuid | NO | | Composite FK `(shop_id, shop_product_id)` → shop_products `(shop_id, id)` |
| central_variant_id | uuid | YES | | FK product_variants |
| custom_variant_name | text | YES | | |
| sku | text | YES | | Shop SKU, unique `(shop_id, sku)` WHERE NOT NULL |
| attributes_override | jsonb | NO | '{}' | |
| status | text | NO | 'active' | CHECK active/inactive/archived |
| created_at / updated_at | timestamptz | NO | now() | |

CHECK: central variant နဲ့ custom name နှစ်ခု လုံးဝ မရောရ
(တစ်ခုပဲ ရှိရမယ်)။
Central variant က parent central product ရဲ့ variant ဖြစ်ရမယ် —
dictionary/security အဆင့်မှာ trigger ဒါမှမဟုတ်
validated reference နဲ့ enforce လုပ်ရမယ်။
Unique: `(shop_id, id)`, `(shop_id, central_variant_id)`။
Index: `(shop_id, shop_product_id)`။

## 7. PRICE

### product_prices — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| shop_product_variant_id | uuid | NO | | Composite FK → shop_product_variants `(shop_id, id)` |
| amount_minor | bigint | NO | | CHECK >= 0 |
| currency_code | char(3) | NO | | FK currencies, shop currency နဲ့ တူရမယ် |
| created_by_user_id | uuid | NO | | FK users |
| created_at / updated_at | timestamptz | NO | now() | |

Unique: `(shop_id, shop_product_variant_id)` — လက်ရှိဈေး တစ်ခုတည်း။
Effective-period pricing Phase 1 မှာ မပါ (merged ERD ဆုံးဖြတ်ချက်)။

### price_history — RLS: TENANT (append-only)
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| shop_product_variant_id | uuid | NO | | Composite FK |
| old_amount_minor | bigint | YES | | ပထမဆုံး ဈေးမှာ NULL |
| new_amount_minor | bigint | NO | | CHECK >= 0 |
| currency_code | char(3) | NO | | FK currencies |
| changed_by_user_id | uuid | NO | | FK users |
| reason | text | YES | | |
| changed_at | timestamptz | NO | now() | |

Index: `(shop_id, shop_product_variant_id, changed_at)`။
ဈေးပြောင်း + history insert က transaction တစ်ခုတည်း။

## 8. INV

### inventory_balances — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| shop_product_variant_id | uuid | NO | | Composite FK |
| quantity_on_hand | bigint | NO | 0 | CHECK >= 0 (OD-05) |
| updated_at | timestamptz | NO | now() | |

Unique: `(shop_id, shop_product_variant_id)`။

### inventory_movements — RLS: TENANT (append-only)
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| shop_product_variant_id | uuid | NO | | Composite FK |
| movement_type | text | NO | | CHECK opening/purchase/sale/return/adjustment/reversal |
| quantity_delta | bigint | NO | | CHECK <> 0, အပေါင်း/အနှုတ် ရတယ် |
| reason | text | YES | | adjustment မှာ မဖြစ်မနေ (app rule) |
| reference_type | text | YES | | 'order' စသည် |
| reference_id | uuid | YES | | |
| reversal_of_movement_id | uuid | YES | | Composite FK `(shop_id, reversal_of_movement_id)` → inventory_movements `(shop_id, id)` |
| created_by_user_id | uuid | NO | | FK users |
| created_at | timestamptz | NO | now() | |

Unique: `(shop_id, id)`။
Index: `(shop_id, shop_product_variant_id, created_at)`။
Movement insert + balance update က transaction တစ်ခုတည်း၊
balance row lock နဲ့။ Balance က movement sum နဲ့ ကိုက်ရမယ်။

## 9. ORD

### customers — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops (OD-03 shop-scoped) |
| name | text | NO | | |
| phone | text | YES | | |
| email | text | YES | | |
| notes | text | YES | | |
| status | text | NO | 'active' | CHECK active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

Unique: `(shop_id, id)`။
Index: `(shop_id, phone)`, `(shop_id, name)`။

### customer_addresses — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| customer_id | uuid | NO | | Composite FK `(shop_id, customer_id)` → customers `(shop_id, id)` |
| label | text | YES | | 'အိမ်' / 'ဆိုင်' |
| recipient_name | text | YES | | |
| phone | text | YES | | |
| address_text | text | NO | | |
| is_default | boolean | NO | false | |
| created_at / updated_at | timestamptz | NO | now() | |

Partial unique: `(shop_id, customer_id) WHERE is_default`။

### orders — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| order_number | text | NO | | Unique `(shop_id, order_number)` |
| customer_id | uuid | YES | | Composite FK → customers |
| status | text | NO | 'draft' | CHECK draft/confirmed/completed/cancelled (OD-08) |
| currency_code | char(3) | NO | | Snapshot, FK currencies |
| subtotal_minor | bigint | NO | 0 | CHECK >= 0 |
| discount_minor | bigint | NO | 0 | CHECK >= 0, <= subtotal |
| total_minor | bigint | NO | 0 | CHECK = subtotal − discount |
| notes | text | YES | | |
| confirmed_at | timestamptz | YES | | |
| completed_at | timestamptz | YES | | |
| cancelled_at | timestamptz | YES | | |
| created_by_user_id | uuid | NO | | FK users |
| created_at / updated_at | timestamptz | NO | now() | |

Unique: `(shop_id, id)`။
Index: `(shop_id, status, created_at)`။
Order number generation နည်းကို migration plan မှာ သတ်မှတ်မယ်
(unique constraint က အတည်ပါ)။
Payment status က column မဟုတ် — allocation/refund ကနေ တွက်တယ်။

### order_items — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| order_id | uuid | NO | | Composite FK → orders `(shop_id, id)` |
| shop_product_variant_id | uuid | YES | | Composite FK, reference သာ |
| product_name_snapshot | text | NO | | |
| variant_name_snapshot | text | YES | | |
| sku_snapshot | text | YES | | |
| quantity | bigint | NO | | CHECK > 0 |
| unit_price_minor | bigint | NO | | CHECK >= 0 |
| discount_minor | bigint | NO | 0 | CHECK >= 0 |
| line_total_minor | bigint | NO | | CHECK = quantity×unit_price − discount |
| created_at | timestamptz | NO | now() | |

Index: `(shop_id, order_id)`။
Confirmed ဖြစ်ပြီးရင် item ပြင်လို့ မရရ (app rule + audit)။

### order_status_history — RLS: TENANT (append-only)
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| order_id | uuid | NO | | Composite FK → orders |
| from_status | text | YES | | ပထမဆုံး မှာ NULL |
| to_status | text | NO | | |
| changed_by_user_id | uuid | NO | | FK users |
| reason | text | YES | | cancel မှာ မဖြစ်မနေ (app rule) |
| created_at | timestamptz | NO | now() | |

Index: `(shop_id, order_id, created_at)`။

## 10. PAY

### payments — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| payment_method | text | NO | | CHECK cash/kbzpay/wavepay/cb_pay/bank_transfer/other |
| amount_minor | bigint | NO | | CHECK > 0 |
| currency_code | char(3) | NO | | FK currencies |
| external_reference | text | YES | | Transaction ID စသည် |
| status | text | NO | 'recorded' | CHECK recorded/voided |
| notes | text | YES | | |
| recorded_by_user_id | uuid | NO | | FK users |
| recorded_at | timestamptz | NO | now() | |
| created_at | timestamptz | NO | now() | |

Unique: `(shop_id, id)`။
Index: `(shop_id, recorded_at)`။
Recorded-only — gateway verification မပါ။

### payment_allocations — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| payment_id | uuid | NO | | Composite FK → payments `(shop_id, id)` |
| order_id | uuid | NO | | Composite FK → orders `(shop_id, id)` |
| amount_minor | bigint | NO | | CHECK > 0 |
| created_at | timestamptz | NO | now() | |

Index: `(shop_id, order_id)`, `(shop_id, payment_id)`။
Allocation စုစုပေါင်း က order payable ထက် မကျော်ရ —
transaction lock နဲ့ စစ်ရမယ် (CHECK နဲ့ မလုံလောက်)။

### refunds — RLS: TENANT (OD-09 approved)
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| order_id | uuid | NO | | Composite FK → orders |
| payment_id | uuid | YES | | Composite FK → payments, source payment |
| amount_minor | bigint | NO | | CHECK > 0 |
| currency_code | char(3) | NO | | FK currencies |
| refund_method | text | NO | | payment_method list အတူ |
| reason | text | NO | | |
| status | text | NO | 'recorded' | CHECK recorded/voided |
| recorded_by_user_id | uuid | NO | | FK users |
| recorded_at | timestamptz | NO | now() | |
| created_at | timestamptz | NO | now() | |

Index: `(shop_id, order_id)`။
Refund စုစုပေါင်း က ပေးထားပြီးသား ပမာဏထက် မကျော်ရ —
transaction lock နဲ့ စစ်ရမယ်။ Negative allocation မသုံးရ။

## 11. MONEY

### financial_categories — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| name | text | NO | | |
| direction | text | NO | | CHECK income/expense |
| status | text | NO | 'active' | CHECK active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

Unique: `(shop_id, id)`, `(shop_id, direction, name)`။
Shop အလိုက် သီးသန့် — platform default နဲ့ မရော။

### financial_transactions — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| category_id | uuid | YES | | Composite FK → financial_categories |
| direction | text | NO | | CHECK income/expense, category direction နဲ့ ကိုက်ရမယ် |
| amount_minor | bigint | NO | | CHECK > 0 |
| currency_code | char(3) | NO | | FK currencies |
| description | text | YES | | |
| source_type | text | YES | | 'order_payment' စသည်, explicit link သာ |
| source_id | uuid | YES | | |
| occurred_at | timestamptz | NO | now() | |
| created_by_user_id | uuid | NO | | FK users |
| created_at | timestamptz | NO | now() | |

Index: `(shop_id, occurred_at)`, `(shop_id, direction, occurred_at)`။
Income/expense register သာ (OD-13) — double-entry မဟုတ်။
Order payment ကို အလိုအလျောက် မကူးရ။

## 12. SUB

### subscription_plans — RLS: GLOBAL_READ
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| code | text | NO | | Unique |
| name | text | NO | | |
| price_minor | bigint | NO | | CHECK >= 0, တန်ဖိုး OD-06 |
| currency_code | char(3) | NO | | FK currencies |
| billing_period | text | NO | | CHECK monthly/yearly |
| limits | jsonb | NO | '{}' | member/product/order limit, Zod validate |
| status | text | NO | 'active' | CHECK active/archived |
| created_at / updated_at | timestamptz | NO | now() | |

Plan ဈေး/limit တန်ဖိုး မတီထွင်ထားဘူး — OD-06 ဆုံးဖြတ်ရန်။

### subscriptions — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | FK shops |
| plan_id | uuid | NO | | FK subscription_plans |
| status | text | NO | 'active' | CHECK trialing/active/past_due/cancelled/expired |
| started_at | timestamptz | NO | now() | |
| current_period_start | timestamptz | NO | | |
| current_period_end | timestamptz | NO | | CHECK end > start |
| cancelled_at | timestamptz | YES | | |
| created_at / updated_at | timestamptz | NO | now() | |

Unique: `(shop_id, id)`။
Partial unique: `(shop_id) WHERE status IN ('trialing','active','past_due')`
— active subscription တစ်ခုပဲ။
Trial/grace စည်းမျဉ်း OD-06 နဲ့ ဆုံးဖြတ်ရန်။

### subscription_invoices — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| subscription_id | uuid | NO | | Composite FK → subscriptions `(shop_id, id)` |
| invoice_number | text | NO | | Unique `(shop_id, invoice_number)` |
| amount_minor | bigint | NO | | CHECK >= 0 |
| currency_code | char(3) | NO | | FK currencies |
| status | text | NO | 'issued' | CHECK issued/paid/void/overdue |
| issued_at | timestamptz | NO | now() | |
| due_at | timestamptz | YES | | |
| paid_at | timestamptz | YES | | |
| created_at / updated_at | timestamptz | NO | now() | |

Unique: `(shop_id, id)`။

### subscription_payments — RLS: TENANT
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | NO | | |
| subscription_invoice_id | uuid | NO | | Composite FK → subscription_invoices |
| amount_minor | bigint | NO | | CHECK > 0 |
| currency_code | char(3) | NO | | FK currencies |
| payment_method | text | NO | | payment_method list အတူ |
| external_reference | text | YES | | |
| recorded_by_user_id | uuid | NO | | FK users |
| recorded_at | timestamptz | NO | now() | |

Manual billing သာ — automated charge မပါ။

## 13. AUD

### audit_logs — RLS: PLATFORM (shop scope ဖတ်ခွင့် security doc မှာ)
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| shop_id | uuid | YES | | FK shops, platform action မှာ NULL |
| actor_user_id | uuid | YES | | FK users, system action မှာ NULL |
| action | text | NO | | 'order.confirmed' စသည် |
| entity_type | text | NO | | |
| entity_id | uuid | YES | | |
| before_data | jsonb | YES | | Secret/PII အပို မထည့်ရ |
| after_data | jsonb | YES | | |
| request_id | text | YES | | |
| created_at | timestamptz | NO | now() | |

Index: `(shop_id, created_at)`, `(entity_type, entity_id)`။
Append-only — app role က UPDATE/DELETE မလုပ်ရ။

## 14. PADM-OPS

### platform_admins — RLS: PLATFORM
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | NO | | FK users, Unique WHERE status='active' |
| role | text | NO | | CHECK super_admin/catalog_admin/support |
| status | text | NO | 'active' | CHECK active/revoked |
| created_by_user_id | uuid | YES | | FK users |
| created_at | timestamptz | NO | now() | |

Platform admin က shop membership နဲ့ သီးသန့်။

### system_events — RLS: PLATFORM
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| event_type | text | NO | | |
| severity | text | NO | | CHECK info/warning/error/critical |
| source | text | NO | | |
| payload | jsonb | NO | '{}' | Secret မထည့်ရ |
| correlation_id | text | YES | | |
| created_at | timestamptz | NO | now() | |

Index: `(event_type, created_at)`, `(severity, created_at)`။

### idempotency_keys — RLS: PLATFORM
| Column | Type | Null | Default | Note |
|---|---|---|---|---|
| id | uuid | NO | gen_random_uuid() | PK |
| scope | text | NO | | shop/actor/operation ပါရမယ် |
| idempotency_key | text | NO | | |
| request_hash | text | NO | | |
| response_status | integer | YES | | |
| response_body | jsonb | YES | | PII အပို မသိမ်းရ |
| created_at | timestamptz | NO | now() | |
| expires_at | timestamptz | NO | | |

Unique: `(scope, idempotency_key)`။
Index: `(expires_at)` — cleanup အတွက်။

---

## 15. Table count စစ်ဆေးချက်

AUTH 2 + ISO 1 + TEN 3 + CAT 7 + SCAT 2 + PRICE 2 + INV 2 +
ORD 5 + PAY 3 + MONEY 2 + SUB 4 + AUD 1 + PADM-OPS 3
= **37 tables** (merged ERD နဲ့ ကိုက်တယ်)

## 16. Owner review အချက်

- [x] `product_images` table ထည့်တာ လက်ခံလား
- [x] `name_my` / `description_my` localization field လက်ခံလား
- [x] Quantity integer unit သာ (အလေးချိန် မပါ) လက်ခံလား
- [x] Tax field မပါတာ လက်ခံလား
- [ ] MMK minor unit exponent seed တန်ဖိုး အတည်ပြုရန်
- [ ] Payment method list လုံလောက်လား

## 17. နောက်အဆင့်

```text
Dictionary review (ဒီ document)
  → DATABASE-SECURITY.md
  → DATABASE-MIGRATION-PLAN.md
  → DATABASE-REVIEW-REPORT.md
  → Owner approval
  → Implementation authorization (သီးသန့်)
```
