# Cosmetic Shop Platform — DB Schema Draft

> ⚠️ **SUPERSEDED (2026-12-12):** COSMATIC v1.0 stack ကို
> အတည်ယူလိုက်လို့ ဒီ schema draft က အတည်မဟုတ်တော့ပါ။
> သမိုင်းမှတ်တမ်းအဖြစ်သာ ထားတယ်။
> အတည်ယူရမှာ: `docs/COSMATIC-BASELINE.md`
>
> **Status:** SUPERSEDED — was DRAFT v0.1, review pending  
> **Date:** 2026-12-12  
> **Database:** Neon Postgres  
> **Based on:** Architecture APPROVED v0.1 (2026-12-12)  
> **Rule:** ဒါက schema design ပဲ။ Migration code မရေးသေး၊
> Neon DB အစစ်မှာ မတင်သေး။ Bernard approve မှ Phase 1 စမယ်။

## 1. အဓိက ပုံစံ

```text
global_products ──< global_product_variants ──< shop_listings >── shops
                                                    │
                                          ဈေး + stock (ဆိုင်ပိုင်)
```

- Product အချက်အလက်: global မှာ တစ်ခါပဲ
- ဈေး / stock: `shop_listings` မှာ ဆိုင်အလိုက် သီးသန့်
- ဆိုင်တိုင်းအတွက် DB သီးသန့် မခွဲဘူး — `shop_id` နဲ့ ခွဲတယ်

## 2. Common rules

- Primary key: `uuid` (`gen_random_uuid()`)
- အချိန်: `timestamptz`, UTC သိမ်း၊ ပြတဲ့အခါ Asia/Rangoon ပြောင်း
- ငွေ: `price_mmk integer` — float မသုံးဘူး
- Slug: English lowercase + hyphen, unique
- Delete: အရေးကြီး data ကို hard delete မလုပ်ဘူး၊ `status` ပြောင်းတယ်
- `created_at` / `updated_at` table တိုင်းမှာ ပါတယ်

## 3. Tables

### 3.1 `users`
Auth provider မရွေးရသေးလို့ provider နဲ့ ခွဲထားတယ်။

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| auth_provider_id | text unique nullable | Provider ရွေးပြီးမှ ချိတ်မယ် |
| email | text unique nullable | |
| phone | text unique nullable | |
| display_name | text | |
| system_role | text | `user` \| `platform_admin` |
| status | text | `active` \| `suspended` |

### 3.2 `shops`

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| name | text | |
| slug | text unique | |
| logo_url | text nullable | |
| phone | text nullable | |
| address_my | text nullable | |
| township / city | text nullable | |
| status | text | `pending` \| `active` \| `suspended` |
| ai_daily_request_limit | integer | Default decision pending |
| ai_daily_budget_usd | numeric(10,4) | Default decision pending |

### 3.3 `shop_members`

| Column | Type | Note |
|---|---|---|
| shop_id | uuid FK → shops | |
| user_id | uuid FK → users | |
| role | text | `owner` \| `manager` \| `staff` |

Unique: `(shop_id, user_id)`

### 3.4 `brands`

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| name / name_my | text | |
| slug | text unique | |
| logo_url | text nullable | |
| status | text | `active` \| `archived` |

### 3.5 `categories`

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| parent_id | uuid FK nullable | skincare > sunscreen |
| name / name_my | text | |
| slug | text unique | |
| sort_order | integer | |

### 3.6 `global_products`

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| brand_id | uuid FK → brands | |
| category_id | uuid FK → categories | |
| name / name_my | text | |
| slug | text unique | |
| description_my / description_en | text nullable | |
| how_to_use_my | text nullable | |
| warnings_my | text nullable | |
| status | text | `draft` \| `pending` \| `approved` \| `rejected` \| `archived` |
| created_by | uuid FK → users | |
| approved_by | uuid FK nullable | |
| approved_at | timestamptz nullable | |

Public က `approved` product ပဲ မြင်ရမယ်။

### 3.7 `global_product_variants`

Shade/size တစ်ခုချင်းစီ။

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| product_id | uuid FK → global_products | |
| variant_name | text | 50ml / Shade 21 / Rose Pink |
| shade_code | text nullable | |
| size_value | numeric nullable | |
| size_unit | text nullable | ml / g |
| barcode | text unique nullable | Duplicate စစ်ဖို့ အဓိက |
| image_url | text nullable | |
| status | text | `active` \| `archived` |

### 3.8 `ingredients` + `product_ingredients`

`ingredients`:
- `id`, `inci_name` unique, `common_name_my`, `common_name_en`
- `function_note_my`
- `warning_tags text[]` — fragrance, alcohol, retinoid စသည်

`product_ingredients`:
- `product_id`, `ingredient_id`, `position`, `is_key_ingredient`
- PK: `(product_id, ingredient_id)`

### 3.9 Taxonomy (သတ်မှတ်စာရင်း)

Free text မဟုတ်ဘူး။ Seed data အဖြစ် အရင် ထည့်မယ်။

- `skin_types`: dry, oily, combination, sensitive, normal
- `concerns`: acne, dark_spot, dryness, oil_control,
  anti_aging, dullness, redness, pores
- `product_tags`: fragrance_free, alcohol_free, vegan,
  spf, waterproof, non_comedogenic

Join tables:
- `product_skin_types (product_id, skin_type_id)`
- `product_concerns (product_id, concern_id)`
- `product_tag_map (product_id, tag_id)`

### 3.10 `shop_listings` — အဓိက table

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| shop_id | uuid FK → shops | |
| variant_id | uuid FK → global_product_variants | |
| price_mmk | integer | ဆိုင်ကိုယ်ပိုင် ဈေး၊ `> 0` |
| compare_at_price_mmk | integer nullable | မူရင်းဈေး၊ `>= price_mmk` |
| stock_qty | integer | `>= 0` |
| shop_sku | text nullable | |
| is_active | boolean | |
| created_at / updated_at | timestamptz | |

Constraints:
- Unique: `(shop_id, variant_id)` — ဆိုင်တစ်ဆိုင်က variant တစ်ခုကို
  listing နှစ်ခု မလုပ်ရ
- Check: `price_mmk > 0`
- Check: `stock_qty >= 0`
- Check: `compare_at_price_mmk IS NULL OR compare_at_price_mmk >= price_mmk`

### 3.11 `product_proposals`

Global DB မှာ မရှိတဲ့ product ကို ဆိုင်က တင်တာ။

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| shop_id | uuid FK | တင်တဲ့ဆိုင် |
| submitted_by | uuid FK → users | |
| proposed_data | jsonb | brand/name/variant/ingredient စသည် |
| barcode | text nullable | Duplicate အရင် စစ်ဖို့ |
| status | text | `pending` \| `approved` \| `rejected` \| `duplicate` |
| reviewed_by | uuid FK nullable | |
| review_note_my | text nullable | |
| resulting_product_id | uuid FK nullable | Approve ဖြစ်ရင် global product |

### 3.12 `search_synonyms`

| Column | Type | Note |
|---|---|---|
| term | text | နေကာ |
| normalized_term | text | sunscreen |
| language | text | my / en |

Seed ဥပမာ:
- နေကာ / sun cream → sunscreen
- မျက်နှာသစ် / facial foam → cleanser
- အစိုဓာတ် → moisturizer
- နှုတ်ခမ်းနီ → lipstick

### 3.13 `ai_usage_logs`

| Column | Type | Note |
|---|---|---|
| id | uuid PK | |
| shop_id | uuid FK nullable | |
| user_id | uuid FK nullable | |
| purpose | text | recommendation / product_copy / support |
| model | text | `deepseek-flash` |
| input_tokens / output_tokens / cached_tokens | integer | |
| estimated_cost_usd | numeric(12,6) | |
| cache_hit | boolean | |
| latency_ms | integer nullable | |
| status | text | success / error / timeout / budget_blocked |

Prompt အပြည့်အစုံ၊ customer personal data မသိမ်းဘူး။

### 3.14 `ai_response_cache`

| Column | Type | Note |
|---|---|---|
| cache_key | text PK | Hash |
| response_json | jsonb | AI ရွေးထားတဲ့ product_id + ရှင်းလင်းချက် |
| candidate_version | text | ဈေး/stock ပြောင်းရင် မသုံးရ |
| expires_at | timestamptz | |

Cache ထဲက ဈေးကို မယုံဘူး။ ပြတဲ့အခါ DB က ဈေး/stock ပြန်ယူမယ်။

### 3.15 `audit_logs`

- `id`, `actor_user_id`, `shop_id` nullable
- `action`, `entity_type`, `entity_id`
- `before_json`, `after_json`, `created_at`
- ဈေး/stock/role/product approval ပြောင်းတာတွေ မှတ်မယ်

### Phase 2 tables (အခု migration မှာ မပါ)

- `customer_profiles`, `orders`, `order_items`, `payments`
- Order scope ဆုံးဖြတ်ပြီးမှ သီးသန့် schema ရေးမယ်

## 4. ER diagram

```mermaid
erDiagram
    users ||--o{ shop_members : joins
    shops ||--o{ shop_members : has
    brands ||--o{ global_products : makes
    categories ||--o{ global_products : groups
    global_products ||--o{ global_product_variants : has
    global_products ||--o{ product_ingredients : contains
    ingredients ||--o{ product_ingredients : in
    global_product_variants ||--o{ shop_listings : listed_as
    shops ||--o{ shop_listings : sells
    shops ||--o{ product_proposals : submits
    shops ||--o{ ai_usage_logs : uses
```

## 5. Indexes (draft)

```text
global_products(status, category_id)
global_products(status, brand_id)
global_products USING gin (name gin_trgm_ops)
brands USING gin (name gin_trgm_ops)
global_product_variants(barcode)              -- unique, nullable
global_product_variants(product_id, status)
shop_listings(shop_id, is_active)
shop_listings(variant_id, is_active, price_mmk)
shop_members(user_id)
product_proposals(status, created_at)
ai_usage_logs(shop_id, created_at)
ai_usage_logs(user_id, created_at)
audit_logs(shop_id, created_at)
```

Extension လိုအပ်ချက်:
- `pgcrypto` — `gen_random_uuid()`
- `pg_trgm` — စာလုံးပေါင်း အနည်းငယ် မှားတဲ့ search
- Neon မှာ extension ဖွင့်လို့ ရမရ implementation မစခင် စစ်ရမယ်

## 6. Row Level Security (draft)

Backend authorization က အဓိက။ RLS က ဒုတိယ အကာအကွယ်။

စည်းမျဉ်း:
- App က DB owner role နဲ့ မဆက်ရ။ သီးသန့် app role သုံးမယ်။
- Shop data table တွေမှာ `FORCE ROW LEVEL SECURITY` စမ်းမယ်။
- Transaction တိုင်းမှာ `SET LOCAL app.shop_id` သတ်မှတ်မယ်။
  Pooled connection မှာ session state အားကိုးလို့ မရလို့
  `SET LOCAL` (transaction အတွင်းပဲ) သုံးရမယ်။
- Platform admin context ကိုလည်း transaction အတွင်းပဲ သတ်မှတ်မယ်။

Policy အကျဉ်း:

| Table | Public read | Shop write | Admin |
|---|---|---|---|
| global_products | approved ပဲ | မရ (proposal ပဲ တင်ရ) | အကုန် |
| global_product_variants | approved product ရဲ့ active ပဲ | မရ | အကုန် |
| shops | active ပဲ | ကိုယ့်ဆိုင်ပဲ | အကုန် |
| shop_listings | active ပဲ | ကိုယ့် shop_id ပဲ | အကုန် |
| shop_members | မရ | ကိုယ့်ဆိုင်ပဲ | အကုန် |
| product_proposals | မရ | ကိုယ့်ဆိုင် တင်တာပဲ | အကုန် |
| ai_usage_logs | မရ | ကိုယ့်ဆိုင်ဟာ ကြည့်ရုံ | အကုန် |
| audit_logs | မရ | မရ | ကြည့်ရုံ |

⚠️ RLS + Neon pooled connection ကို တကယ် စမ်းသပ်ပြီးမှ
အတည်ပြုရမယ်။ စမ်းလို့ မရရင် backend authorization ကို
အဓိက ထားပြီး RLS ကို နောက်မှ ထည့်မယ်။

## 7. အဓိက query တွေ

### 7.1 Product တစ်ခုရဲ့ ဆိုင်ဈေးများ

```sql
SELECT s.name AS shop_name,
       l.price_mmk,
       l.compare_at_price_mmk,
       l.stock_qty
FROM shop_listings l
JOIN shops s ON s.id = l.shop_id
WHERE l.variant_id = :variant_id
  AND l.is_active = true
  AND s.status = 'active'
ORDER BY l.price_mmk ASC;
```

### 7.2 Recommendation candidate (AI မပါ)

```sql
-- Filter: category + skin type + budget + stock
-- Exclude: မတည့်တဲ့ ingredient ပါတဲ့ product
-- Score: skin type ကိုက် + concern ကိုက် + ဈေး
-- Result: top 10 candidate ပဲ DeepSeek ကို ပို့မယ်
```

အသေးစိတ် scoring formula ကို Phase 3 မှာ သီးသန့် စစ်မယ်။

### 7.3 ဆိုင်က listing ထည့်တာ

```text
1. Global variant ရှိမရှိ စစ် (approved product ဖြစ်ရမယ်)
2. (shop_id, variant_id) duplicate ရှိမရှိ စစ်
3. price_mmk > 0 စစ်
4. shop_listings ထဲ ထည့်
5. audit_logs ရေး
```

## 8. Seed data (Phase 1)

အစမှာ ထည့်ထားမယ့်ဟာ:
- Categories: skincare, makeup, haircare, bodycare, fragrance
  + subcategory များ
- Skin types ၅ မျိုး
- Concerns ၈ မျိုး
- Product tags
- Burmese search synonyms အခြေခံ စာရင်း
- Sample brand/product အနည်းငယ် (test အတွက်ပဲ၊
  အစစ် data မဟုတ်ကြောင်း မှတ်ထားမယ်)

## 9. Migration အစီအစဉ် (approve ဖြစ်မှ)

```text
0001 extensions + users + shops + shop_members
0002 brands + categories + global_products + variants
0003 ingredients + taxonomy + join tables
0004 shop_listings + product_proposals
0005 search_synonyms + ai tables + audit_logs
0006 indexes + RLS policies
seed taxonomy + synonyms
```

- Migration ကို Neon **direct connection** နဲ့ run မယ်။
- App က **pooled connection** သုံးမယ်။
- Migration တိုင်းမှာ downgrade / rollback စဉ်းစားထားရမယ်။

## 10. Schema review မှာ ဆုံးဖြတ်ရန်

1. `users` ကို auth provider နဲ့ ခွဲထားတဲ့ ပုံစံ ဟုတ်မဟုတ်
2. AI daily limit default တန်ဖိုး
3. Order/payment table ကို Phase 2 မှာပဲ ထားတာ ဟုတ်မဟုတ်
4. Sample seed product ထည့်တာ လိုမလို

---

**Next step:** Bernard က ဒီ schema draft ကို review လုပ်ပါ။
Approve ဖြစ်ရင် Phase 1 implementation
(Python project setup + migration) ကို သီးသန့် ခွင့်ပြုချက် တောင်းပါမယ်။
