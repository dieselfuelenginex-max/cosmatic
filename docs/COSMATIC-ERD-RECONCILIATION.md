# COSMATIC ERD — Reconciliation

> **Date:** 2026-12-12  
> **Uploaded ERD:** `COSMATIC-DATABASE-ERD-v1.0-SOURCE.md`
> (813 lines, entity ၃၅ ခု, PROPOSED)  
> **Local ERD draft:** `DATABASE-ERD.md`
> (199 lines, table ၃၇ ခု, DRAFT — owner review pending)  
> **Implementation:** NOT authorized

## 1. အကျဉ်းချုပ်

ERD နှစ်ခုက အဓိက design တူတယ်။
ကွာခြားချက်က အချိန်ကိုက် ဖြစ်တယ်:

- Uploaded ERD က Group A decisions approve မဖြစ်ခင်
  ရေးထားတာ ဖြစ်လို့ OD တွေကို unresolved အဖြစ် ထားတယ်။
- Local ERD draft က Group A approved ဆုံးဖြတ်ချက်တွေကို
  ထည့်သွင်းထားပြီး ဖြစ်တယ်။

အကြံပြုချက်: **Merged ERD** ကို အတည်ယူပါ —
uploaded ERD ရဲ့ အသေးစိတ် attribute တွေကို dictionary မှာ သုံးပြီး
approved ဆုံးဖြတ်ချက်တွေကို local ERD အတိုင်း ထိန်းထားပါ။

## 2. တူညီတဲ့ အချက်များ

- Domain ၁၃ ခု၊ `public` schema တစ်ခုတည်း
- Central catalog platform-owned၊ shop data tenant-owned
- Composite tenant FK စည်းမျဉ်း
- Central/custom XOR model
- Inventory ledger + balance
- Order snapshot + status history
- Recorded payment + allocation
- Manual subscription၊ audit append-only၊ idempotency
- Money minor units + ISO currency

## 3. ကွာခြားချက်များ

| အချက် | Uploaded ERD | Local ERD draft |
|---|---|---|
| Entity အရေအတွက် | ၃၅ | ၃၇ |
| Refunds table | မပါ (OD-09 unresolved) | ပါတယ် (OD-09 approved) |
| Product images | Table မပါ၊ metadata decision ကျန် | `product_images` အကြံပြု |
| Burmese localization | Decision ကျန် | `name_my` field အကြံပြု |
| Pricing | Effective period (`effective_from/to`) | Current price တစ်ခုတည်း + history |
| Owner limit | Unresolved | Active OWNER တစ်ယောက် (approved) |
| Currency change | Unresolved | ပြောင်းမရ (approved) |
| Negative stock | Unresolved | မပေး၊ reservation မပါ (approved) |
| Order status / stock timing | Unresolved | draft→confirmed→completed/cancelled၊ confirmed မှာ stock နှုတ် (approved) |
| Customer scope | Shop-scoped (အကြံပြု) | Shop-scoped (approved) |
| Central update | Unresolved | Live link + limited override (approved) |
| Attribute အသေးစိတ် | Entity တိုင်းမှာ column ပါတယ် | Relationship အဓိက၊ column အသေးစိတ် dictionary မှာ လာမယ် |

## 4. Uploaded ERD က ယူသုံးသင့်တာ

- Entity attribute အသေးစိတ်တွေ (dictionary အတွက် အခြေခံ)
- Domain အလိုက် ERD ခွဲပြထားပုံ
- Cardinality summary
- Tenant-aware FK pattern စာရင်း
- ERD review checklist

## 5. Local ERD က ထိန်းထားသင့်တာ

- Group A approved ဆုံးဖြတ်ချက်အားလုံး
- `refunds` table
- Pricing ရိုးရှင်းမှု (current price + history)
- Partial unique index စည်းမျဉ်းများ
  (active owner တစ်ယောက်၊ active subscription တစ်ခု)

## 6. ဆုံးဖြတ်ရန်

Option A (အကြံပြု): **Merged ERD**
- Local ERD ကို အခြေခံထား
- Uploaded attribute တွေကို DATABASE-DICTIONARY မှာ ထည့်
- `product_images` + localization ကို owner review မှာ ဆုံးဖြတ်

Option B: Uploaded ERD ကို ဒီအတိုင်း အတည်ယူ
- Group A ဆုံးဖြတ်ချက်တွေကို ERD ထဲ ပြန်ထည့်ရမယ်
- Refunds table ထပ်ထည့်ရမယ်

နှစ်ခုလုံးမှာ implementation authorization မပါပါ။
