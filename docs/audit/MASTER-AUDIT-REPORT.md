# COSMATIC Master Audit Report (2026-12-20)

Verdict: **LIMITED PILOT READY** — COD pilot with known shops; not public/paid launch.

## Verified
- Prod commit 77267b5 live (Render api+web, singapore/free), health/storefront/public API 200.
- Neon PG18.7: 44 tables, RLS ENABLE+FORCE 44/44, 56 policies, 141 indexes, checksums 0001–0018 match, migration 0018 applied.
- R2 env complete incl. R2_SLIP_BUCKET; slips private prefix + 5-min presigned GET in code; 0 slip orders (unexercised).
- Tests after local fixes: backend 259/259, frontend 73/73, build pass.
- Firebase/TypeScript/DeepSeek runtime: zero (grep).

## Critical / P1 open
- Email provider absent: verification/reset/invite dead in prod; self-serve launch blocker.
- Runtime DB connection is neondb_owner (BYPASSRLS); RLS depends on SET LOCAL ROLE in code.
- cosmatic_readonly SELECT overexposure (MFA secret enc, invite token hash, slip/customer PII) — NOLOGIN today, narrow before any login.
- MFA_ENCRYPTION_KEY missing on Render; 0 platform admins provisioned.
- KBZPay/WavePay numbers null: transfer checkout unusable until owner sets.
- No migration ledger in prod (0019 + ledger script local, pending approval).
- Backup/PITR restore never drilled; CI workflow local, GitHub-green unverified; npm audit blocked (registry 403), vulns unverified.
- vector extension drift in prod (not in migrations/code).

## Local fixes this audit
Migration ledger 0019+script, reservation-expiry scheduler, security headers, query caps, image URL scheme validation, finance date 400, .env.example sync. +12 backend tests.

Detail: sibling files in docs/audit/ and docs/operations/.
