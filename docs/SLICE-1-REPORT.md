# COSMATIC — Slice 1 Report (DB-01 … DB-03)

> **Date:** 2026-12-12  
> **Authorization:** Bernard authorized Slice 1 local implementation
> on 2026-12-12  
> **Scope held:** local code only — no GitHub repo/push, no
> Neon/production database, no deploy, no frontend, no DB-04..DB-09

## 1. Built

### Project setup
- `package.json` (ESM, private), `.gitignore`, `.env.example`
  (placeholders only), `drizzle.config.js`, `vitest.config.js`
- Dependencies installed with npm: express 4.22.3,
  drizzle-orm 0.44.7, drizzle-kit 0.31.11, pg 8.23.1,
  zod 3.25.76; dev: vitest 3.2.7, @electric-sql/pglite 0.2.17

### Application skeleton (`src/`)
- `app.js` — Express app factory, `GET /health`, JSON 404/500
- `index.js` — entry point (verified: boots, /health responds)
- `config/env.js` — Zod env validation
- `db/client.js` — lazy pg Pool + Drizzle client
- `db/tenant-context.js` — one transaction on one connection,
  transaction-local `app.shop_id` / `app.user_id` /
  `app.is_platform_admin` via `set_config(..., true)`

### Drizzle schema (`src/db/schema/`, by domain)
Exactly 14 tables:
- DB-01: `currencies`
- DB-02: `users`, `user_identities`, `shops`, `shop_members`,
  `shop_settings`, `platform_admins`
- DB-03: `categories`, `brands`, `products`, `product_variants`,
  `ingredients`, `product_ingredients`, `product_images`

Dictionary-faithful: `name_my`/`description_my`, status/role CHECKs,
partial unique active OWNER, SKU/barcode partial uniques,
one-primary-image partial unique, category slug unique per parent
(including root), composite FK image→variant-of-same-product,
`(shop_id, id)` uniques for later composite FKs, ON DELETE RESTRICT.

### Migrations (`migrations/`, hand-numbered SQL)
- `0001_db01_foundation.sql` — pgcrypto (guarded), roles
  `cosmatic_app` / `cosmatic_migrator` / `cosmatic_readonly`
  (NOLOGIN, NOBYPASSRLS; ops sets LOGIN/password per environment),
  currencies + idempotent seed (MMK/USD/THB/SGD exponent 2,
  JPY exponent 0)
- `0002_db02_auth_tenancy.sql` — 6 tables + constraints/indexes
- `0003_db03_central_catalog.sql` — 7 tables + constraints/indexes
- `0004_rls_grants.sql` — ENABLE + FORCE RLS on all 14 tables,
  policies per security doc (TENANT, GLOBAL_READ + platform write,
  SELF users, PLATFORM tables), grants (app DML, readonly SELECT,
  migrator ALL, PUBLIC revoked). No append-only tables exist in
  this slice.

Migrations are hand-written rather than drizzle-kit-generated so the
DB-01/02/03 stage split and custom RLS SQL stay explicit and
reviewable; `drizzle.config.js` is in place for future generation.

## 2. Test results

No local PostgreSQL server exists on this VM, so tests run the real
migration SQL on **PGlite** (PostgreSQL compiled to WASM), switch to
the `cosmatic_app` role with `SET LOCAL ROLE`, and set
transaction-local context exactly as production code will.

```text
Test Files  2 passed (2)
     Tests  26 passed (26)
```

Covered:
- Migrations apply cleanly; exactly the 14 Slice 1 tables exist
- Seed currencies present; MMK exponent 2, JPY exponent 0; idempotent
- Roles exist, none has BYPASSRLS
- Tenant isolation: shop A context reads only shop A
  members/settings/shop; filtering for shop B returns 0 rows;
  inserting a member into shop B is rejected by RLS
- No context → 0 tenant rows (fail-closed)
- SELF policy: user reads only own row
- PLATFORM tables invisible without platform context
- Global catalog + currencies readable by app role;
  write rejected without platform context, allowed with it
- One-active-OWNER partial unique; removed owner frees the slot
- `user_identities (provider, provider_uid)` unique
- Role CHECK constraint; SKU/barcode partial uniques (NULLs allowed);
  category slug unique at root; one primary image;
  image variant must belong to same product
- App: /health 200, 404 JSON, env defaults + invalid PORT rejected,
  Drizzle schema exports exactly 14 tables
- `node --check` on all JS files; entry point boots and serves /health

## 3. Deviations / decisions worth noting

1. **NULLIF in RLS policies.** The security doc's literal
   `current_setting('app.shop_id', true)::uuid` raises a cast error
   when the setting is unset, because PostgreSQL returns `''`
   (empty string), not NULL, for unset custom settings. Policies use
   `NULLIF(current_setting(...), '')::uuid` to achieve the doc's
   intended fail-closed 0-rows behavior. Verified by test.
2. **pgcrypto guarded.** PGlite does not ship pgcrypto;
   `gen_random_uuid()` is core since PostgreSQL 13, so extension
   creation is wrapped in an exception handler with a NOTICE.
   On Neon the extension will be created normally.
3. **Platform context on tenant tables.** Tenant policies also allow
   `app.is_platform_admin = 'true'` for support/admin flows. The flag
   is set only by trusted server code, never from client input.
4. **Shop currency immutability (OD-04)** is not a DB trigger in
   Slice 1, because the approved design allows an audited
   platform-admin correction before financial activity. Application
   layer must enforce it when shop update endpoints are built.
5. **Auth identity lookup** needs platform (system) context after
   Firebase token verification, since `user_identities` is a
   PLATFORM table. Firebase integration itself is not in Slice 1.

## 4. Limitations — not yet verified

- **PGlite ≠ Neon.** RLS over Neon pooled connections is still
  UNTESTED (security doc §5.1 warning stands). Must be tested
  against a real Neon branch before tenant isolation is claimed
  in production (DB-02/DB-09 gate).
- No real PostgreSQL server test (clean install / upgrade path on a
  server, EXPLAIN/index usage, backup restore) — DB-09 items.
- Drizzle schema and hand-written SQL are kept in sync manually;
  no automated drift check yet.
- No API routes beyond /health; no auth, no frontend.

## 5. Next gate

DB-04 (shop catalog + pricing) and everything after it require
**new explicit authorization** from Bernard. Nothing in DB-04..DB-09
was built.
