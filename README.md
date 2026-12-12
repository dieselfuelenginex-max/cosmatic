# COSMATIC

Cosmetic ဆိုင်တွေအတွက် multi-tenant SaaS platform။
နောင်မှာ Global Marketplace အထိ တိုးချဲ့နိုင်အောင် design လုပ်ထားတယ်။

## အတည်ယူထားတဲ့ stack (2026-12-12)

- Database: Neon PostgreSQL
- Backend: Node.js + Express, JavaScript ESM
- ORM / Migration: Drizzle ORM + Drizzle Kit
- Validation: Zod
- Auth: Firebase Auth
- File storage: Cloudflare R2
- Testing: Vitest
- DeepSeek: development assistance သာ — runtime AI မဟုတ်

## Documents

- [Phase 1 PRD](docs/COSMATIC-PHASE-1-PRD.md) — APPROVED v1.0 (2026-12-12)
- [Open Decisions](docs/COSMATIC-OPEN-DECISIONS.md) — Group A approved, Group B ကျန်
- [Database ERD](docs/DATABASE-ERD.md) — MERGED v1.0 adopted
- [Database Dictionary](docs/DATABASE-DICTIONARY.md) — APPROVED v1.0 (2026-12-12)
- [Database Security](docs/DATABASE-SECURITY.md) — APPROVED v1.0 (2026-12-12)
- [Database Migration Plan](docs/DATABASE-MIGRATION-PLAN.md) — APPROVED v1.0 (2026-12-12)
- [Database Review Report](docs/DATABASE-REVIEW-REPORT.md) — APPROVED v1.0 (design package, 2026-12-12)
- [Group B Brief](docs/COSMATIC-GROUP-B-BRIEF.md) — subscription/frontend/hosting/backup decision brief
- [Uploaded ERD source](docs/COSMATIC-DATABASE-ERD-v1.0-SOURCE.md) — PROPOSED (Bernard upload)
- [ERD Reconciliation](docs/COSMATIC-ERD-RECONCILIATION.md) — ERD နှစ်ခု တိုက်စစ်မှတ်တမ်း
- [COSMATIC Baseline](docs/COSMATIC-BASELINE.md) — authoritative stack + gates
- [Database Architecture v1.0](docs/COSMATIC-DATABASE-ARCHITECTURE-v1.0.md)
  — PROPOSED, owner review pending (Bernard upload)
- [DB Architecture Reconciliation](docs/COSMATIC-DB-ARCHITECTURE-v1.0-RECONCILIATION.md)
  — PRD နဲ့ တိုက်စစ်ထားတဲ့ မှတ်တမ်း
- [DB Architecture v1.0 Review](docs/COSMATIC-DB-ARCHITECTURE-v1.0-REVIEW.md)
  — အစောပိုင်း proposal review
- `docs/ARCHITECTURE.md`, `docs/DB-SCHEMA.md`
  — Python v0.1, **superseded**, သမိုင်းမှတ်တမ်းသာ

## Status

- Phase 1 PRD: APPROVED v1.0 (Bernard, 2026-12-12)
- Open decisions: Group A + Group B approved (2026-12-12)
- Database ERD: MERGED v1.0 adopted (2026-12-12)
- Database Dictionary: APPROVED v1.0 (2026-12-12)
- Database Security: APPROVED v1.0 (2026-12-12)
- Database Migration Plan: APPROVED v1.0 (2026-12-12)
- Database Architecture v1.0 (uploaded source): Proposed label
  ထိန်းထားတယ် — အတည်ဖြစ်တာက approved artifact တွေပါ
- Design package: APPROVED (2026-12-12)
- Slice 1 (DB-01..03): DONE, 26/26 tests — `docs/SLICE-1-REPORT.md`
- Slice 2 (DB-04..06): DONE, 51/51 tests — `docs/SLICE-2-REPORT.md`
- Slice 3 (DB-07..09): DONE, 78/78 tests — `docs/SLICE-3-REPORT.md`
  (37 tables; DB-09 local verification သာ)
- GitHub public repo: https://github.com/dieselfuelenginex-max/cosmatic
  (Slice 1–3 push ပြီးပြီ)
- Slice 4 (API routes + auth): DONE locally, 96/96 tests —
  `docs/SLICE-4-REPORT.md` (Firebase verifier fail-closed,
  real Firebase/Neon မစစ်ရသေး၊ push မလုပ်ရသေး)
- Slice 5 (Frontend): DONE locally — `docs/SLICE-5-REPORT.md`
  (React + Vite + Tailwind, Burmese-first, build ✓, unit test 7/7,
  backend 96/96 မပျက်; real Firebase login မစစ်ရသေး၊
  backend CORS မရှိသေး၊ push/deploy မလုပ်ရသေး)
- Slice 4–5: GitHub main ကို push ပြီးပြီ (commit `08e7de01`)
- Slice 6 (CORS + order list): DONE locally —
  `docs/SLICE-6-REPORT.md` (CORS allowlist env
  `CORS_ALLOWED_ORIGINS`, default localhost:5173; order list API +
  frontend tabs/pagination; backend 106/106, frontend 7/7 + build ✓;
  rate limiting/Firebase အစစ်/Neon RLS မစစ်ရသေး၊ push မလုပ်ရသေး)
- Neon production မပါ၊ deploy မလုပ်သေး။
  နောက်အဆင့်တိုင်း authorization အသစ် လိုတယ်။
