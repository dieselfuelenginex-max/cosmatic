# Migration Ledger Deployment

State: prod has 0001-0018 applied by hand, no ledger table (verified read-only).
0019 is additive + idempotent (CREATE TABLE IF NOT EXISTS, RLS platform-only,
app SELECT-only, no readonly grant).

Safety properties (tests/audit-part2.test.js, passing):
- Advisory lock 727001 serializes concurrent runners.
- Each migration + ledger row in one transaction.
- Checksum mismatch / unknown ledger row aborts before applying.
- Non-empty DB + empty ledger REFUSES without explicit baseline — historical
  migrations cannot silently rerun or be skipped.

## Production procedure (owner approval required, in order)
1. Confirm recovery point (see backup doc) — history retention is only 6h.
2. `node scripts/migrate-ledger.js --baseline-through=0018`
   Records 0001..0018 name+SHA-256 WITHOUT executing them.
   Caveat: runner uses direct pg (DATABASE_MIGRATION_URL); VM direct 5432 is
   blocked, so run from an environment with direct Neon access, or adapt to
   HTTPS batch with identical semantics first. Do not improvise on prod.
3. Verify ledger has 18 rows; spot-check checksums vs docs/MIGRATION-MANIFEST.md.
4. `node scripts/migrate-ledger.js` — applies only 0019.
5. Re-run: must be a no-op. Verify 45 tables, RLS FORCE 45/45.

Rollback: ledger is additive; dropping schema_migrations returns to today's
state and touches no business data. Never edit applied migration files.

Classification: READY FOR PRODUCTION, REQUIRES OWNER APPROVAL.
