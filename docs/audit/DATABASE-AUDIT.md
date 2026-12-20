# COSMATIC Database Audit (Part 1, read-only)

- Date: 2026-12-20. Scope: Neon production via HTTPS SQL endpoint, SELECT-only queries using `DATABASE_MIGRATION_URL` from local `.env` (value never printed). No prod changes.
- Prior docs read first: `docs/reviews/CURRENT-*`, `docs/reviews/P0-*`. Claims below re-verified, not assumed. Where they differ, this doc wins for infra/DB state at audit time.
- Local tree has no `.git`; stated HEAD `77267b5` is **verified as the live Render deploy commit** for both services (see DEPLOYMENT-AUDIT.md), not via local git.

## Verified (production, 2026-12-20)

- PostgreSQL 18.7, database `neondb`, region suffix `ap-southeast-1.aws.neon.tech`, DB size 12 MB. Connecting user for both `DATABASE_URL` (pooled host) and `DATABASE_MIGRATION_URL` (direct host) is `neondb_owner`; both URLs carry `sslmode`.
- **44 tables** in `public` (only non-system schema), 0 views/sequences. List: audit_logs, auth_tokens, brands, categories, currencies, customer_addresses, customers, financial_categories, financial_transactions, idempotency_keys, ingredients, inventory_balances, inventory_movements, order_items, order_status_history, orders, payment_allocations, payments, platform_admin_mfa_recovery_codes, platform_admins, price_history, product_images, product_ingredients, product_prices, product_variants, products, rate_limit_buckets, refunds, shop_ai_settings, shop_invites, shop_members, shop_product_images, shop_product_variants, shop_products, shop_settings, shops, subscription_invoices, subscription_payments, subscription_plans, subscriptions, system_events, user_identities, user_sessions, users.
- **RLS enabled + FORCE on 44/44 tables.** 56 policies covering 44/44 tables (ALL 42, SELECT 10, INSERT 2, UPDATE 1, DELETE 1), all `TO public` (role restriction comes from grants + `SET LOCAL ROLE cosmatic_app`, see DATABASE-SECURITY.md).
- **141 indexes** on 44 tables, all valid+ready. Constraints: 44 PK, 76 FK, 31 unique, 73 check, 296 not-null.
- Extensions: `pgcrypto` 1.4, `pg_trgm` 1.6, `plpgsql` 1.0, **`vector` 0.8.7 (drift: no migration 0001–0018 creates it; unused by code)**.
- Row counts (counts only): shops 3, products (central) 100, shop_products 112, orders 2, users 2, shop_members 3, platform_admins **0**, platform_admin_mfa_recovery_codes 0, user_sessions 2, auth_tokens 1, product_images 0, shop_product_images 9. Orders with slip URL/key: 0/0.
- Migration spot-check vs 0001–0018: **0018 is applied in prod** (`platform_admin_mfa_recovery_codes` exists; `platform_admins.mfa_failed_attempts/mfa_locked_until/mfa_secret_encrypted` present) — this supersedes P0-PRODUCTION-READINESS.md ("apply migration 0018" is done). Also present: `orders.payment_slip_storage_key/payment_method/payment_status`, `shops.payment_info`, `shop_products.is_published`, `shop_product_images` (15 cols). 44 `CREATE TABLE` in 0001–0018 = 44 prod tables: no table-level mismatch found.
- SHA-256 of local migrations 0001–0018 match `docs/MIGRATION-MANIFEST.md` as read at audit start (18 migrations).
- **No migration ledger table in prod** (no `%migration%`/`%drizzle%`/`%schema_version%` table in any schema). Applied-state is inferred from schema shape only — the BE-11/P1 gap from CURRENT audits is confirmed live.
- Note: during this audit a local `migrations/0019_migration_ledger.sql` + `scripts/migrate-ledger.js` appeared (concurrent work, 01:28 MMT) and the manifest was regenerated to 19 entries. 0019 is **not applied in prod** (44 tables, no ledger) and was out of this audit's 0001–0018 scope; do not treat it as deployed.

## Findings

1. **P1 — No applied-migration ledger.** Cannot prove from prod which files ran, in what order, or detect a partially applied file. Mitigation in progress locally (0019, unapplied, owner approval required).
2. **P2 — `vector` extension drift.** Installed but not in migrations/code. Either document as intentional (future embeddings) or drop in a future approved migration; a fresh rebuild from migrations will not reproduce prod exactly.
3. **P2 — Owner-owned everything.** All 44 tables owned by `neondb_owner` (BYPASSRLS login role, also the runtime/migration connecting user). RLS safety depends entirely on every code path doing `SET LOCAL ROLE cosmatic_app` (verified in `src/db/tenant-context.js`, `src/auth/transaction-context.js`); any query outside those helpers runs bypassing RLS. See DATABASE-SECURITY.md.
4. **P3 — Tiny data, pilot scale.** 12 MB, 3 shops/2 orders. No capacity/performance conclusion is possible; index count (141) is generous for this size.

## Unverified / blocked

- Backup/PITR retention and restore: not checked (no Neon API audit in scope) — **unverified**, see DISASTER-RECOVERY.md.
- Full column-by-column diff Drizzle schema vs prod: spot-check only. CURRENT audit claimed 43/43 at bfbc035; now 44/44 with 0018.
- Query performance, connection pooling behaviour under load, Neon branch state: unverified.
