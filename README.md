# COSMATIC

Cosmetic ဆိုင်တွေအတွက် Burmese-first, mobile-first multi-tenant SaaS။
Central catalog ကို ဆိုင်အများကြီး မျှသုံးပြီး ဆိုင်တိုင်းက ကိုယ့်ဈေး၊
stock၊ customer၊ order၊ payment မှတ်တမ်းကို သီးခြား စီမံတယ်။
Phase 2A public storefront (`/s/:slug`) က owner-approved scope ဖြစ်ပြီး
Master Spec ရဲ့ future-area မှတ်ချက်ကို supersede လုပ်တယ်။

> အခြေအနေ အမှန်ကို `docs/reviews/MASTER-AUDIT.md` မှာ ကြည့်ပါ —
> implemented / partial / blocked ကို code စစ်ပြီး ခွဲထားတယ်။
> Report တွေထဲက status စာသားတွေကို မယုံဘဲ audit ကို အတည်ယူပါ။

## Stack

- Frontend: React + Vite + Tailwind CSS, JavaScript ESM
- Backend: Node.js (>=20) + Express, JavaScript ESM, Zod
- Database: Neon PostgreSQL, Drizzle schema + hand-numbered SQL
  migrations, Row-Level Security (tenant isolation)
- Auth: first-party email/password + opaque cookie session
  (Firebase ဖယ်ရှားနေဆဲ — အောက် Auth အပိုင်းကြည့်ပါ)
- File storage: Cloudflare R2 (မသတ်မှတ်ရသေး — slip က PostgreSQL
  base64 interim)
- Tests: Vitest + Supertest + PGlite
- DeepSeek: development assistance သာ — runtime AI မဟုတ်။
  Runtime AI provider ပိတ်ထားပြီး deterministic DB-grounded
  assistant ကိုပဲ သုံးတယ် (owner decision)

## Local setup

လိုအပ်တာ: Node.js 20 သို့မဟုတ် 22, npm။ Local PostgreSQL မလိုဘဲ
test တွေ run လို့ရတယ် (PGlite သုံးတယ်)။

```bash
# Backend (repo root)
npm ci
npm test

# Frontend
cd frontend
npm ci
npm test
npm run build
```

### Run လုပ်ရန်

Backend API (database အစစ်နဲ့ run မယ်ဆို `.env` မှာ `DATABASE_URL`
ထည့်ပါ; မထည့်ဘဲ `/health` နဲ့ test တွေပဲ ရမယ်):

```bash
cp .env.example .env   # placeholder တွေကို ကိုယ့် local တန်ဖိုးနဲ့ လဲပါ
npm start              # http://localhost:3000, GET /health
```

Frontend dev server:

```bash
cd frontend
cp .env.example .env.local
npm run dev            # http://localhost:5173
```

`.env` / `.env.local` ထဲက secret အစစ်တွေကို Git/chat/log ထဲ
လုံးဝ မထည့်ပါနဲ့။ `VITE_*` တန်ဖိုးတွေက browser bundle ထဲ ပါသွားလို့
public config ပဲ ထည့်ရမယ်။

## Environment variables

အသေးစိတ်: `docs/DEPLOYMENT.md`။ အဓိက backend variables:

| Variable | အဓိပ္ပာယ် |
|---|---|
| `NODE_ENV`, `PORT` | runtime mode / listen port |
| `DATABASE_URL` | Neon pooled runtime connection |
| `DATABASE_MIGRATION_URL` | Neon direct connection (migration သာ) |
| `CORS_ALLOWED_ORIGINS` | exact frontend origin စာရင်း (`*` မရ) |
| `APP_PUBLIC_URL`, `EMAIL_PROVIDER` + session/cookie config | first-party auth (email delivery blocked) |
| Email / R2 / AI provider config | မသတ်မှတ်ရသေး / ပိတ်ထားတယ် (blocker) |
| `KEEPALIVE_URL` | optional free-tier self-ping |

Frontend: `VITE_API_BASE_URL` (API origin)။
Legacy `FIREBASE_*` / `VITE_FIREBASE_*` / `VITE_DEV_AUTH_TOKEN` တွေက
auth migration ပြီးရင် ဖယ်ရှားမယ် — production မှာ dev token
လုံးဝ မထည့်ပါနဲ့။

## Test / build / migration manifest

```bash
npm test                                  # backend suite
cd frontend && npm test && npm run build  # frontend suite + build
npm run db:manifest                       # docs/MIGRATION-MANIFEST.md ပြန်ထုတ်
```

CI (`.github/workflows/ci.yml`): Node 20/22 မှာ backend test,
frontend test+build, migration manifest check။ Secret မသုံးဘူး၊
production migration/deploy မလုပ်ဘူး။
**သတိ:** Muse GitHub App က workflow file ကို push လုပ်လို့မရလို့
owner/parent က browser ကနေ ထည့်ပေးရမယ် — push မလုပ်ရသေးရင်
CI run တယ်လို့ မပြောရဘူး။

Migration တွေက `migrations/` ထဲက additive SQL ဖိုင်တွေ။
Apply ပြီးသား migration ကို ပြင်လို့မရဘူး — အသစ် ထပ်ရေးပါ။
Production migration က owner approval + backup စစ်ပြီးမှ လုပ်ရမယ်
(`docs/DEPLOYMENT.md`)။ `npm run db:migrate` (drizzle-kit) က
hand-written migration တွေကို apply မလုပ်ဘူး — မသုံးပါနဲ့။

## Architecture

```text
frontend/   React + Vite (Burmese-first UI, EN/MM toggle, /s/:slug storefront)
src/
  api/      routes.js (HTTP wiring), context.js (auth/membership/RLS txn),
            cors.js, http.js (error envelope)
  auth/     authentication (first-party auth ပြောင်းနေဆဲ)
  services/ business rules (orders, payments, inventory, pricing,
            subscriptions, finance, storefront, assistant, audit,
            idempotency)
  db/       Drizzle schema by domain, tenant-context (RLS), client
  config/   env validation (Zod)
migrations/ hand-numbered SQL (schema + RLS + grants + triggers)
tests/      Vitest: DB/RLS, services, API integration (PGlite)
docs/       PRD, decisions, ERD, dictionary, security, API, deployment,
            reviews/MASTER-AUDIT.md (traceability + acceptance)
```

အဓိက စည်းမျဉ်းများ:

- Shop = tenant boundary။ Membership ကို server-side စစ်ပြီး
  PostgreSQL RLS + composite FK နဲ့ ထပ်ကာတယ်။ Non-member = 404။
- ငွေ = integer minor units + ISO 4217 (MMK exponent 2)။
  Float နဲ့ ငွေ မတွက်ဘူး။ Shop တစ်ဆိုင် currency တစ်မျိုး။
- Inventory = append-only ledger + balance; negative stock မရ။
  Draft order stock မနှုတ်၊ confirmed မှ နှုတ်၊ cancel ရင် reversal။
- Payment = recorded-only (KBZPay/WavePay/Cash…) gateway verify မဟုတ်။
  Customer payment နဲ့ SaaS subscription payment သီးခြား။
- Subscription plan (OD-06): Trial 14 ရက် free, Basic 15,000 MMK/လ,
  Pro 30,000 MMK/လ; past_due grace 7 ရက် read-only။
  Public order က past_due ဆိုင်မှာ reject လုပ်မယ် (owner decision,
  implementation စစ်ရန် audit ကြည့်ပါ)။
- Public order stock reservation: transfer 48 နာရီ, COD 7 ရက်
  (owner decision)။
- Audit log append-only; mutation တိုင်း audit ရေးတယ်။

API အပြည့်အစုံ: `docs/API.md` (existing vs planned ခွဲထားတယ်)။
Security model: `docs/SECURITY.md` + `docs/DATABASE-SECURITY.md`။

## Auth

Target: first-party email/password (Argon2id) + opaque server-side
session cookie (`HttpOnly; Secure; SameSite=None` — frontend/API
cross-site ဖြစ်လို့) + CSRF token + Origin စစ်ဆေးမှု။
Open registration (owner decision)။ Email provider မရှိသေးလို့
production verification/reset email ပို့လို့မရသေးဘူး — blocker။
လက်ရှိ owner account (Bernard / Moon) က email ချိတ်ပြီး
password-setup token နဲ့ ပြောင်းမယ်; user id / membership / data
မပျောက်ဘူး။ Firebase ကို runtime/deps/env/docs ကနေ ဖယ်ရှားမယ်;
cutover verify ပြီးမှ Firebase project ပိတ်ပါ။

## Deployment blockers

အပြည့်အစုံ: `docs/DEPLOYMENT.md`။ အကျဉ်း:

- Email provider မရှိ (verification/reset delivery blocked)
- R2 မသတ်မှတ်ရသေး (slip base64 interim)
- Runtime AI provider ပိတ်ထား (deterministic fallback သာ)
- Platform-admin MFA မရှိသေး
- CI workflow ကို owner/browser က push လုပ်ပေးရမယ်
- Staging verification, Neon pooled RLS, backup restore drill
  မလုပ်ရသေး; RPO 24h / RTO 4h က target သာ
- Render/Neon free-tier limit (sleep, bandwidth) — production
  guarantee မဟုတ်
- Moon storefront transfer checkout အတွက် KBZPay/WavePay နံပါတ်
  owner ထည့်ရန် ကျန် (COD က ရတယ်)

Production migration/deploy/secret ပြောင်းတာတိုင်း owner explicit
approval လိုတယ်။

## Documents

- [Master Audit](docs/reviews/MASTER-AUDIT.md) — verified status,
  traceability matrix, acceptance checklist
- [API](docs/API.md) · [Security](docs/SECURITY.md) ·
  [Deployment](docs/DEPLOYMENT.md)
- [Auth Migration Plan](docs/reviews/AUTH-MIGRATION-PLAN.md) ·
  [Firebase Removal Brief](docs/reviews/COSMATIC-FIREBASE-REMOVAL-AND-CODE-HARDENING.md)
- [Phase 1 PRD](docs/COSMATIC-PHASE-1-PRD.md) (APPROVED 2026-12-12;
  auth/storefront အပိုင်းတွေက နောက်ဆုံး owner decision နဲ့ supersede)
- [Open Decisions](docs/COSMATIC-OPEN-DECISIONS.md) ·
  [Group B Brief](docs/COSMATIC-GROUP-B-BRIEF.md) (plan/hosting/backup)
- [Database ERD](docs/DATABASE-ERD.md) ·
  [Dictionary](docs/DATABASE-DICTIONARY.md) ·
  [DB Security](docs/DATABASE-SECURITY.md) ·
  [Migration Plan](docs/DATABASE-MIGRATION-PLAN.md) ·
  [Migration Manifest](docs/MIGRATION-MANIFEST.md)
- Slice reports `docs/SLICE-*-REPORT.md`, `docs/PHASE-2A-REPORT.md`
  (သမိုင်းမှတ်တမ်း; status စာသားတချို့ supersede ဖြစ်ပြီး)
- `docs/ARCHITECTURE.md`, `docs/DB-SCHEMA.md` — Python v0.1,
  superseded, သမိုင်းမှတ်တမ်းသာ
