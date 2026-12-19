# COSMATIC — Master Audit, Traceability Matrix and Acceptance Checklist

> Workstream E (audit/docs/CI), 2026-12-19.
> Sources read in full: Master Implementation Spec
> (`COSMATIC-MASTER-IMPLEMENTATION-SPEC_1_7ol4.md`),
> `docs/reviews/AUTH-MIGRATION-PLAN.md`, the Firebase-removal brief
> (`docs/reviews/COSMATIC-FIREBASE-REMOVAL-AND-CODE-HARDENING.md`),
> PRD, Open Decisions, Baseline, ERD, Dictionary, Database Security,
> Migration Plan, Group B Brief, Slice 1–6 reports, Phase 2A report.
> Claims were verified against the actual tree, routes, services,
> frontend, tests and migrations — reports were not trusted.

## အကျဉ်းချုပ် (Burmese summary)

- အခြေခံက ခိုင်တယ်: 37 tables, RLS FORCE အကုန်, tenant isolation,
  order/payment/inventory/subscription service တွေ၊ public
  storefront (Phase 2A)၊ backend test 137 + frontend test 25
  (static count) ရှိတယ်။
- ဒါပေမဲ့ "complete production-ready" မဟုတ်သေးဘူး: Firebase auth
  က baseline မှာ runtime မှာ ရှိနေသေး၊ member/platform-admin/
  subscription-billing UI+API မရှိ၊ public checkout idempotency /
  past-due policy / reservation expiry မရှိ၊ email/R2/AI provider
  မသတ်မှတ်ရသေး၊ CI မရှိ (ဒီ workstream က ရေးပေးထားတယ်၊
  owner/browser push လိုတယ်)။
- Owner decision တွေ အောက်မှာ မှတ်ထားတယ်။ Parallel workstream
  တွေ merge ပြီးရင် ဒီ audit ရဲ့ status တွေကို ပြန်စစ်ရမယ်။

## Scope, method and snapshot caveat

- **Audited baseline:** local tree at
  `~/workspace/cosmetic-shop-platform` as inspected 2026-12-19,
  corresponding to the plan's baseline `b16c8ed…` (Phase 2A).
  The local tree has no `.git`, so branch/HEAD/push state could not
  be verified locally; GitHub/live deployment state was not checked
  in this workstream.
- **Parallel workstreams are in flight.** During this audit
  `package.json`/`package-lock.json` changed under inspection
  (`argon2` added, `firebase-admin` removed). Statuses below describe
  the audited baseline; anything a parallel workstream lands must be
  re-verified after merge before its status is upgraded. Planned
  contracts are documented in `docs/API.md` and marked planned.
- **Method:** full document read; route/service/frontend/test/
  migration inventory by inspection and grep; migration SHA-256
  checksums recomputed and matched against
  `docs/MIGRATION-MANIFEST.md` (all 13 match); test counts are static
  `it()` counts. **Tests were not re-run in this workstream**
  (parallel edits in flight would make results ambiguous); exact
  pass counts must come from the merging workstreams / CI.
- Status vocabulary: **Implemented** (verified in code + tests exist),
  **Partial** (exists but incomplete/unverified), **Blocked**
  (missing, or waiting on owner/provider/parallel work).

## Owner decisions recorded (2026-12-19)

| # | Decision | Consequence |
|---|---|---|
| D1 | Open self-registration | `/auth/register` public; unverified restrictions still apply |
| D2 | Email provider: none yet | Production verification/reset delivery **blocked**; adapter + dev sink only, never silent auto-verify |
| D3 | Cross-site cookie `SameSite=None; Secure; HttpOnly` + CSRF token + Origin allowlist | Current Render subdomains keep working; CSRF defence is load-bearing; Safari risk to test |
| D4 | Bernard/Moon password setup | Attach email to existing `users` row, issue setup token, preserve ids/memberships/data; keep Firebase until verified |
| D5 | Past-due public orders rejected | Server-side rejection when subscription is read-only/past-due (baseline: not implemented) |
| D6 | Reservation expiry 48h transfer / 7d COD | Stock release transactional + idempotent (baseline: no expiry) |
| D7 | R2 unconfigured; slips base64 interim | Interim risk accepted; signature validation + R2 migration still owed |
| D8 | AI provider disabled; deterministic fallback | Assistant must not pretend to be an LLM; DeepSeek never runtime |
| D9 | Phase 2A storefront owner-approved | Supersedes Master Spec §1.1 future-area note for storefront |

## Verified baseline inventory

### Stack and tree

- JS ESM only; Express 4, Zod 3, Drizzle ORM, `pg`, Vitest 3,
  PGlite + Supertest (backend); React 19, Vite 6, Tailwind 4,
  react-router-dom 7 (frontend). Node engines `>=20` (backend);
  frontend has no engines field. Lockfiles present for both.
- Backend: `src/app.js`, `src/index.js`, `src/keepalive.js`,
  `src/api/{routes,context,cors,http}.js`, `src/auth/verifier.js`
  (Firebase, baseline), `src/config/env.js`, `src/db/{client,
  tenant-context}.js`, `src/db/schema/*.js` (10 domain files),
  `src/services/*.js` (14 modules), `scripts/{migrate,migrate-http,
  migration-manifest}.js`.
- Frontend pages: Login, Shops, ShopLayout (Dashboard/More/
  Subscription), Products (+Inventory), Customers, Orders
  (+OrderDetail), Finance, Assistant, Storefront (`/s/:slug`),
  StorefrontSettings. Burmese-first with EN/MM toggle persisted in
  `localStorage` (language + cart only; no auth secrets there).
- No `.github/` at baseline (CI added by this workstream, push
  constrained). No lint/typecheck tooling. `frontend/dist/` exists
  on disk and is gitignored.

### API surface (verified in `src/api/routes.js` + `src/app.js`)

37 routes in `routes.js` (35 registrations, one loop registering
confirm/complete/cancel) + `GET /health` = **38 endpoints**.
Catalogue with auth/permission/request/response notes:
`docs/API.md`. Shape: no `/api/v1` versioning, error envelope
`{error:{code,message}}`, success bodies endpoint-specific,
Zod validation, membership-checked tenant transactions, audit on
mutations, idempotency only on owner order-create + payment-allocate.

### Database (verified in `migrations/0001–0013`)

- Exactly **37 tables** (dictionary domains AUTH/ISO/TEN/CAT/SCAT/
  PRICE/INV/ORD/PAY/MONEY/SUB/AUD/PADM-OPS); 0012 adds shop-product
  metadata columns, 0013 adds storefront columns/statuses — table
  count unchanged. No `users.email`/`password_hash`, no session or
  auth-token tables at baseline.
- ENABLE + FORCE RLS statements present for all 37 tables; policies:
  tenant isolation (22 shop-scoped tables), global-read + platform
  write (catalog/currencies/plans), self-or-platform (`users`),
  platform-only (`user_identities`, `platform_admins`,
  `system_events`, `idempotency_keys`), audit insert/select split.
  PUBLIC revoked; append-only grants INSERT+SELECT for
  `price_history`, `inventory_movements`, `order_status_history`,
  `audit_logs`.
- Composite tenant FKs, XOR checks, partial uniques (one active
  OWNER, one active subscription, one default address, one primary
  image), money/status CHECKs, 4 triggers (central-variant parent,
  price + price-history currency, finance direction).
- Seeds: currencies (MMK/USD/THB/SGD exponent 2, JPY 0), OD-06 plans
  Trial/Basic/Pro with approved limits/prices.
- Roles `cosmatic_app`/`cosmatic_migrator`/`cosmatic_readonly`
  created NOLOGIN NOBYPASSRLS; runtime drops to `cosmatic_app` via
  `SET LOCAL ROLE` per transaction.
- Manifest: all 13 SHA-256 checksums recomputed and **match**
  `docs/MIGRATION-MANIFEST.md`.

### Tests (static counts; not re-run here)

| Suite | Files | `it()` |
|---|---|---|
| Backend (`tests/`: app 5, assistant-demo 9, db 21, db09 5, phase2a 22, slice2 25, slice3 22, slice4-api 18, slice6 10) | 9 | **137** |
| Frontend (i18n 2, money 7, slug 5, empty-render 5, storefront-cart 6) | 5 | **25** |

Coverage is real (RLS/tenant isolation, constraints, services, API
integration via Supertest, storefront) but runs on **PGlite**
(single-connection WASM): no real-Postgres/Neon pooled RLS, no
parallel-connection concurrency, no browser E2E, no new-auth
lifecycle/CSRF tests yet, frontend tests are unit/empty-render only.
Phase 2A test file exists (brief's "missing" finding is stale,
confirmed).

### What genuinely works (verified in code)

Shop create (+OWNER+settings+Trial), my-shops, storefront settings
(slug/payment info, OWNER-only), central catalog read, shop
products (central XOR custom + metadata + price/stock on create),
pricing with history, inventory movements with balance locking,
customers create/list, draft orders with snapshots, confirm/
complete/cancel + general status transitions with stock
deduct/restore-once, recorded payments + allocations + OWNER
refunds with caps, finance categories/transactions, subscription
status/limits/read-only gate, platform catalog creates, demo seed,
deterministic grounded assistant (owner + public), public
storefront browse/search/category/pagination, public checkout with
DB prices and immediate stock deduction, CORS exact allowlist,
error envelope without stack leakage, audit writes with secret-key
rejection, idempotency claim/replay/conflict service.

## Findings

Severity follows the brief (P0/P1/P2) where it already classified an
item; all were re-verified in code at baseline.

### P0

| # | Finding | Evidence |
|---|---|---|
| F1 | Firebase is the production auth runtime; no first-party auth exists (no email/password/session schema, Bearer middleware, frontend Firebase + dev-token modes, `FIREBASE_*` env) | `src/auth/verifier.js`, `src/api/context.js`, `src/config/env.js`, `frontend/src/lib/auth.jsx`, `frontend/src/lib/api.js`, both `package.json` at baseline (backend deps changed mid-audit by parallel work) |
| F2 | RLS restricted role lost after rollback in first-login retry: retry re-sets only `app.is_platform_admin`, so the SELECT runs as pool owner (RLS-bypassing). Read-only and narrow, but real | `src/api/context.js` `resolveUser` catch path vs `src/db/tenant-context.js` `SET LOCAL ROLE` |
| F3 | Public checkout has no idempotency: double-submit/retry creates duplicate orders and deducts stock twice; frontend sends no key | `POST /public/shops/:slug/orders` in `src/api/routes.js`; `frontend/src/pages/Storefront.jsx` checkout |

### P1

| # | Finding | Evidence |
|---|---|---|
| F4 | Public orders ignore subscription state and orders/month limit (owner mutations are gated, public are not). Owner decision D5 (reject past-due) not implemented | `src/services/storefront.js` `placePublicOrder`, public routes |
| F5 | Payment state conflated with fulfilment: every public order incl. COD enters `pending_verification`; no payment-status column for public orders (derived allocation status exists only for owner payments) | migration 0013, `placePublicOrder`, Orders UI labels |
| F6 | No reservation expiry: abandoned pending orders lock stock forever. Decision D6 (48h/7d) not implemented | `placePublicOrder` immediate deduction; restore only on owner cancel |
| F7 | Payment slips stored as base64 data URLs in PostgreSQL text; MIME checked by regex only (no signature sniffing); JSON body limit raised to 4 MB. Interim by D7, R2 unconfigured | `validatePaymentSlip` in routes, `orders.payment_slip_url` |
| F8 | Rate limiting is in-memory single-process, public endpoints only, unbounded key growth; no auth-endpoint limits | `rateLimitBuckets` Map in `src/api/routes.js` |
| F9 | Money precision latent risk: `bigint` minor units converted to JS `Number` and multiplied/summed without safe-integer checks; Zod `int` does not bound to safe range; assistant formats via `/100` float | routes/storefront/orders/payments/subscriptions conversions; `src/services/assistant.js` `formatPrice` |
| F10 | No member management (invite/accept/remove/role) API or UI; manager limit counted but never enforced on an add path | no member routes; `shop_members` table only |
| F11 | Platform admin is catalog-create only: no shop/plan/subscription/invoice/user/audit/system-event management API or UI; subscription billing services exist with no routes/UI; no admin MFA | 3 `POST /platform/*` routes; `src/services/subscriptions.js` unexposed |
| F12 | Catalog/shop-catalog/customers are create+list only: no update/archive/search (central), no ingredients/images endpoints, no shop-product edit/archive, no price-history/inventory-history/low-stock/reconciliation reads, no customer edit/address/detail, no finance date-range report, no payment/refund history reads | route catalogue in `docs/API.md` |
| F13 | No CI at baseline; no lint/static/dependency checks. CI file added by this workstream but GitHub App cannot push workflow files — owner/browser push required, run unverified | no `.github/` at baseline; `.github/workflows/ci.yml` header |
| F14 | Deployment/ops unverified: no staging evidence in repo, Neon pooled RLS + real concurrency + backup restore untested, RPO/RTO targets unverified, no monitoring/alerts/structured logs/request IDs/readiness, free-tier sleep/bandwidth risk | slice/DB-09 reports' own limitations; `src/app.js` health is liveness only |

### P2

| # | Finding | Evidence |
|---|---|---|
| F15 | Assistant stock aggregates across variants while returning one `variantId`; reply can claim more stock than that variant has. Catalog fetch `LIMIT 200` variant rows silently truncates larger shops; `history` accepted but ignored | `fetchAssistantProducts` in `src/services/storefront.js`; assistant routes |
| F16 | API engineering gaps vs spec §6: no `/api/v1`, inconsistent success envelope/pagination `total`, no security headers/timeouts/request IDs, unknown fields stripped (not strict) except settings | `src/app.js`, `src/api/routes.js`, `src/api/http.js` |
| F17 | `damaged` inventory movement type in spec/PRD/dictionary is absent from DB CHECK, service list and route enum | migration 0006, `src/services/inventory.js` |
| F18 | Demo-seed endpoint reachable in production by any member (subscription-gated); order detail returns slip image to MANAGER as well as OWNER; audit payloads include customer name and shop payment phone numbers | routes demo-seed/order detail/settings audit |
| F19 | Frontend scale/UX gaps: several lists hard-cap at `limit=100` (dashboard metrics derived from capped lists), no account/profile/sessions/members/platform/billing pages, single JS bundle (no code-splitting evidence), accessibility/mobile verified only by empty-render tests | `frontend/src/pages/*.jsx` API calls |
| F20 | Migration tooling gaps: no applied-migrations tracking; `scripts/migrate.js --force` re-runs all files; `npm run db:migrate` (drizzle-kit) does not apply hand-written migrations; Drizzle schema ↔ SQL sync is manual with no drift check; readonly role unused | `scripts/migrate*.js`, `package.json`, `drizzle.config.js` |
| F21 | Documentation staleness/conflicts: README status pre-dates Phase 2A/deploy; Baseline/PRD/Database-Security still say Firebase; slice reports say local-only/not-pushed (superseded); ARCHITECTURE/DB-SCHEMA superseded Python design; no API/SECURITY/DEPLOYMENT docs at baseline (added by this workstream) | docs inventory |
| F22 | Misc correctness: shop-create currency code is case-sensitive (lowercase rejected as unknown); public `paymentInfo` exposes owner phone numbers by design (owner awareness); keep-alive self-ping consumes free-tier hours | routes create-shop; storefront view; `src/keepalive.js` |

### Duplication / structure notes

- `routes.js` is 1,403 lines (all HTTP wiring + validation + some
  SQL); services are cohesive, but route-level SQL duplicates
  payment-status derivation (list query vs `services/payments.js`)
  and assistant product shaping. Spec §11 modularisation is owed
  gradually, not by rewrite.
- Money conversion, pagination and audit calls repeat per route;
  shared helpers exist for errors/idempotency/audit only.

## Traceability matrix

Requirement (Master Spec section) → implementation files /
endpoints / DB objects / tests / docs, with honest baseline status.
"Planned" contracts live in `docs/API.md`; status upgrades require
merged code + tests, not this document.

| Req | Files / endpoints / DB | Tests | Docs | Status |
|---|---|---|---|---|
| §3 First-party auth (register/verify/login/logout/reset/change/sessions) | Planned: migration 0014 (`users.email/password_hash`, `user_sessions`, `auth_tokens`), `src/auth/*`, `/auth/*` (API.md). Baseline: Firebase `src/auth/verifier.js`, Bearer in `context.js` | Planned `tests/auth.test.js`; baseline fake-verifier suites | API, SECURITY, DEPLOYMENT, AUTH-MIGRATION-PLAN | **Blocked** (parallel work; email delivery blocked D2) |
| §3 Password/session security (Argon2id, hashed opaque sessions, cookie, CSRF/Origin, rotation/revocation, rate limits) | Planned as above; cookie `SameSite=None;Secure;HttpOnly` (D3) | Planned auth/CSRF/Origin/rate-limit cases | SECURITY | **Blocked** |
| §3 Firebase removal (deps/env/docs/grep gate) | Baseline remnants listed F1; backend dep change observed mid-audit | Planned grep gate | README, API, SECURITY | **Partial** |
| §3.4 Platform admin provisioning + MFA + audit | `platform_admins` table, `platformRoute` guard; MFA absent | slice4 platform guard | SECURITY, API planned platform | **Partial** |
| §4 Tenant model + membership/role server-side | `context.js` shopRoute, `shop_members`, non-member 404 | slice4/6, phase2a, db | DATABASE-SECURITY, SECURITY | **Implemented** |
| §4 RLS FORCE, txn-local context, restricted role, pool safety | migrations 0004/0008/0011, `tenant-context.js`; rollback-retry bug F2 | db, db09, slice2/3 (PGlite only) | DATABASE-SECURITY, SECURITY | **Partial** (Neon pooled/pool-leak/direct-SQL owed) |
| §4 Money/currency integrity (ISO, minor units, MMK exp 2, snapshots, constraints) | `currencies` seed, bigint columns, CHECKs/triggers, order snapshots; Number-conversion gap F9 | db, slice2/3 | DICTIONARY, API | **Partial** |
| §4 Migrations (additive, manifest, clean/upgrade) | `migrations/0001–0013`, manifest checksums verified, `scripts/migrate*.js`; tooling gaps F20 | db09 clean/upgrade/manifest | MIGRATION-PLAN, DEPLOYMENT | **Partial** |
| §5.1 User/shop/membership (profile, shop CRUD/settings, invite/remove, one OWNER) | Shop create/list/detail/settings implemented; profile/members absent F10 | slice4, phase2a settings | API (existing + planned members) | **Partial** |
| §5.2 Central catalog (categories/brands/products/variants/ingredients/images, search) | Tables all exist; read list + platform create only F12 | db catalog constraints, slice4 platform create | ERD, DICTIONARY, API | **Partial** |
| §5.3 Shop catalog + custom products (XOR, overrides, archive, images/R2) | Create/list implemented incl. metadata; edit/archive/image upload absent | slice2 XOR, assistant-demo create | API, SECURITY (R2) | **Partial** |
| §5.4 Pricing + history | `setPrice` + `price_history` atomic; history read endpoint absent | slice2 pricing | API | **Partial** |
| §5.5 Inventory ledger/balance/reversal/no-negative/reconciliation | Movements/balances/locking implemented; `damaged` missing F17; history/reconciliation/low-stock reads absent; reservation expiry D6 absent | slice2 inventory, phase2a stock | API | **Partial** |
| §5.6 Customers + addresses | Create/list implemented; edit/archive/address/search absent | slice2 address unique, slice4 customers | API | **Partial** |
| §5.7 Orders (draft/snapshot/transitions/history/number/idempotency) | Owner + public orders implemented; public idempotency absent F3; payment/fulfilment split absent F5 | slice2/4/6, phase2a | API | **Partial** |
| §5.8 Recorded payments/allocations/refunds | Implemented with caps + OWNER refunds; history reads absent | slice2/4 payments | API | **Partial** |
| §5.9 Basic finance | Categories/transactions implemented; reports/date-range absent | slice3/4 finance | API | **Partial** |
| §5.10 Plans/subscriptions/invoices/manual billing/entitlements | OD-06 plans seeded; status/limits/read-only enforced; invoice/payment services unexposed F11; public past-due D5 absent F4 | slice3 subscriptions, slice4 limits/read-only | GROUP-B, API | **Partial** |
| §5.11 Platform administration UI/API | Catalog create only F11 | slice4 platform | API planned platform | **Blocked** |
| §5.12 AI assistant (provider-neutral, grounded, quotas, fallback) | Deterministic grounded assistant implemented (D8 fallback is current behaviour); no `AiProvider`, quotas, usage accounting; variant-stock bug F15 | assistant-demo, phase2a assistant | API planned AI, SECURITY | **Partial** |
| §5.x Public storefront Phase 2A (D9 supersedes future-area note) | `/s/:slug`, `/public/shops/:slug*`, cart/checkout/slip/COD implemented; hardening gaps F3–F8 | phase2a 22, cart 6 | PHASE-2A-REPORT, API | **Partial** |
| §6 API engineering (layering, versioning, envelope, validation, pagination, headers, logs, health) | Layering/validation/error envelope present; gaps F16 | app, slice4/6 | API | **Partial** |
| §7 Frontend (Burmese-first, mobile, states, required areas) | Core shop + storefront areas present; account/members/platform/billing absent F19 | frontend 25 unit/empty-render | README, API | **Partial** |
| §8 R2 storage + privacy (export/retention/incident) | R2 unconfigured D7; slip base64 interim; no export/retention implementation | phase2a slip validation | SECURITY, DEPLOYMENT | **Blocked** |
| §9 Testing layers + mandatory security cases | 137+25 tests, PGlite; auth/CSRF/concurrency/E2E/Neon cases owed | tests/ inventory above | This audit | **Partial** |
| §10 Env separation, deployment, observability, backup/recovery | Render/Neon topology documented; staging/monitoring/restore owed F14 | — | DEPLOYMENT | **Partial** |
| §11 Repo hygiene + CI | Lockfiles, gitignore (checked/extended by this workstream), CI file written; push constraint F13 | CI jobs defined, run unverified | DEPLOYMENT, ci.yml header | **Partial** |
| §12 Acceptance | Checklist below | — | This audit | **Partial** overall |

## Acceptance checklist (Master Spec §12, honest baseline status)

### A. Account and access

- [ ] **Blocked** — Firebase removed from runtime/deps/config/docs
  (baseline: still present, F1; parallel work in flight)
- [ ] **Blocked** — Registration, verification, login, logout,
  reset, password change, session revocation work (planned contract
  in API.md; email delivery blocked D2)
- [ ] **Blocked** — Platform admin separately provisioned + MFA
  (provisioning table/guard exist; MFA absent)
- [x] **Implemented** — Role/permission checks enforced server-side
  for existing routes (membership, OWNER-only refunds/settings,
  platform guard, subscription gates); member/platform management
  permissions still to build with those APIs

### B. Tenancy and database

- [x] **Implemented** — Approved schema/migrations match
  implementation at baseline (37 tables, manifest checksums match);
  Drizzle↔SQL drift check still owed (F20)
- [x] **Implemented** — RLS enabled + forced on tenant-owned tables
  (all 37 tables, statically verified + db09 test)
- [ ] **Partial** — Runtime role cannot bypass RLS (role design +
  `SET LOCAL ROLE` verified in code/PGlite; Neon direct-SQL proof
  and rollback-retry fix F2 owed)
- [ ] **Partial** — Tenant context transaction-scoped and pool-safe
  (design correct; pooled-connection leak test on Neon owed)
- [ ] **Partial** — Two-tenant isolation + cross-tenant attack tests
  pass (PGlite/API level yes; Neon/concurrency/export paths owed)
- [ ] **Partial** — Clean-install + upgrade migrations pass
  (PGlite db09 yes; real Postgres/Neon staging owed)
- [ ] **Partial** — Money/currency invariants enforced (DB/service
  yes; safe-integer boundary F9 owed)

### C. Shop operations

- [ ] **Partial** — Shop create/list/settings work; member
  management missing (F10)
- [ ] **Partial** — Central catalog read + shop custom/central
  listing work; catalog management/search/archive/images missing
- [ ] **Partial** — Pricing + price history write work; history
  read missing
- [ ] **Partial** — Inventory ledger/balance/reversal work;
  concurrency proof, `damaged`, history/reconciliation reads,
  reservation expiry missing
- [ ] **Partial** — Customers create/list work; addresses/edit/
  archive/search missing
- [ ] **Partial** — Orders + status history work (owner + public);
  public idempotency and payment/fulfilment split missing
- [ ] **Partial** — Payment records/allocations/refunds/
  reconciliation work; history reads missing
- [ ] **Partial** — Finance records work; reports missing

### D. SaaS administration

- [ ] **Blocked** — Platform admin manages catalog/shops/plans/
  subscriptions/invoices/manual payments (catalog create only, F11)
- [ ] **Partial** — Plan limits + read-only enforced by backend for
  owner mutations; public-order past-due rejection (D5) and manager
  limit on invite owed
- [x] **Implemented** — No unapproved price/quota/trial/grace values
  invented (OD-06 values seeded as approved)
- [ ] **Partial** — Every privileged action audited (existing
  mutations audited; platform management actions don't exist yet;
  audit PII minimisation owed F18)

### E. AI capability

- [ ] **Partial** — Provider-neutral adapter disabled until approved
  provider (disabled by D8 and deterministic fallback live; adapter
  itself not built)
- [x] **Implemented** — DeepSeek not used by production runtime
  (no runtime AI dependency found)
- [ ] **Partial** — Facts/price/stock grounded in live authorized
  data (yes, except aggregate-variant stock F15 and 200-row cap)
- [ ] **Partial** — Usage limits, tenant isolation, fallback,
  human-confirmation safeguards (fallback + tenant scope yes;
  quotas/usage accounting no; assistant takes no consequential
  actions)

### F. Frontend

- [ ] **Partial** — Required screens use real APIs/data (core +
  storefront yes; account/members/platform/billing screens absent)
- [ ] **Partial** — Mobile/tablet/desktop usable (mobile-first
  design; no device/browser test evidence in repo)
- [x] **Implemented** — Burmese-first UX consistent (EN/MM toggle,
  Burmese error mapping; assistant replies Burmese)
- [ ] **Partial** — Loading/empty/error/permission states (present
  on main pages + empty-render tests; not uniformly verified)
- [ ] **Partial** — No fake actions/misleading success (none found
  in inspected pages; demo-seed in production F18 should be
  restricted so demo data is never mistaken for real data)

### G. Release quality

- [ ] **Partial** — Full automated suite passes (137+25 tests exist;
  not re-run in this workstream due to parallel edits — merging
  workstreams/CI must record exact counts)
- [ ] **Partial** — Frontend production build passes (dist exists;
  not rebuilt here to avoid writing outside owned files)
- [ ] **Blocked** — Security tests + dependency review pass
  (auth/CSRF/concurrency/Neon cases and dependency audit owed)
- [ ] **Blocked** — CI configured and green (workflow written by
  this workstream; owner/browser push + observed green run owed)
- [x] **Implemented** — Setup/API/security/deployment/backup docs
  current as of this workstream (README, API, SECURITY, DEPLOYMENT,
  this audit); older docs' stale parts flagged F21
- [ ] **Blocked** — Staging verification complete
- [x] **Implemented** — Production readiness blockers explicitly
  listed (DEPLOYMENT checklist + findings above)
- [ ] **Partial** — Production deployment complete only after owner
  authorization + smoke tests (Phase 2A reportedly deployed;
  next cutover requires fresh approval + smoke evidence)

## Blockers and next verification (after parallel merge)

1. Re-run full backend + frontend suites and frontend build on the
   merged tree; record exact counts; update this audit's statuses
   only with that evidence.
2. Auth: verify `/auth/*` contract vs API.md, cookie/CSRF/Origin
   behaviour cross-site on real browsers, Bernard/Moon password
   setup path, Firebase grep gate, rollback-retry regression (F2).
3. Public checkout: idempotency replay/conflict/concurrency,
   past-due rejection (D5), COD vs transfer states, reservation
   expiry 48h/7d races (D6), slip signature/R2 or interim acceptance
   (D7), shared rate limiting, money boundary, assistant variant
   stock (F3–F9, F15).
4. Members + platform admin + subscription billing APIs/UI with
   permission-matrix tests and admin MFA plan (F10, F11).
5. Owner/browser pushes `.github/workflows/ci.yml`; observe CI
   green on Node 20/22 including manifest check (F13).
6. Staging: Neon pooled RLS + restricted-role direct SQL, real
   concurrency, backup restore drill, monitoring/alerts (F14).
7. Email provider decision (D2) before claiming verification/reset
   readiness; R2 decision (D7) before claiming slip/image storage
   readiness; AI provider remains disabled (D8) until owner approves.

## Addendum — parallel work landed during this audit (not yet verified here)

At ~13:04–13:05 UTC the parallel workstreams landed, in this tree:
migrations `0014_first_party_auth.sql`, `0015_hardening.sql`,
`0016_members_platform.sql` (+ regenerated manifest, 16 total);
`src/auth/{password,session,csrf,email-service,auth-service,errors,
rate-limit,transaction-context}.js` with `verifier.js` reduced to an
`AuthError` re-export (no Firebase/Bearer path in `src/`);
`src/api/{auth,members,platform,shop-extras}-routes.js`;
`src/services/rate-limit.js`; frontend `auth.jsx`/`api.js` rewrites
(+ `api.test.js`); tests `auth.test.js` (23), `hardening.test.js`
(16), `members-platform.test.js` (19) by static count. Auth/member
paths match the planned contracts in `docs/API.md` (profile is
`PATCH /auth/profile`; members are keyed by `:userId`), and the
platform/shop-extras catalogue there was reconciled to the landed
files. Remaining Firebase references observed: `frontend/.env.example`
placeholders only.

This addendum does **not** upgrade any status above: this workstream
did not re-run the merged suites, inspect the new code in depth, or
verify deployment. The merging parent must do that and then update
the traceability/acceptance statuses with exact evidence.

## Files produced by this workstream

- `docs/reviews/MASTER-AUDIT.md` (this file, new)
- `.github/workflows/ci.yml` (new; owner/browser push required)
- `README.md` (rewritten: setup/env/run/test/architecture/auth/
  deployment blockers)
- `docs/API.md` (new: existing catalogue + planned auth/members/
  platform/AI contracts)
- `docs/SECURITY.md` (new: auth/session/CSRF/RLS/threat model)
- `docs/DEPLOYMENT.md` (new: Render/Neon/R2/email/AI config,
  blockers, rollback, backup)
- `.gitignore` (checked; added `.envrc`, `.vite/`, `.DS_Store`,
  dump/backup patterns — existing node_modules/.env/dist/coverage/
  log rules were already correct, incl. `frontend/dist` and
  `frontend/.env.local` coverage)

No code, frontend, migrations or `package.json` were edited by this
workstream.

## Integration addendum (2026-12-19, merged local)

All five workstreams landed and integrated (members/platform/extras mounted in createApp; phase2a COD + rate-limit assertions updated to 0015 semantics; Platform UI payloads aligned to backend contracts). Verified: backend 201/201 (12 files), frontend 38/38 (6 files), frontend build pass, manifest 16 migrations, Firebase runtime grep clean. See MASTER-REPORT.md for implemented vs blocked. Staging/prod/CI-green remain unverified.
