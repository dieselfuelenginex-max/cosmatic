# COSMATIC Database Architecture v1.0 — Review

> **Status:** PROPOSED — stack confirmed by Bernard on 2026-12-12,
> DB architecture itself still pending owner approval  
> **Date received:** 2026-12-12  
> **Implementation:** NOT authorized  
> **PRD:** COSMATIC Phase 1 PRD v0.7 ကို ဒီ workspace / memory ထဲမှာ
> မတွေ့ရသေးပါ။ PRD file ရမှ အပြည့်အစုံ တိုက်စစ်နိုင်မယ်။

## 1. အကျဉ်းချုပ်

ဒီ v1.0 proposal က Database ကို domain ၁၃ ခု ခွဲပြီး
SaaS ကနေ Global Marketplace အထိ တိုးချဲ့နိုင်အောင်
design လုပ်ထားတာ ဖြစ်တယ်။

ဒါပေမဲ့ အရင် Bernard approve လုပ်ထားတဲ့
Architecture v0.1 နဲ့ အရေးကြီး ကွာခြားချက် ရှိတယ်။
ဒါကြောင့် approved document ကို မဖျက်ဘဲ
proposal အဖြစ် သီးသန့် မှတ်ထားတယ်။

## 2. Conflict register — အရင် approved v0.1 နဲ့ ကွာတာ

| အချက် | Approved v0.1 (2026-12-12) | COSMATIC v1.0 proposal |
|---|---|---|
| Project name | Cosmetic Shop Platform (working name) | COSMATIC |
| Backend | Python + FastAPI (proposed) | Node.js + Express, JavaScript ESM |
| ORM / migration | SQLAlchemy + Alembic | Drizzle ORM + Drizzle Kit |
| Validation | Pydantic | Zod |
| Auth | Decision pending | Firebase Auth |
| File storage | Decision pending | Cloudflare R2 |
| DeepSeek | Runtime recommendation AI (`deepseek-flash`) | Development assistance ပဲ၊ runtime AI မဟုတ် |
| AI recommendation | MVP ထဲ ပါတယ် | မပါတော့ဘူး |
| Scope | Catalog + listing + search + recommendation အရင်၊ order Phase 2 | Order/payment/subscription/finance အထိ domain ပါတယ် |
| Currency | MMK integer | Shop တစ်ခု currency တစ်မျိုး၊ ISO-4217 minor units |
| Inventory | `shop_listings.stock_qty` | Ledger: balances + movements |
| Product | Global catalog + shop listing | Central catalog + shop custom product |

**ဆုံးဖြတ်ပြီး (2026-12-12):** Bernard က COSMATIC v1.0 stack ကို
အတည်ယူခဲ့တယ်။ Python v0.1 document တွေကို superseded
အဖြစ် မှတ်ထားပြီးပြီ (`docs/COSMATIC-BASELINE.md` ကြည့်ပါ)။

## 3. v1.0 ရဲ့ အားသာချက်များ

- Domain ခွဲတာ ရှင်းတယ် (AUTH/TEN/CAT/SCAT/PRICE/INV/ORD/PAY/...)
- Central catalog + shop custom product ပုံစံ ကောင်းတယ်
- ဈေးကို minor units integer နဲ့ သိမ်းတာ မှန်တယ်
- `price_history` ပါတာ ကောင်းတယ်
- Inventory ledger (movements + balances) က stock_qty တစ်ခုတည်းထက်
  ပိုယုံကြည်ရတယ်
- Order price snapshot စည်းမျဉ်း မှန်တယ်
- Payment ကို recorded-only ထားတာ MVP အတွက် သင့်တော်တယ်
- Subscription ကို manual billing နဲ့ စတာ လက်တွေ့ကျတယ်
- Audit append-only စည်းမျဉ်း ကောင်းတယ်
- RLS + application scope + composite FK သုံးထပ် ကာကွယ်တာ ကောင်းတယ်
- `idempotency_keys` ပါတာ ကောင်းတယ်
- PostgreSQL schema ၁၃ ခု မခွဲဘဲ `public` တစ်ခုတည်း သုံးတာ
  MVP အတွက် မှန်တယ်

## 4. မရှင်းသေးတဲ့ အချက်များ / ပြင်ရမည့်အချက်များ

### 4.1 Shop custom product model
`shop_products` က central product ကို ချိတ်တာလား၊
custom product ကိုယ်တိုင် သိမ်းတာလား မရှင်းသေးဘူး။

အကြံပြုချက် — တစ်ခုရွေးရမယ်:
- Option A: `shop_products.central_product_id` nullable +
  custom fields၊ XOR constraint နဲ့ တစ်ခုပဲ ရှိရမယ်
- Option B: `custom_products` table သီးသန့် + unified view

Variant လည်း အတူတူပဲ: central variant လား၊ custom variant လား
ရှင်းရမယ်။

### 4.2 Central product ပြင်ရင် shop data ဘယ်လို ပြောင်းမလဲ
Proposal ကိုယ်တိုင်က ဒါကို open question အဖြစ် ထားထားတယ်။

ဆုံးဖြတ်ရမှာ:
- Product name/description ပြင်ရင် shop listing မှာ တန်းပြောင်းမလား
- Shop က ကိုယ်ပိုင် display name / description override လုပ်နိုင်မလား
- Central product archive လုပ်ရင် shop listing ဘာဖြစ်မလဲ
- Ingredient/allergy အချက်အလက် ပြင်ရင် customer ကို သတိပေးရမလား

အကြံပြုချက်: central data က live link၊ shop override field သီးသန့်၊
order မှာတော့ snapshot။ Archive လုပ်ရင် listing အသစ် မလုပ်ရ၊
ရှိပြီးသား listing ကို inactive လုပ်ဖို့ shop ကို အကြောင်းကြား။

### 4.3 Currency / money
- Amount ကို `integer` မဟုတ်ဘဲ `bigint` သုံးသင့်တယ်
  (minor units နဲ့ဆို ကိန်းကြီးနိုင်တယ်)
- `currencies` table မှာ ISO code + exponent ထားရမယ်
  (MMK exponent 0၊ USD/THB exponent 2)
- Shop currency ပြောင်းခွင့် ရှိမရှိ သတ်မှတ်ရမယ်
  (ပြောင်းရင် price/order history ရှုပ်နိုင်တယ်)
- Price မှာ `valid_from` / `valid_to` ပါသင့်တယ်
- Discount / tax ပါမပါ PRD နဲ့ တိုက်ရမယ်

### 4.4 Inventory ledger
- Balance နဲ့ movements ကိုက်ညီဖို့ transaction တစ်ခုတည်း ဖြစ်ရမယ်
- Negative stock ခွင့်ပြုမပြု သတ်မှတ်ရမယ်
- Order အတွက် stock reservation ပါမပါ
- Movement ကို ပြင်မရဘူး — မှားရင် reversal movement အသစ် ထည့်ရမယ်
- Movement တိုင်းမှာ reason + actor + reference (order/purchase) ပါရမယ်
- နောင်မှာ branch/location များလာရင် `location_id` လိုနိုင်တယ်

### 4.5 Orders / payments
- `order_items` က shop ရဲ့ product ကိုပဲ ချိတ်မိအောင်
  composite FK `(shop_id, shop_product_variant_id)` လိုတယ်
- Order total ကို item snapshot ကနေ ပြန်တွက်လို့ ရရမယ်
- Order status history table သီးသန့် လိုနိုင်တယ်
- `payment_allocations` စုစုပေါင်းက order total ထက် မကျော်ရ
- Refund ကို payment အသစ်အဖြစ် မှတ်မလား သတ်မှတ်ရမယ်
- Customer က shop အလိုက် သီးသန့်လား၊ platform တစ်ခုလုံး တစ်ခုတည်းလား
  မရှင်းသေးဘူး — marketplace သွားမယ်ဆိုရင် အရေးကြီးတယ်

### 4.6 RLS / tenant security
- Firebase UID ကို တိုက်ရိုက် မယုံတာ မှန်တယ်။
  `user_identities` ကနေ internal user → shop membership စစ်ရမယ်
- App DB role က RLS bypass မလုပ်နိုင်ရဘူး၊
  table owner role နဲ့ app မဆက်ရ
- Neon pooled connection မှာ `SET LOCAL app.shop_id` ကို
  transaction အတွင်း သုံးပြီး တကယ် စမ်းရမယ်
- Platform admin bypass ကို ဘယ်လို ထိန်းမလဲ သတ်မှတ်ရမယ်
- Drizzle transaction context ထဲမှာ shop_id ပါအောင်
  helper တစ်ခု သတ်မှတ်ရမယ်

### 4.7 Catalog taxonomy
- `categories` + `subcategories` ခွဲမယ့်အစား
  `categories.parent_id` tree တစ်ခုတည်းက ပိုရိုးရှင်းတယ်
- Skin type / concern / allergy tag taxonomy မပါသေးဘူး။
  Runtime AI မသုံးတော့ရင်တောင် filter/search အတွက် လိုတယ်
- Product image ကို R2 မှာ ထားရင် image table / key စည်းမျဉ်း လိုတယ်
- Barcode unique စည်းမျဉ်း မပါသေးဘူး (duplicate စစ်ဖို့ လိုတယ်)

### 4.8 Subscription / finance
- Plan ပြောင်းရင် ရှိပြီးသား subscription ဈေး ပြောင်းမပြောင်း
  (plan versioning လိုတယ်)
- Entitlement (shop member အရေအတွက်၊ product အရေအတွက် limit)
  ကို ဘယ်မှာ သိမ်းမလဲ
- Invoice number စည်းမျဉ်း
- `financial_transactions` က accounting အပြည့်မဟုတ်ရင်
  scope ကို ရှင်းရှင်း ကန့်သတ်ရမယ်၊ မဟုတ်ရင် နောင်မှာ ရှုပ်မယ်

### 4.9 Audit / idempotency
- Append-only ကို DB permission နဲ့ တကယ် ကာကွယ်ရမယ်
  (app role ကို UPDATE/DELETE permission မပေးရ)
- `idempotency_keys` scope: `(shop_id, endpoint, key)` +
  expiry + request hash သတ်မှတ်ရမယ်

### 4.10 Scope အရွယ်အစား
Domain ၁၃ ခု၊ table ၃၀ ကျော်က MVP အတွက် ကြီးတယ်။
DB-01 ကနေ DB-09 အဆင့်ခွဲထားတာက ကောင်းပေမဲ့
PRD v0.7 က MVP scope ကို ဘယ်လောက် သတ်မှတ်ထားလဲ
မသိရသေးလို့ table အားလုံး လိုမလို မပြောနိုင်သေးဘူး။

## 5. Marketplace အထိ တိုးချဲ့ဖို့ နောင်လိုမယ့်အရာ

အခု မဆောက်ရသေးပေမဲ့ design က ပိတ်မသွားအောင်
သတိထားရမှာ:
- Marketplace order မှာ seller shop + commission + settlement
- Multi-currency order + exchange rate snapshot
- Shipping / delivery
- Platform-level customer identity
- Review / rating

ဒါတွေကို အခု table မဆောက်ဘဲ၊
`shop_id` + currency + snapshot စည်းမျဉ်းတွေနဲ့
လမ်းဖွင့်ထားရုံပဲ လုပ်သင့်တယ်။

## 6. အကြံပြုတဲ့ နောက်အဆင့်

```text
1. ✅ Stack ဆုံးဖြတ်ချက် — COSMATIC v1.0 stack အတည် (2026-12-12)
2. PRD v0.7 file ကို ရယူပြီး တိုက်စစ်
3. Database ERD finalization
4. Complete database dictionary
5. Security & RLS design review
6. Migration plan
7. Owner approval
8. Implementation authorization (သီးသန့်)
```

PRD approve မဖြစ်ခင် implementation မစရပါ။
Stack ရွေးချယ်မှုက PRD approval / implementation
authorization မဟုတ်ပါ။
