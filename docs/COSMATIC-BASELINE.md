# COSMATIC — Authoritative Baseline

> **Stack decision:** Bernard က 2026-12-12 မှာ
> COSMATIC v1.0 stack ကို အတည်ယူခဲ့တယ်။  
> **PRD status:** Phase 1 PRD v1.0 — APPROVED by Bernard
> on 2026-12-12 (`docs/COSMATIC-PHASE-1-PRD.md`)  
> **DB Architecture status:** v1.0 Proposed — Pending Owner Approval  
> **Implementation:** NOT authorized

## 1. အတည်ယူထားတဲ့ stack

| Component | Technology |
|---|---|
| Database | Neon PostgreSQL |
| ORM | Drizzle ORM |
| Database language | PostgreSQL SQL |
| Application | Node.js + Express |
| Programming | JavaScript ESM |
| Validation | Zod |
| Authentication | Firebase Auth |
| File storage | Cloudflare R2 |
| Migration | Drizzle Kit |
| Testing | Vitest |

## 2. အဓိက ဆုံးဖြတ်ချက်များ

- Project နာမည်: **COSMATIC**
- Database ကို cloud ပေါ်မှာပဲ တည်ဆောက်မယ်
- Neon က Primary Database
- Firebase Auth က User Identity ကို စီမံမယ်
- PostgreSQL က Business Data အားလုံးကို ထိန်းသိမ်းမယ်
- **DeepSeek က Development Assistance အတွက်သာ**
- **Runtime AI Provider အဖြစ် DeepSeek ကို မသုံးဘူး**
- AI recommendation feature က လက်ရှိ baseline မှာ မပါဘူး
- Central Product Catalog ကို shop အများကြီး မျှသုံးမယ်
- Shop က ကိုယ်ပိုင် custom product လည်း ထည့်နိုင်မယ်
- Shop တစ်ခုမှာ currency တစ်မျိုးပဲ (ISO-4217)
- ဈေးကို integer minor units နဲ့ သိမ်းမယ်
- Inventory က ledger-based (balances + movements)
- Order မှာ price snapshot သိမ်းမယ်
- Payment က recorded-only (gateway / auto-verify မပါ)
- Subscription က manual billing နဲ့ စမယ်
- Audit log က append-only
- Tenant security: application scope + PostgreSQL RLS + constraints

## 3. Database domains (13)

```text
AUTH        User Identity / Authentication
ISO         Currency / Country / Standard
TEN         Tenant / Shop Management
CAT         Central Product Catalog
SCAT        Shop Custom Catalog
PRICE       Product Pricing
INV         Inventory Management
ORD         Order Management
PAY         Customer Payment Records
MONEY       Financial Records
SUB         SaaS Subscription
AUD         Audit Logs
PADM / OPS  Platform Admin / Operations
```

PostgreSQL schema ၁၃ ခု မခွဲဘူး။
MVP မှာ `public` schema တစ်ခုတည်း သုံးပြီး
Drizzle source code ထဲမှာ domain အလိုက် ခွဲထားမယ်။

## 4. Superseded documents

အောက်ပါ document တွေက သမိုင်းမှတ်တမ်းအဖြစ် ထားတယ်။
**အတည်မဟုတ်တော့ပါ:**

- `docs/ARCHITECTURE.md` — Python/FastAPI + DeepSeek runtime v0.1
  (2026-12-12 approve ဖြစ်ခဲ့ပေမဲ့ COSMATIC stack ရွေးချယ်မှုကြောင့်
  superseded ဖြစ်သွားပြီ)
- `docs/DB-SCHEMA.md` — Python architecture အပေါ် အခြေခံတဲ့
  schema draft v0.1

အတည်ယူရမယ့် document များ:
- ဒီ baseline (`docs/COSMATIC-BASELINE.md`)
- `docs/COSMATIC-DB-ARCHITECTURE-v1.0-REVIEW.md`
  (proposal review + open questions)

## 5. Gates — မကျော်ရမယ့် အဆင့်များ

```text
1. ✅ Phase 1 PRD v1.0 Owner Review + Approval (2026-12-12)
2. Database Architecture v1.0 Review
3. Database ERD Finalization
4. Complete Database Dictionary
5. Security & RLS Design Review
6. Database Migration Plan
7. Owner Approval
8. DB Implementation Authorization (သီးသန့်)
```

Stack ရွေးချယ်မှုက PRD approval မဟုတ်ဘူး။
Implementation authorization လည်း မဟုတ်ဘူး။

## 6. မဆုံးဖြတ်ရသေးတဲ့ အချက်များ

Review document ထဲက အဓိက open questions:

1. Shop custom product model
   (central FK + custom fields လား၊ custom table သီးသန့်လား)
2. Central product ပြင်ရင် shop data ဘယ်လို ပြောင်းမလဲ
3. Customer က shop အလိုက် သီးသန့်လား၊ platform တစ်ခုလုံးလား
4. Shop currency ပြောင်းခွင့် ရှိမရှိ
5. Negative stock / stock reservation policy
6. Subscription entitlement limit တွေ
7. Frontend framework / hosting

## 7. နောက်အဆင့်

PRD, Group A decisions, merged ERD, dictionary, security,
migration plan အားလုံး approve/adopted ဖြစ်ပြီးပြီ (2026-12-12)။
နောက်အဆင့်က design package review report နဲ့
owner approval၊ ပြီးမှ implementation authorization သီးသန့်။
Group B (OD-06, 10, 11, 12) ဆုံးဖြတ်ရန် ကျန်သေးတယ်။
