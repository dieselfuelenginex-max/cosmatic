-- COSMATIC 0019 — Migration ledger (audit BE-11). Additive only.
-- DO NOT apply to production without owner approval. The ledger
-- runner (scripts/migrate-ledger.js) bootstraps this same table
-- before applying pending migrations, so this file is idempotent
-- whether it runs via the ledger runner or by hand.
--
-- schema_migrations records every applied migration file with its
-- SHA-256 checksum so edited/renamed applied files are detected
-- and only pending files run, under an advisory lock.
-- No cosmatic_readonly grant; app role is SELECT-only.

CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  checksum text NOT NULL
    CONSTRAINT schema_migrations_checksum_check
    CHECK (checksum ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE schema_migrations FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'schema_migrations'
       AND policyname = 'platform_only'
  ) THEN
    CREATE POLICY platform_only ON schema_migrations
      USING (current_setting('app.is_platform_admin', true) = 'true')
      WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');
  END IF;
END $$;

REVOKE ALL ON schema_migrations FROM PUBLIC;
GRANT SELECT ON schema_migrations TO cosmatic_app;
GRANT ALL ON schema_migrations TO cosmatic_migrator;
