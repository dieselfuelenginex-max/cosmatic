# COSMATIC — Database Design Review Report

> **Status:** APPROVED v1.0 — Bernard approved the design
> package on 2026-12-12  
> **Date:** 2026-12-12  
> **Implementation:** NOT authorized

## 1. Verdict (အကြံပြု)

**Design package ကို approve လုပ်ဖို့ အဆင်သင့် ဖြစ်တယ်။**

အကြောင်းရင်း:
- PRD ကနေ migration plan အထိ artifact အားလုံး ရှိပြီး
  တစ်ခုချင်း owner approve/adopted ဖြစ်ထားတယ်
- Table ၃၇ ခုက ERD, dictionary, migration stage တွေမှာ ကိုက်တယ်
- Group A ဆုံးဖြတ်ချက်တွေ design ထဲ ထည့်သွင်းပြီးသား

ဒါပေမဲ့ ဒါက **design approval** သာ ဖြစ်တယ်။
Implementation က သီးသန့် explicit authorization လိုသေးတယ်။
Test တစ်ခုမှ run မထားသေးဘူး — design verification သာ။

## 2. Artifact စာရင်းနဲ့ status

| Artifact | Status | ရက်စွဲ |
|---|---|---|
| COSMATIC-BASELINE.md | Authoritative stack/gates | 2026-12-12 |
| COSMATIC-PHASE-1-PRD.md | APPROVED v1.0 | 2026-12-12 |
| COSMATIC-OPEN-DECISIONS.md | Group A APPROVED, Group B ကျန် | 2026-12-12 |
| DATABASE-ERD.md | MERGED v1.0 adopted | 2026-12-12 |
| DATABASE-DICTIONARY.md | APPROVED v1.0 (643 lines, 37 tables) | 2026-12-12 |
| DATABASE-SECURITY.md | APPROVED v1.0 | 2026-12-12 |
| DATABASE-MIGRATION-PLAN.md | APPROVED v1.0 (DB-01..DB-09) | 2026-12-12 |
| DATABASE-REVIEW-REPORT.md | ဒီ document, review pending | 2026-12-12 |

Source/history document များ (အတည်မဟုတ်):
- Uploaded DB Architecture v1.0 + ERD v1.0 source
  (PROPOSED label ထိန်းထား)
- Reconciliation မှတ်တမ်း ၂ ခု
- Superseded Python architecture v0.1

## 3. Consistency စစ်ဆေးချက် (2026-12-12 run)

- Dictionary table heading: **၃၇ ခု** — ERD table count နဲ့ ကိုက်
- Migration stage: **DB-01..DB-09 (၉ ဆင့်)**
- Security tenant-isolation test စာရင်း: **၁၀ ခု**
- Approved artifact status header တွေ အားလုံး update ဖြစ်ပြီး
- Baseline next-step ကို လက်ရှိ အခြေအနေနဲ့ ကိုက်အောင် ပြင်ပြီး

မစစ်ရသေးတာ (implementation အဆင့်မှ စစ်နိုင်မယ်):
- SQL migration အမှန်တကယ် run ခြင်း
- RLS + Neon pooled connection
- Drizzle schema က dictionary နဲ့ ကိုက်မကိုက်
- Performance / EXPLAIN
- Backup restore

## 4. ဆုံးဖြတ်ပြီး အချက်များ အကျဉ်း

- Stack: Neon + Node/Express ESM + Drizzle + Zod +
  Firebase Auth + R2 + Vitest၊ DeepSeek က dev assistance သာ
- Central catalog + shop custom (XOR), live link + limited override
- Shop currency immutable, MMK exponent ISO 2
- Money bigint minor units, order snapshot, tax field မပါ
- Inventory ledger, negative stock မပေး, confirmed မှာ stock နှုတ်
- Order: draft → confirmed → completed/cancelled
- Refund record သီးသန့်, recorded-only payment
- Owner တစ်ယောက်, active subscription တစ်ခု
- RLS 3-layer security, append-only audit/movement
- product_images + Burmese localization field ပါတယ်

## 5. ကျန်ရှိ risk / open item

| # | အချက် | သက်ရောက်မှု | ဘယ်တော့ ဆုံးဖြတ်ရ |
|---|---|---|---|
| R-01 | OD-06 subscription plan/ဈေး/limit | DB-07 seed, limit enforcement | Production မတိုင်ခင် |
| R-02 | OD-10 frontend framework | App implementation | Implementation စခင် |
| R-03 | OD-11 hosting (card မရှိ) | Deploy, staging | Implementation စခင် |
| R-04 | OD-12 backup RPO/RTO + Neon plan စွမ်းရည် | Recovery guarantee | Production မတိုင်ခင် |
| R-05 | RLS + pooled connection မစမ်းရသေး | Tenant isolation အတည်ပြုချက် | DB-02 / DB-09 gate |
| R-06 | Central variant invariant trigger design အသေးစိတ် | DB-04 | DB-04 implementation |
| R-07 | Retention/erasure policy (customer data, audit, idempotency) | Privacy/compliance | Production မတိုင်ခင် |
| R-08 | Search/filter + skin taxonomy မပါ | Catalog UX | PRD amendment လိုရင် |

Risk တစ်ခုမှ design package approval ကို မပိတ်ထားဘူး။
ဒါပေမဲ့ R-02/R-03 က implementation authorization မတိုင်ခင်
ရှင်းထားရင် ပိုကောင်းတယ်။

## 6. Owner approval gate

Design package approve လုပ်တယ်ဆိုတာ:
- [x] PRD + Group A decisions + ERD + dictionary +
      security + migration plan ကို design baseline အဖြစ် လက်ခံ
- [x] Group B နဲ့ R-01..R-08 ကို open item အဖြစ် လက်ခံ
- [x] Implementation က သီးသန့် authorization လိုတာ နားလည်

Approve ပြီးရင် နောက်အဆင့် ရွေးစရာ:
1. Group B ဆုံးဖြတ်ချက်တွေ ဆက်လုပ်မယ်
   (frontend/hosting အရင် စစ်ဆေးအကြံပြုနိုင်တယ်)
2. Implementation authorization ပေးပြီး DB-01 စမယ်
   (repo ဆောက်တာ အပါအဝင် scope ရှင်းရှင်း သတ်မှတ်ရမယ်)

နှစ်ခုလုံး Bernard ဆုံးဖြတ်ချက်ပါ။ အလိုအလျောက် မစပါ။
