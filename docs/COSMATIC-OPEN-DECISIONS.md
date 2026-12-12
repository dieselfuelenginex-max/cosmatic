# COSMATIC — Open Decisions Package

> **Date:** 2026-12-12  
> **PRD:** Phase 1 PRD v1.0 — APPROVED by Bernard on 2026-12-12  
> **Status:** Group A APPROVED by Bernard on 2026-12-12 —
> OD-01, OD-02, OD-03, OD-04, OD-05, OD-07, OD-08, OD-09, OD-13
> အကြံပြုချက်အတိုင်း အတည်။ Group B (OD-06, OD-10, OD-11, OD-12)
> ဆုံးဖြတ်ရန် ကျန်သေး။  
> **Implementation:** NOT authorized

## အကျဉ်းချုပ်

Open decisions ၁၃ ခုကို နှစ်စု ခွဲထားတယ်:

- **Group A (OD-01..05, 07..09, 13)** — schema ကို block လုပ်တယ်။
  အကြံပြုချက် အဆင်သင့် ရှိတယ်။ တစ်စုလုံး approve လုပ်နိုင်တယ်။
- **Group B (OD-06, 10, 11, 12)** — Bernard ရဲ့ စီးပွားရေး /
  operation ဆုံးဖြတ်ချက် လိုတယ်။ တန်ဖိုး မတီထွင်ထားဘူး။

---

## Group A — APPROVED (2026-12-12)

### OD-01 Shop custom product model
**အကြံပြုချက်:** `shop_products` တစ်ခုတည်းမှာ central link
ဒါမှမဟုတ် custom fields — XOR check constraint နဲ့
တစ်ခုပဲ ရှိရမယ်။ Variant လည်း parent type နဲ့ ကိုက်ရမယ်။

အကြောင်းရင်း: table နည်းတယ်၊ order/inventory က
shop variant တစ်ခုတည်းကို ချိတ်ရုံပဲ။

### OD-02 Central product update propagation
**အကြံပြုချက်:**
- Central data က live link — ပြင်ရင် shop listing မှာ တန်းပြောင်းမယ်
- Shop override က display name / description ပဲ ခွင့်ပြုမယ်
- Central product archive လုပ်ရင် listing အသစ် မလုပ်ရ၊
  ရှိပြီးသား listing ကို inactive လုပ်မယ်
- Order snapshot က လုံးဝ မပြောင်းဘူး

### OD-03 Customer identity scope
**အကြံပြုချက်:** Phase 1 မှာ customer က shop အလိုက် သီးသန့်။
Global customer identity / cross-shop matching မလုပ်သေး။
Marketplace အဆင့်မှာ ပြန်စဉ်းစားမယ်။

### OD-04 Shop currency ပြောင်းခွင့်
**အကြံပြုချက်:** Shop ဆောက်ပြီးရင် currency ပြောင်းလို့ မရရ။
မှားရွေးမိရင် financial activity မရှိသေးခင်
platform admin က audit မှတ်ပြီး ပြင်ပေးနိုင်တယ်။

### OD-05 Negative stock / reservation
**အကြံပြုချက်:** Negative stock မပေး။ Reservation Phase 1 မှာ မပါ။
Stock က order **confirmed** ဖြစ်တဲ့အခါ နှုတ်မယ် (OD-08 နဲ့ ချိတ်)။

### OD-07 Owner အရေအတွက် / Manager limit
**အကြံပြုချက်:** Phase 1 မှာ active OWNER တစ်ယောက်ပဲ။
Manager အရေအတွက်ကို subscription plan limit နဲ့ ထိန်းမယ်
(OD-06 ဆုံးဖြတ်ပြီးမှ)။ Ownership transfer က နောက်အဆင့်။

### OD-08 Order status + stock deduction
**အကြံပြုချက်:**
```text
draft → confirmed → completed
  └──────────────→ cancelled
confirmed → cancelled (stock reversal movement နဲ့ ပြန်ထည့်)
```
- Draft: stock မနှုတ်သေး
- Confirmed: stock နှုတ်တယ် (sale movement)
- Completed: ပစ္စည်း ပေးပြီး
- Payment status က သီးသန့် တွက်တယ်: unpaid / partial / paid

### OD-09 Refund မှတ်ပုံ
**အကြံပြုချက်:** Negative allocation မသုံးဘဲ
`refunds` record သီးသန့် ထားမယ်။ Refund ပမာဏက
ပေးထားပြီးသား ပမာဏထက် မကျော်ရ။ Audit မှတ်ရမယ်။

### OD-13 Financial records scope
**အကြံပြုချက်:** Income/expense register သာ။
Double-entry accounting မဟုတ်။
Order payment ကို financial record ထဲ အလိုအလျောက်
မကူးရ — လိုရင် source reference နဲ့ ရှင်းရှင်း ချိတ်မယ်။

---

## Group B — Bernard ဆုံးဖြတ်ရန်

### OD-06 Subscription plan / limit / ဈေး
Plan နာမည်၊ ဈေး၊ billing period၊ limit
(member, product, order အရေအတွက်) ကို
Bernard က သတ်မှတ်ရမယ်။ တန်ဖိုး မတီထွင်ထားပါ။

### OD-10 Frontend framework
**အကြံပြုချက်:** React + Vite + Tailwind CSS
(JavaScript ESM stack နဲ့ ကိုက်တယ်၊ mobile-first လုပ်လို့ ရတယ်)။
Bernard အတည်ပြုရန် လိုတယ်။

### OD-11 Hosting
Card မရှိတာ ထည့်စဉ်းစားရမယ်။
အရင် Render free tier bandwidth ကုန်ပြီး suspend ဖြစ်ခဲ့ဖူးလို့
hosting ရွေးခင် လက်ရှိ free tier စည်းမျဉ်းတွေကို
အရင် စစ်ဆေးပြီးမှ အကြံပြုမယ်။

### OD-12 Backup retention / RPO / RTO
**အကြံပြုချက် (target အဖြစ်):** RPO 24 နာရီ၊ RTO 4 နာရီ။
Neon plan အစစ်ရဲ့ backup/PITR စွမ်းရည်ကို စစ်ပြီးမှ
အတည်ပြုနိုင်မယ်။

---

## ဆုံးဖြတ်ပြီးရင် နောက်အဆင့်

```text
Group A approve
  → DATABASE-ERD.md
  → DATABASE-DICTIONARY.md
  → DATABASE-SECURITY.md
  → DATABASE-MIGRATION-PLAN.md
  → DATABASE-REVIEW-REPORT.md
  → Owner approval
  → Implementation authorization (သီးသန့်)
```

Group B က ERD ကို မပိတ်ထားဘူး။
ဒါပေမဲ့ implementation မစခင် ဆုံးဖြတ်ရမယ်။
