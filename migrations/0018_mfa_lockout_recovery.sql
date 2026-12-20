-- COSMATIC 0018 — Platform MFA lockout + recovery codes (P0-5 / BE-04).
-- Additive only. Apply BEFORE deploying code that reads these
-- columns (getAdminRow selects them on every MFA path).
--
-- platform_admins.mfa_failed_attempts / mfa_locked_until:
-- persisted consecutive-failure lockout (5 failures -> 15 minute
-- lock, policy in src/services/platform-admin.js). State lives on
-- the admin row so recreating a session does not reset it.
--
-- platform_admin_mfa_recovery_codes: one-time recovery codes,
-- issued at MFA enrollment verification / regenerate and stored
-- ONLY as SHA-256 hashes of the normalized code (the plaintext is
-- returned once by the API). used_at stamps consumption; a code
-- can never be used twice. No cosmatic_readonly grant: hashes of
-- live recovery codes are credential material and stay out of
-- the readonly surface entirely.

ALTER TABLE platform_admins
  ADD COLUMN IF NOT EXISTS mfa_failed_attempts integer NOT NULL DEFAULT 0
    CONSTRAINT platform_admins_mfa_failed_attempts_check
    CHECK (mfa_failed_attempts >= 0),
  ADD COLUMN IF NOT EXISTS mfa_locked_until timestamptz;

CREATE TABLE IF NOT EXISTS platform_admin_mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_admin_id uuid NOT NULL
    REFERENCES platform_admins (id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_admin_mfa_recovery_codes_unique
    UNIQUE (platform_admin_id, code_hash)
);

CREATE INDEX IF NOT EXISTS platform_admin_mfa_recovery_codes_live_idx
  ON platform_admin_mfa_recovery_codes (platform_admin_id)
  WHERE used_at IS NULL;

-- RLS + grants: platform-only, same pattern as platform_admins
-- (0004). Deliberately NO grant to cosmatic_readonly.
ALTER TABLE platform_admin_mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admin_mfa_recovery_codes FORCE ROW LEVEL SECURITY;

CREATE POLICY platform_only ON platform_admin_mfa_recovery_codes
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE, DELETE ON
  platform_admin_mfa_recovery_codes
TO cosmatic_app;

GRANT ALL ON
  platform_admin_mfa_recovery_codes
TO cosmatic_migrator;
