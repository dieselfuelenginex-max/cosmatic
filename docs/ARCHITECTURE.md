# Cosmetic Shop Platform — Architecture

> ⚠️ **SUPERSEDED (2026-12-12):** Bernard က COSMATIC v1.0 stack
> (Node/Drizzle/Firebase/R2) ကို အတည်ယူလိုက်လို့
> ဒီ Python/FastAPI + DeepSeek runtime architecture က
> အတည်မဟုတ်တော့ပါ။ သမိုင်းမှတ်တမ်းအဖြစ်သာ ထားတယ်။
> အတည်ယူရမှာ: `docs/COSMATIC-BASELINE.md`
>
> **Status:** SUPERSEDED — was APPROVED v0.1 on 2026-12-12  
> **Date:** 2026-12-12  
> **Owner:** Bernard  
> **Working name:** Cosmetic Shop Platform (final name not chosen yet)  
> **Rule:** Architecture approved. Next gate is DB schema review.
> No app code, no GitHub repo, no deploy until Bernard
> explicitly authorizes implementation.

## 1. အကျဉ်းချုပ် (Summary)

Cosmetic ဆိုင်အများကြီး သုံးနိုင်တဲ့ multi-tenant platform ဖြစ်တယ်။

အဓိက အချက် ၃ ချက်:

1. **Global product DB** — product အချက်အလက်ကို တစ်နေရာတည်းမှာ ထားတယ်။
2. **Shop-owned price** — ဆိုင်တိုင်းက global product ကို ယူသုံးပြီး
   ကိုယ်ပိုင် ဈေး၊ discount၊ stock သတ်မှတ်တယ်။
3. **AI လိုမှ သုံး** — search/filter/ဈေး/stock ကို SQL/Python နဲ့ လုပ်တယ်။
   DeepSeek Flash ကို customer နဲ့ လိုက်တဲ့ product ရွေးပြီး
   ရှင်းပြဖို့ လိုတဲ့အခါမှပဲ ခေါ်တယ်။

### ဥပမာ

```text
Global product:
  Brand X Sunscreen SPF50, 50ml
  skin type: dry, sensitive
  concern: sun protection
  ingredients: ...

Shop A listing:  28,000 MMK, stock 12
Shop B listing:  30,500 MMK, stock 3
Shop C listing:  မရောင်းသေး (inactive)
```

Product အချက်အလက်က တစ်ခုတည်း။
ဈေးနဲ့ stock က ဆိုင်အလိုက် သီးသန့်။

## 2. Goals

- Cosmetic ဆိုင်ငယ်တွေ product ထည့်ရတာ လွယ်စေဖို့
- Product တစ်ခုကို ဆိုင်တိုင်း ထပ်ခါထပ်ခါ မထည့်ရစေဖို့
- ဆိုင်တိုင်း ကိုယ်ပိုင် ဈေး သတ်မှတ်နိုင်ဖို့
- Customer က ကိုယ့် skin type / concern / budget နဲ့
  လိုက်တဲ့ cosmetic ကို မေးပြီး ရှာနိုင်ဖို့
- AI cost ကို ထိန်းချုပ်နိုင်ဖို့ — မလိုရင် AI မသုံးဖို့
- Burmese-first, mobile-first ဖြစ်ဖို့

## 3. Non-goals (အစမှာ မလုပ်သေး)

- ဆိုင်တိုင်းအတွက် DB သီးသန့် ခွဲတာ
- Microservices
- AI ကို ဈေး/stock/order ဆုံးဖြတ်ခိုင်းတာ
- AI ကို အရေပြားရောဂါ diagnose လုပ်ခိုင်းတာ
- Global product ကို ဆိုင်တိုင်းက တိုက်ရိုက် ပြင်နိုင်တာ
- Payment auto-confirm လုပ်တာ

## 4. Users and roles

| Role | လုပ်နိုင်တာ |
|---|---|
| Platform admin | Global catalog စီမံ၊ product proposal approve/reject၊ shop စီမံ |
| Shop owner | ကိုယ့်ဆိုင် listing၊ ဈေး၊ stock စီမံ၊ staff ထည့် |
| Shop staff | ခွင့်ပြုထားတဲ့ listing/stock/order အလုပ်တွေ |
| Customer | Product ရှာ၊ ဆိုင်ဈေးကြည့်၊ AI recommendation မေး |
| Guest | Public product/shop ဈေး ကြည့်နိုင် (AI limit ပိုနည်း) |

## 5. Scope

### MVP (Phase 1)

- Shop account နဲ့ shop profile
- Global product catalog (brand, category, product, variant)
- Shop listing: ဈေး၊ discount price၊ stock၊ active/inactive
- Product search + filter
  - category, brand, skin type, concern, budget, ingredient avoid
- ဆိုင်အလိုက် ဈေး နှိုင်းယှဉ်ကြည့်နိုင်
- AI recommendation (DeepSeek Flash, လိုမှသုံး)
- Platform admin catalog approval
- AI usage / cost log

### Phase 2

- Order / reservation
- Manual payment proof + shop approval
- Customer profile (skin type, allergy, favourite)
- Review / rating
- Promotion / coupon
- Sales report

### Phase 3

- Loyalty, delivery integration
- Advanced analytics
- Mobile app (လိုအပ်မှ)

## 6. Technology stack (proposed)

| Layer | Choice | အကြောင်းရင်း |
|---|---|---|
| Backend | Python + FastAPI | Bernard ရွေးထားတဲ့ Python၊ API-first၊ type hints |
| Validation | Pydantic | Request/response schema ရှင်းတယ် |
| ORM | SQLAlchemy 2.x | Postgres နဲ့ ကောင်းကောင်း အလုပ်လုပ်တယ် |
| Migration | Alembic | DB schema version ထိန်းဖို့ |
| Database | Neon Postgres | Bernard ရွေးထားတယ်၊ serverless Postgres |
| Search | Postgres FTS + `pg_trgm` | အစမှာ သီးသန့် search service မလို |
| AI | DeepSeek API, `deepseek-flash` | Bernard ရွေးထားတယ်၊ provider abstraction နောက်မှာ ထားမယ် |
| Frontend | React + Vite (proposed, decision pending) | Mobile-first web၊ Shopora နဲ့ ဆင်တဲ့ stack |
| Image storage | Object storage (decision pending) | Product ပုံတွေ DB ထဲ မထားဖို့ |
| Auth | Decision pending | Backend က role/shop permission အမြဲ စစ်ရမယ် |

### Stack rules

- Backend က Python ပဲ။
- AI provider ကို abstraction နောက်မှာ ထားမယ်။
  Model name ကို code ထဲ hard-code မလုပ်ဘဲ config မှာ ထားမယ်။
- Modular monolith အရင် ဆောက်မယ်။ Microservices မဟုတ်သေး။
- Frontend က DB ကို တိုက်ရိုက် မဆက်ရ။ Backend API ကပဲ သွားရမယ်။
- DeepSeek API key က backend မှာပဲ ထားမယ်။

## 7. System architecture

```mermaid
flowchart TD
    Customer[Customer / Guest] --> Web[Mobile-first Web]
    Shop[Shop owner / Staff] --> Web
    Admin[Platform admin] --> Web
    Web --> API[Python FastAPI Backend]
    API --> Auth[Auth + Role + Shop permission]
    API --> Catalog[Global Catalog Service]
    API --> Listing[Shop Listing Service]
    API --> Search[Search + Filter + Scoring]
    API --> Reco[Recommendation Service]
    Reco --> Router{AI လိုသလား?}
    Router -->|မလို| Search
    Router -->|လို| DeepSeek[DeepSeek Flash API]
    API --> DB[(Neon Postgres)]
    Catalog --> DB
    Listing --> DB
    Search --> DB
    Reco --> DB
    API --> Storage[Image Object Storage]
```

### Module boundaries

```text
backend/
  app/
    main.py
    core/          # config, security, errors
    db/            # SQLAlchemy, session, migrations hook
    modules/
      auth/
      shops/
      catalog/     # global products
      listings/    # shop price + stock
      search/
      recommendation/
      ai/          # DeepSeek provider + budget + cache
      admin/
      audit/
    tests/
```

Module တစ်ခုက တခြား module ရဲ့ table ကို
စည်းမဲ့ တိုက်ရိုက် မပြင်ရ။ Service layer ကပဲ သွားရမယ်။

## 8. Multi-tenancy design

### ဆုံးဖြတ်ချက် (proposed)

- Neon Postgres **တစ်ခု**
- Schema **တစ်ခု** (shared schema)
- Shop data ရှိတဲ့ table တိုင်းမှာ `shop_id`
- Backend authorization + Postgres Row Level Security (RLS)
  နှစ်ထပ် ကာကွယ်မယ်

ဆိုင်တိုင်းအတွက် DB သီးသန့် မခွဲဘူး။
အကြောင်းရင်း: global product မျှသုံးရတာ လွယ်တယ်၊
cost နည်းတယ်၊ migration တစ်ခါပဲ လုပ်ရတယ်။

Neon branch ကို shop အတွက် မသုံးဘူး။
Branch ကို dev / staging / migration test အတွက်ပဲ သုံးမယ်။

### Neon connection

- App request အတွက်: **pooled connection** (`-pooler`)
- Migration / backup အတွက်: **direct connection**
- Connection string ကို secret အဖြစ် ထားမယ်။ Code/Git ထဲ မထည့်ရ။

### RLS သတိပြုရန်

Pooled connection က transaction pooling ဖြစ်လို့
session state ကို အားကိုးလို့ မရဘူး။

ဒါကြောင့် shop context ကို transaction တစ်ခုချင်းစီအတွင်း
`SET LOCAL` နဲ့ သတ်မှတ်ပြီး စစ်ရမယ်။
Implementation မစခင် Neon pooled connection နဲ့
RLS ကို တကယ် စမ်းသပ်ပြီး အတည်ပြုရမယ်။

RLS က အကာအကွယ် တစ်ထပ်ပဲ။
Backend က shop permission ကို အမြဲ စစ်ရမယ်။

## 9. Database design

### 9.1 Global catalog tables

#### `brands`
- `id`, `name`, `name_my`, `slug`, `logo_url`, `status`

#### `categories`
- `id`, `parent_id`, `name`, `name_my`, `slug`, `sort_order`
- ဥပမာ: skincare > sunscreen, makeup > lipstick

#### `global_products`
- `id`
- `brand_id`, `category_id`
- `name`, `name_my`, `slug`
- `description_my`, `description_en`
- `how_to_use_my`
- `warnings_my`
- `status`: `draft | pending | approved | rejected | archived`
- `created_by`, `approved_by`, `created_at`, `updated_at`

#### `global_product_variants`
Product တစ်ခုမှာ shade/size အများကြီး ရှိနိုင်တယ်။

- `id`, `product_id`
- `variant_name` (ဥပမာ: 50ml, Shade 21, Rose Pink)
- `shade_code`, `size_value`, `size_unit`
- `barcode` (unique, ရှိရင်)
- `image_url`
- `status`

#### `ingredients`
- `id`, `inci_name`, `common_name_my`, `common_name_en`
- `function_note_my`
- `warning_tags` (ဥပမာ: fragrance, alcohol, retinoid)

#### `product_ingredients`
- `product_id`, `ingredient_id`, `position`, `is_key_ingredient`

#### Taxonomy join tables
- `product_skin_types` — dry, oily, combination, sensitive, normal
- `product_concerns` — acne, dark spot, dryness, oil control, anti-aging
- `product_tags` — fragrance-free, alcohol-free, vegan, SPF စသည်

Skin type / concern ကို free text မထားဘဲ
သတ်မှတ်ထားတဲ့ စာရင်းကပဲ ရွေးခိုင်းမယ်။
ဒါမှ filter နဲ့ recommendation မှန်မယ်။

### 9.2 Shop tables

#### `shops`
- `id`, `name`, `slug`, `logo_url`
- `phone`, `address_my`, `township`, `city`
- `status`: `pending | active | suspended`
- `ai_daily_request_limit`, `ai_daily_budget_usd`

#### `shop_members`
- `shop_id`, `user_id`, `role`: `owner | manager | staff`
- Unique: `(shop_id, user_id)`

#### `shop_listings` — အဓိက table

ဆိုင်တစ်ဆိုင်က global variant တစ်ခုကို ရောင်းတဲ့ မှတ်တမ်း။

- `id`
- `shop_id`
- `variant_id` → `global_product_variants.id`
- `price_mmk` (integer, ဆိုင်ကိုယ်ပိုင် ဈေး)
- `compare_at_price_mmk` (nullable, မူရင်းဈေး)
- `stock_qty`
- `shop_sku` (nullable)
- `is_active`
- `created_at`, `updated_at`
- Unique: `(shop_id, variant_id)`
- Check: `price_mmk > 0`, `stock_qty >= 0`

စည်းမျဉ်း:
- Global product ကို ဆိုင်က ပြင်လို့ မရဘူး။
- ဆိုင်က ကိုယ့် listing ရဲ့ ဈေး/stock/active ပဲ ပြင်နိုင်တယ်။
- ဈေး ပြောင်းတိုင်း audit log ရေးမယ်။

### 9.3 Product proposal flow

Global DB ထဲမှာ မရှိတဲ့ product ကို ဆိုင်က တွေ့ရင်:

```text
Shop က product proposal တင်
  -> status = pending
  -> Platform admin စစ်
  -> Duplicate စစ် (barcode / brand + name + variant)
  -> Approve ဆိုရင် global catalog ထဲ ဝင်
  -> တခြားဆိုင်တွေလည်း ယူသုံးလို့ ရ
```

- Duplicate product မဖြစ်အောင် admin approval လိုတယ်။
- ဆိုင်က ကိုယ်တိုင် တင်ထားတဲ့ proposal ကို
  approve မဖြစ်ခင် public မပြဘူး။
- Product ပုံ သုံးခွင့် ရှိမရှိ စစ်ရမယ်။

### 9.4 Customer / order tables (Phase 2)

- `customer_profiles` — skin type, concern, allergy ingredient, budget
- `orders`, `order_items`
  - Order item မှာ product name / variant / ဈေး ကို snapshot သိမ်းမယ်။
    နောက်ပိုင်း ဈေး ပြောင်းလည်း order မှတ်တမ်း မပြောင်းရ။
- `payments` — manual proof, shop approval, auto-confirm မလုပ်

### 9.5 AI tables

#### `ai_usage_logs`
- `id`, `shop_id` (nullable), `user_id` (nullable)
- `purpose`: `recommendation | product_copy | support`
- `model`, `input_tokens`, `output_tokens`, `cached_tokens`
- `estimated_cost_usd`
- `cache_hit`, `latency_ms`, `status`
- `created_at`
- Prompt အပြည့်အစုံနဲ့ customer personal data ကို မသိမ်းဘူး။

#### `ai_response_cache`
- `cache_key` (hash)
- `response_json`
- `candidate_version`
- `expires_at`

Cache key ထဲမှာ ပါရမှာ:
skin type + concern + budget range + avoid ingredient +
shop_id (ဈေး/stock ဆိုင်အလိုက် ကွာလို့) + candidate version။
ဈေး/stock ပြောင်းရင် cache အဟောင်း မသုံးရ။

### 9.6 Audit

#### `audit_logs`
- `actor_user_id`, `shop_id`, `action`
- `entity_type`, `entity_id`
- `before_json`, `after_json`, `created_at`
- ဈေးပြောင်း၊ stock ပြောင်း၊ product approve၊ role ပြောင်းတာတွေ မှတ်မယ်။

## 10. Search design (AI မသုံး)

Search ကို Postgres နဲ့ပဲ အရင် လုပ်မယ်။

- Product name / brand / category: full-text search
- စာလုံးပေါင်း အနည်းငယ် မှားတာ: `pg_trgm` similarity
- Burmese synonym dictionary:
  - နေကာ / sunscreen / sun cream
  - မျက်နှာသစ် / cleanser / facial foam
  - အစိုဓာတ် / moisturizer
- Filter: category, brand, skin type, concern, budget,
  avoid ingredient, shop, in-stock only
- Sort: relevance, ဈေးနည်း→များ, ဈေးများ→နည်း

Search အတွက် DeepSeek မခေါ်ဘူး။

## 11. AI recommendation design

### 11.1 AI ခွဲသုံးတဲ့ စည်းမျဉ်း

| Level | အလုပ် | AI သုံးလား |
|---|---|---|
| 0 | Search, filter, ဈေး, stock, order, report | မသုံး — SQL/Python |
| 1 | Skin type / concern / budget / avoid ingredient နဲ့ စစ်၊ score တွက် | မသုံး — rule-based |
| 2 | Candidate ထဲက ရွေးပြီး ဘာကြောင့် လိုက်လဲ ရှင်းပြ | DeepSeek Flash သုံး |

မေးခွန်း ရိုးရိုးဆိုရင် Level 0/1 နဲ့ပဲ ဖြေမယ်။
ဥပမာ: "Sunscreen ဈေး ဘယ်လောက်လဲ" → DB က ဖြေမယ်၊ AI မခေါ်ဘူး။

### 11.2 Recommendation flow

```mermaid
sequenceDiagram
    participant C as Customer
    participant API as FastAPI
    participant DB as Neon Postgres
    participant AI as DeepSeek Flash

    C->>API: အသားခြောက်၊ sensitive၊ 30,000 အောက် sunscreen
    API->>DB: Filter (category, skin type, budget, stock)
    DB-->>API: Candidate product များ
    API->>API: Rule-based score တွက်၊ top 10 ရွေး
    API->>API: Cache စစ်
    alt Cache ရှိ
        API-->>C: Cache အဖြေ + လက်ရှိ ဈေး/stock
    else Cache မရှိ၊ AI လို
        API->>AI: Candidate 10 ခုရဲ့ အချက်အလက်ပဲ ပို့
        AI-->>API: ရွေးထားတဲ့ product_id + ရှင်းလင်းချက် (JSON)
        API->>API: product_id တွေ candidate ထဲက ဟုတ်မဟုတ် စစ်
        API->>DB: ဈေး/stock အသစ်ဆုံး ပြန်ယူ
        API-->>C: Recommendation + ဈေး + stock
    end
```

### 11.3 Deterministic score (AI မပါ)

Candidate ကို အရင် ဒီလို စစ်မယ်:

- မတည့်တဲ့ ingredient ပါရင် ဖယ်မယ် (hard filter)
- Budget ကျော်ရင် ဖယ်မယ် (hard filter)
- Stock မရှိရင် ဖယ်မယ် (ဆိုင်ရွေးထားရင်)
- Skin type ကိုက်ရင် အမှတ်ပေး
- Concern ကိုက်ရင် အမှတ်ပေး
- ဈေး သက်သာရင် အမှတ်အနည်းငယ် ပေး

Score ကို ရှင်းပြလို့ ရရမယ်။ AI က score ကို မပြောင်းရ။

### 11.4 DeepSeek ကို ပို့မယ့်အရာ

ပို့မယ်:
- Customer skin type, concern, budget range
- Avoid ingredient စာရင်း
- Candidate product ၁၀ ခုအထိ:
  product_id, name, brand, category, key ingredient,
  skin type, concern, warning

မပို့ဘူး:
- Customer နာမည်၊ ဖုန်း၊ လိပ်စာ
- Shop ရဲ့ အတွင်းရေး အချက်အလက်
- API key, DB အချက်အလက်

### 11.5 AI output စည်းမျဉ်း

AI က JSON ပဲ ပြန်ရမယ်:

```json
{
  "recommendations": [
    {
      "product_id": "candidate ထဲက id",
      "reason_my": "ဘာကြောင့် လိုက်လဲ မြန်မာလို ရှင်းလင်းချက်",
      "caution_my": "သတိထားရမှာ ရှိရင်"
    }
  ]
}
```

Backend စစ်ဆေးချက်:
- `product_id` က candidate စာရင်းထဲမှာ မရှိရင် ပယ်မယ်။
- AI ပြောတဲ့ ဈေးကို မယုံဘူး။ ဈေး/stock ကို DB က ပြန်ယူမယ်။
- JSON မှားရင် AI အဖြေ မသုံးဘဲ rule-based top 3 ကို ပြမယ်။
- AI timeout / error ဆိုရင် recommendation ကို
  rule-based အဖြေနဲ့ ဆက်ပြမယ်။ App မရပ်ရ။

### 11.6 AI budget control

- ဆိုင်အလိုက် နေ့စဉ် request limit + budget limit
- Customer/guest အလိုက် rate limit
- Cache hit ဆိုရင် AI မခေါ်ဘူး
- Output token limit သတ်မှတ်ထားမယ် (ရှင်းလင်းချက် တိုတိုပဲ)
- Candidate ၁၀ ခုထက် ပို မပို့ဘူး
- AI သုံးတိုင်း `ai_usage_logs` မှာ token + cost မှတ်မယ်
- Budget ကုန်ရင် AI ပိတ်ပြီး rule-based အဖြေပဲ ပြမယ်

### 11.7 Cosmetic safety

- AI က ရောဂါ diagnose မလုပ်ရ။
- Allergy, ကိုယ်ဝန်, ဆေးသောက်နေရတာမျိုး ပါရင်
  ဆရာဝန်/ကျွမ်းကျင်သူကို မေးဖို့ သတိပေးမယ်။
- Product အသစ် သုံးရင် patch test လုပ်ဖို့ သတိပေးမယ်။
- "အသားဖြူမယ် / ဝက်ခြံ ပျောက်မယ်" လို
  အာမခံ စကား AI က မပြောရ။
- Warning tag ရှိတဲ့ ingredient (ဥပမာ retinoid) ပါရင်
  caution အမြဲ ပြမယ်။

## 12. API design (draft)

```text
# Public / customer
GET    /api/v1/products                 # search + filter
GET    /api/v1/products/{id}            # global product + ဆိုင်ဈေးများ
GET    /api/v1/shops/{slug}             # shop profile + listings
POST   /api/v1/recommendations          # AI လိုမှ သုံးတဲ့ recommendation

# Shop
GET    /api/v1/shop/listings
POST   /api/v1/shop/listings            # global variant ကို ဈေးသတ်မှတ် ရောင်း
PATCH  /api/v1/shop/listings/{id}       # ဈေး / stock / active ပြင်
POST   /api/v1/shop/product-proposals   # global DB မှာ မရှိတဲ့ product တင်

# Platform admin
GET    /api/v1/admin/product-proposals
POST   /api/v1/admin/product-proposals/{id}/approve
POST   /api/v1/admin/product-proposals/{id}/reject
GET    /api/v1/admin/ai-usage           # AI cost ကြည့်
```

API စည်းမျဉ်း:
- Shop API က ကိုယ့် `shop_id` data ပဲ မြင်ရ/ပြင်ရမယ်။
- ဈေးကို MMK integer နဲ့ ပို့/သိမ်းမယ်။ Float မသုံးဘူး။
- Error message: Burmese-first, English fallback (decision pending).

## 13. Security

- Password ကို ကိုယ်တိုင် မသိမ်းဘူး (auth provider / hashed only).
- Role + shop membership ကို backend က request တိုင်း စစ်မယ်။
- တခြားဆိုင်ရဲ့ listing ကို ပြင်ဖို့ ကြိုးစားရင် 403/404.
- DeepSeek / Neon credential ကို secret store မှာပဲ ထားမယ်။
- AI prompt ထဲ personal data မထည့်ဘူး။
- Rate limit: login, search, recommendation.
- Audit log: ဈေး၊ stock၊ role၊ product approval.
- Tenant isolation test ကို အရေးကြီးဆုံး test အဖြစ် ထားမယ်။

## 14. AI cost estimate

စစ်ဆေးထားတဲ့ အချက်အလက် (2026-12-12):
- Model ID: `deepseek-flash`
- Off-peak: input $0.15 / output $0.60 per 1M tokens
- Peak: နှစ်ဆ (input $0.30 / output $1.20 per 1M tokens)
- Peak အချိန် (ရင်းမြစ်အရ): Mon–Fri 01:00–04:00 နဲ့ 06:00–10:00 UTC
  = မြန်မာအချိန် 07:30–10:30 နဲ့ 12:30–16:30

ခန့်မှန်း recommendation တစ်ခါ:
input 2,000 tokens + output 400 tokens ဆိုရင်

- Off-peak: (2,000 × 0.15 + 400 × 0.60) / 1,000,000 = **$0.00054**
- Peak: **$0.00108**
- Recommendation 1,000 ခါ: off-peak $0.54 / peak $1.08

ဒါက ခန့်မှန်းချက်ပဲ။ Cache hit, candidate အရေအတွက်,
output အရှည်ပေါ် မူတည်ပြီး ပြောင်းနိုင်တယ်။
Implementation မစခင် DeepSeek official pricing ကို ပြန်စစ်ရမယ်။

## 15. Architecture / coding မှာ DeepSeek Flash သုံးပုံ

Bernard ရဲ့ စည်းမျဉ်း: DeepSeek ကို သေချာ ခွဲဝေ သုံး၊ မလိုရင် မသုံး။

- Task သေးသေးခွဲပြီး ပေးမယ် (module တစ်ခု၊ function တစ်ခု).
- Secret, customer data, DB credential ကို prompt ထဲ မထည့်ဘူး။
- AI ရေးတဲ့ code ကို test မအောင်ဘဲ လက်မခံဘူး။
- Architecture ဆုံးဖြတ်ချက်ကို လူက approve လုပ်ရမယ်။
- ရိုးရိုး CRUD / boilerplate ကို template နဲ့ ရေးမယ်၊ AI မခေါ်ဘူး။
- AI ကို သုံးတိုင်း ဘာအတွက် သုံးလဲ မှတ်ထားမယ်။

## 16. Testing strategy

အရေးကြီးဆုံး test တွေ:

1. **Tenant isolation** — Shop A က Shop B listing ပြင်လို့ မရတာ
2. **Global catalog** — ဆိုင်က global product ပြင်လို့ မရတာ
3. **Price rule** — ဈေး 0 / အနုတ် မရတာ၊ ဆိုင်ဈေး သီးသန့် ဖြစ်တာ
4. **Recommendation grounding** — AI က candidate ပြင်ပ product
   ပြောရင် ပယ်တာ၊ ဈေးကို DB က ယူတာ
5. **AI budget** — limit ကုန်ရင် AI မခေါ်ဘဲ rule-based ပြတာ
6. **AI failure** — DeepSeek down ဖြစ်လည်း search အလုပ်လုပ်တာ
7. **Safety filter** — avoid ingredient ပါတဲ့ product မပြတာ

## 17. Roadmap

| Phase | အလုပ် | Gate |
|---|---|---|
| 0 | ဒီ architecture ကို Bernard review | Owner approval |
| 1 | DB schema + migration + seed data | Schema review |
| 2 | Backend API: catalog, listing, search | Tenant isolation test pass |
| 3 | Recommendation (rule-based အရင်) | Score စစ်ပြီး |
| 4 | DeepSeek Flash ချိတ် + budget + cache | Cost log စစ်ပြီး |
| 5 | Frontend (mobile-first) | ဆိုင်အစစ်နဲ့ စမ်းပြီး |
| 6 | Order / payment (Phase 2 scope) | သီးသန့် approval |

## 18. Open decisions (Bernard ဆုံးဖြတ်ရန်)

1. Project နာမည် အစစ်
2. Frontend: React + Vite ဟုတ်မဟုတ်
3. Auth: ဘယ် provider သုံးမလဲ
4. Image storage: ဘယ်မှာ ထားမလဲ
5. Hosting: backend ကို ဘယ်မှာ တင်မလဲ (card မရှိတာ ထည့်စဉ်းစားရမယ်)
6. AI daily limit: ဆိုင်တစ်ဆိုင်ကို တစ်ရက် ဘယ်နှစ်ခါ / ဘယ်လောက် budget
7. Customer က ဆိုင်ရွေးပြီးမှ recommendation မေးမလား၊
   ဆိုင်မရွေးဘဲ global recommendation အရင် ပြမလား
8. Order/payment ကို MVP ထဲ ထည့်မလား၊ Phase 2 မှာပဲ ထားမလား

## 19. Sources checked

- DeepSeek API docs — model ID `deepseek-flash`:
  https://api-docs.deepseek.com/
- DeepSeek pricing summary checked 2026-12-12
  (official pricing ကို implementation မစခင် ပြန်စစ်ရန်)
- Neon connection pooling docs:
  https://neon.com/docs/connect/connection-pooling

---

**Approval:** Bernard က 2026-12-12 မှာ ဒီ architecture v0.1 ကို
approve လုပ်ပြီးပြီ။

**Next step:** Phase 1 DB schema draft ကို review လုပ်ပါ
(`docs/DB-SCHEMA.md`)။ Schema approve ဖြစ်ပြီး implementation ကို
Bernard က သီးသန့် ခွင့်ပြုမှ code စပါ။
