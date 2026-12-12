# COSMATIC DB Architecture v1.0 — PRD Reconciliation

> **Date:** 2026-12-12  
> **Source file:** `COSMATIC-DATABASE-ARCHITECTURE-v1.0.md`
> (842 lines, Bernard upload လုပ်ထားတာ)  
> **PRD:** `COSMATIC-PHASE-1-PRD.md` DRAFT v1.0 — Owner Review Pending  
> **DB Architecture status:** PROPOSED — Owner Review Pending  
> **Implementation:** NOT authorized

## 1. အကျဉ်းချုပ်

Upload လုပ်ထားတဲ့ DB Architecture v1.0 က
PRD DRAFT v1.0 နဲ့ အဓိကအချက်တွေ ကိုက်ညီတယ်။

Stack, domain ၁၃ ခု, tenant security, money စည်းမျဉ်း,
inventory ledger, order snapshot, recorded payment,
manual subscription, audit append-only အားလုံး ကိုက်တယ်။

ဒါပေမဲ့ PRD ကိုယ်တိုင်က approve မဖြစ်သေးလို့
DB Architecture ကိုလည်း final approve လုပ်လို့ မရသေးဘူး။
Open decisions OD-01..OD-13 က schema ကို block လုပ်ထားဆဲ ဖြစ်တယ်။

## 2. ကိုက်ညီတဲ့ အချက်များ

- Neon PostgreSQL + Drizzle + Node/Express ESM + Zod
  + Firebase Auth + Cloudflare R2 + Vitest
- DeepSeek က development assistance သာ၊ runtime AI မဟုတ်
- `public` schema တစ်ခုတည်း၊ code မှာ domain ခွဲ
- Central catalog နဲ့ shop catalog သီးခြား
- Shop-owned table တိုင်းမှာ `shop_id`
- RLS + application authorization + composite FK
- Transaction-local tenant context (`SET LOCAL`)
- Money: `bigint` minor units + currency exponent metadata
- Inventory: immutable movements + transactional balance
- Order: product/variant/price snapshot + status history
- Payment: recorded-only + allocation limit ကို transaction နဲ့ စစ်
- Subscription: manual billing၊ plan ဈေး မတီထွင်ထား
- Audit: append-only၊ DB permission နဲ့ပါ ကာကွယ်
- Idempotency: scope + key unique
- DB-01..DB-09 delivery plan နဲ့ acceptance gates

## 3. ကောင်းတဲ့ အသေးစိတ် ဆုံးဖြတ်ချက်များ

- `user_identities` မှာ unique (`provider`, `provider_uid`)
- Shop member role က OWNER / MANAGER ပဲ၊
  STAFF/VIEWER ကို scope change မရှိဘဲ မထည့်ရ
- Shop product central/custom XOR check constraint
- Composite FK (`shop_id`, `shop_product_id`) ပုံစံ
- Price change + history ကို transaction တစ်ခုတည်း
- Payment allocation sum ကို row CHECK နဲ့ မရလို့
  transactional enforcement လိုတာ မှန်မှန်ကန်ကန် ဖော်ပြထားတယ်
- DB role ခွဲထားတာ: migrator / app / audit writer / admin path
- Neon owner role ကို app runtime မှာ မသုံးရ
- Backup guarantee ကို Neon plan စစ်ပြီးမှ ပြောရမယ် ဆိုတဲ့ သတိပေးချက်

## 4. Gap / ပြင်ဆင်ရန် အချက်များ

### G-01: Burmese localization field မပါသေး
PRD က Burmese-first ဖြစ်ပေမဲ့ catalog table တွေမှာ
`name_my` / `description_my` စတဲ့ field မပါသေးဘူး။
Category/brand/product/ingredient အတွက်
localization ပုံစံ ဆုံးဖြတ်ရမယ်။

### G-02: Product image model မရှင်းသေး
R2 မှာ ပုံထားမယ်၊ PostgreSQL မှာ object key သိမ်းမယ်
လို့ ပါပေမဲ့ product/variant table မှာ image column
မပါသေးဘူး။ Image table သီးသန့် လိုမလို ဆုံးဖြတ်ရမယ်။

### G-03: Search / filter design မပါသေး
Product search အတွက် index (trigram / full-text) နဲ့
skin type / concern taxonomy မပါသေးဘူး။
PRD မှာလည်း search requirement အတိအကျ မပါလို့
PRD review မှာ အရင် ဆုံးဖြတ်ရမယ်။

### G-04: Pricing model နှစ်ထပ် ဖြစ်နိုင်တယ်
`product_prices` effective period နဲ့ `price_history`
နှစ်ခုလုံး ထားရင် ရှုပ်နိုင်တယ်။
Future-dated price မလိုရင် current price + history ပဲ
ထားတာ ပိုရိုးရှင်းတယ်။

### G-05: Subscription active uniqueness
Shop တစ်ခုမှာ active subscription တစ်ခု ပဲ ရှိရမယ်
ဆိုရင် partial unique index လိုတယ်။
Invoice number unique scope လည်း သတ်မှတ်ရမယ်။

### G-06: Order number generation
`order_number` unique within shop ဖြစ်ပေမဲ့
concurrent request မှာ နံပါတ် မထပ်အောင်
generation ပုံစံ သတ်မှတ်ရမယ်။

### G-07: Discount / tax / rounding
Order မှာ discount field ပါပေမဲ့ discount စည်းမျဉ်း၊
tax ပါမပါ၊ rounding ပုံစံ မသတ်မှတ်ရသေးဘူး။

### G-08: Financial category scope
`financial_categories.shop_id` nullable ဆိုရင်
platform default နဲ့ shop custom ရောသွားပြီး
RLS policy ရှုပ်နိုင်တယ်။ Scope ရှင်းရမယ်။

### G-09: Data retention / erasure
Customer personal data, audit payload, idempotency
response_body retention ကာလ မသတ်မှတ်ရသေးဘူး။

### G-10: Barcode / SKU uniqueness scope
Central variant barcode unique လား၊ shop SKU
unique scope က shop အတွင်းပဲလား ဆုံးဖြတ်ရမယ်။

## 5. PRD ဘက်က ပြင်ရန် အချက်

DB Architecture ကို ဖတ်ပြီး PRD မှာ ဖြည့်သင့်တာ:

- Product search/filter requirement ပါမပါ
- Burmese localization requirement အတိအကျ
- Product image requirement
- Discount/tax စည်းမျဉ်း
- Order status နဲ့ stock deduction အချိန် (OD-08)

ဒါတွေကို PRD approve မလုပ်ခင် ထည့်သွင်း စဉ်းစားသင့်တယ်။

## 6. နောက်အဆင့် အစီအစဉ်

```text
1. PRD DRAFT v1.0 owner review + approval
2. OD-01..OD-09 (schema ကို block လုပ်တဲ့ ဆုံးဖြတ်ချက်များ)
3. DATABASE-ERD.md
4. DATABASE-DICTIONARY.md
5. DATABASE-SECURITY.md
6. DATABASE-MIGRATION-PLAN.md
7. DATABASE-REVIEW-REPORT.md
8. Owner approval
9. Implementation authorization (သီးသန့်)
```

အဆင့် ၁ မပြီးခင် ERD/dictionary ကို final မလုပ်ရ။
Implementation မစရ။
