-- COSMATIC 0016 — Members invites, platform-admin MFA, AI settings.
-- Workstream C (spec §5.1, §5.6, §5.9–§5.11, §3.4).
-- Additive only. Assumes 0014 (first-party auth, users.email) and
-- 0015 have been applied before this in production ordering, but
-- nothing here references users.email, so this migration also
-- applies cleanly on the pre-0014 schema (used by local tests).
--
-- shop_invites: invite tokens are stored ONLY as SHA-256 hashes.
-- The plaintext token is returned once by the API in non-production
-- (no email delivery adapter yet) and must be delivered out-of-band
-- in production until an email adapter lands.
--
-- platform_admins MFA: TOTP secret must be recoverable to verify
-- codes, so it cannot be hashed. mfa_secret_encrypted holds an
-- AES-256-GCM ciphertext (key: MFA_ENCRYPTION_KEY env, server-side
-- only) in production; enrollment is refused in production when
-- that key is unset. Non-production may store a 'plain:' prefixed
-- secret for local development. Encryption-at-rest beyond this
-- (KMS/HSM) is a documented blocker — see src/services/totp.js.
-- mfa_last_counter prevents TOTP replay within a time window.

CREATE TABLE shop_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE RESTRICT,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'MANAGER'
    CONSTRAINT shop_invites_role_check CHECK (role IN ('MANAGER')),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CONSTRAINT shop_invites_status_check
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  accepted_by_user_id uuid REFERENCES users (id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_invites_shop_id_unique UNIQUE (shop_id, id)
);

-- One live invite per (shop, email); re-inviting supersedes the old.
CREATE UNIQUE INDEX shop_invites_one_pending_per_email
  ON shop_invites (shop_id, lower(email))
  WHERE status = 'pending';
CREATE INDEX shop_invites_shop_status_idx
  ON shop_invites (shop_id, status, expires_at);

ALTER TABLE platform_admins
  ADD COLUMN mfa_secret_encrypted text,
  ADD COLUMN mfa_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN mfa_enabled_at timestamptz,
  ADD COLUMN mfa_last_counter bigint;

-- Per-shop AI assistant settings (spec §5.12). Provider stays NULL
-- (disabled) until the owner selects one; no provider is invented
-- or defaulted here.
CREATE TABLE shop_ai_settings (
  shop_id uuid PRIMARY KEY REFERENCES shops (id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT false,
  provider text,
  model text,
  daily_message_limit integer
    CONSTRAINT shop_ai_settings_limit_check
    CHECK (daily_message_limit IS NULL OR daily_message_limit >= 0),
  updated_by_user_id uuid REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Platform audit search (action / actor / time) indexes.
CREATE INDEX audit_logs_action_created_idx
  ON audit_logs (action, created_at DESC);
CREATE INDEX audit_logs_actor_created_idx
  ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX audit_logs_created_idx
  ON audit_logs (created_at DESC);

-- ------------------------------------------------------------------
-- RLS + grants (same tenant/platform pattern as 0004/0008/0011).
-- shop_invites / shop_ai_settings: TENANT (shop_id = app.shop_id)
-- or platform context. Invite acceptance is a trusted server flow
-- that looks the invite up by token hash in platform context after
-- authentication + email match (see src/api/members-routes.js);
-- client input never sets the platform flag.
-- ------------------------------------------------------------------
ALTER TABLE shop_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_invites FORCE ROW LEVEL SECURITY;
ALTER TABLE shop_ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_ai_settings FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON shop_invites
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON shop_ai_settings
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON
  shop_invites, shop_ai_settings
TO cosmatic_app;

GRANT SELECT ON
  shop_invites, shop_ai_settings
TO cosmatic_readonly;

GRANT ALL ON
  shop_invites, shop_ai_settings
TO cosmatic_migrator;
