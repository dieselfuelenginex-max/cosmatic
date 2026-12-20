# COSMATIC Database Security (Part 1, read-only)

Date: 2026-12-20. Evidence: SELECT-only catalog queries on Neon prod (see DATABASE-AUDIT.md). No changes made.

## Roles — verified

| Role | Login | BypassRLS | Super | CreateDB/Role | Notes |
|---|---|---|---|---|---|
| `cosmatic_app` | no | no | no | no | Runtime role via `SET LOCAL ROLE` per transaction |
| `cosmatic_migrator` | no | no | no | no | DDL-intended; in practice migrations connect as owner |
| `cosmatic_readonly` | no | no | no | no | No login path exists today |
| `neondb_owner` | **yes** | **yes** | no | yes/yes | Owns all 44 tables; member of app+migrator+readonly; connecting user for both `DATABASE_URL` and `DATABASE_MIGRATION_URL` |

- No `cosmatic_owner` role exists. `pg_database_owner` is a system role.
- Memberships: only `neondb_owner` ∈ {cosmatic_app (×2 rows), cosmatic_migrator, cosmatic_readonly}. That membership is what lets the API `SET LOCAL ROLE cosmatic_app`.
- **Risk (P1):** the credential on Render (`DATABASE_URL`) is the BYPASSRLS owner. RLS is enforced only because app code drops to `cosmatic_app` in transaction helpers. A future code path querying the pool directly, or a leaked `DATABASE_URL`, bypasses all tenant isolation and can DDL. Long-term fix: dedicated LOGIN app role with NOBYPASSRLS + membership only in `cosmatic_app`; owner credential only for migrations, off Render.

## Grants — verified

- No table grants to `PUBLIC` (0). Schema `public`: USAGE to PUBLIC + app/migrator/readonly (normal; table grants are the gate).
- `cosmatic_app`: SELECT+INSERT on 44/44; UPDATE+DELETE on 40/44. Append-only (no UPDATE/DELETE): audit_logs, inventory_movements, order_status_history, price_history. No grantable (WITH GRANT OPTION) privileges anywhere.
- `cosmatic_migrator` and `neondb_owner`: ALL (incl. TRUNCATE/TRIGGER/REFERENCES/MAINTAIN) on 44/44.
- `cosmatic_readonly`: table SELECT on 38/44. No table SELECT on: auth_tokens, platform_admin_mfa_recovery_codes, rate_limit_buckets, shop_product_images, user_sessions, users (users narrowed to 7 non-secret columns by 0014 — verified in column grants).
- Default ACLs: only Neon `cloud_admin` defaults (neon_superuser); no app-level default grants — new tables get no app grants until a migration grants them (fail-closed, but a forgotten GRANT breaks features, not security).

## Finding: readonly overexposure (P1 if ever given login; P2 today)

Table-level SELECT granted before secret columns existed now exposes, to `cosmatic_readonly` (372 column grants total): `platform_admins.mfa_secret_encrypted`, `shop_invites.token_hash`, `orders.payment_slip_url` + `payment_slip_storage_key` + `customer_phone` + `shipping_address`, `customers.email/phone`, `customer_addresses.address_text/phone`, `audit_logs.before_data/after_data`, `idempotency_keys.request_hash`. This confirms the CURRENT-audit "readonly overexposure" theme with live evidence. Today readonly is NOLOGIN and only the owner can assume it, so exploitability is low; **before any readonly login/analytics use, narrow these to column grants** (pattern already used for `users` in 0014) in an approved migration.

## RLS posture — verified

44/44 tables ENABLE+FORCE, 56 policies, every table has ≥1 policy (fail-closed default). Policies are `TO public`, so protection = grants + SET LOCAL ROLE + policy predicates using `app.*` settings. Policy predicate correctness was covered by local tests in CURRENT/P0 audits (not re-run here); live tenant-isolation probing was out of scope (would need writes/logins).

## Unverified

- Neon-side controls: IP allowlist, branch protection, PITR window, audit logging, password rotation — not checked.
- Whether any other login roles exist beyond cosmatic*/owner pattern (only those + system were queried).
- TLS: URLs carry `sslmode` (verified present, value not recorded); server-side `ssl` enforcement unverified.
