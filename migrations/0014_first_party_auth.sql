-- COSMATIC first-party auth (Firebase removal, Workstream A)
--
-- Additive only. Legacy users keep their id, memberships and
-- user_identities rows (retained for traceability / future external
-- identities; no longer a runtime login path). A legacy user gains
-- access by having an email assigned out-of-band and completing the
-- password-reset (password setup) flow; no password is invented for
-- them and no email is backfilled here.
--
-- email/password_hash/email_verified_at are nullable for legacy rows.
-- citext is not enabled, so case-insensitive email uniqueness uses a
-- lower(email) unique index plus a lowercase storage check (the app
-- normalizes email to lowercase before every lookup/insert).
--
-- user_sessions / auth_tokens store SHA-256 hashes only, never raw
-- secrets. rate_limit_buckets is the shared (Postgres-backed) fixed
-- window limiter for auth endpoints; bucket_key is a SHA-256 hash of
-- scope+identifier so emails/IPs are not stored in clear.
--
-- RLS: all three new tables are platform-only (same shape as
-- user_identities in 0004 / idempotency_keys in 0011): only trusted
-- server code in platform context may touch them. Grants follow the
-- 0004/0008/0011 pattern for cosmatic_app/cosmatic_migrator, except
-- cosmatic_readonly gets NO access to session/token/bucket hashes,
-- and its pre-existing table-wide SELECT on users is narrowed to
-- non-secret columns so password_hash is never readable by it.

ALTER TABLE users
  ADD COLUMN email text,
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN password_hash text,
  ADD COLUMN password_changed_at timestamptz;

ALTER TABLE users
  ADD CONSTRAINT users_email_lowercase_check
    CHECK (email IS NULL OR (email = lower(email) AND length(email) BETWEEN 3 AND 254));

CREATE UNIQUE INDEX users_email_lower_unique
  ON users (lower(email))
  WHERE email IS NOT NULL;

CREATE TABLE user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csrf_token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  CONSTRAINT user_sessions_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX user_sessions_user_idx ON user_sessions (user_id);
CREATE INDEX user_sessions_expires_idx ON user_sessions (expires_at);

CREATE TABLE auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose text NOT NULL
    CONSTRAINT auth_tokens_purpose_check
    CHECK (purpose IN ('email_verification', 'password_reset')),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT auth_tokens_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX auth_tokens_user_purpose_idx ON auth_tokens (user_id, purpose);
CREATE INDEX auth_tokens_expires_idx ON auth_tokens (expires_at);

CREATE TABLE rate_limit_buckets (
  bucket_key text NOT NULL,
  window_start timestamptz NOT NULL,
  hit_count integer NOT NULL DEFAULT 1
    CONSTRAINT rate_limit_buckets_count_check CHECK (hit_count > 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_key, window_start)
);

CREATE INDEX rate_limit_buckets_expires_idx ON rate_limit_buckets (expires_at);

-- ------------------------------------------------------------------
-- RLS: enable + force, platform-only policies
-- ------------------------------------------------------------------
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_buckets FORCE ROW LEVEL SECURITY;

CREATE POLICY platform_only ON user_sessions
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY platform_only ON auth_tokens
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY platform_only ON rate_limit_buckets
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

-- ------------------------------------------------------------------
-- Grants
-- ------------------------------------------------------------------
REVOKE ALL ON user_sessions, auth_tokens, rate_limit_buckets FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  user_sessions, auth_tokens, rate_limit_buckets
TO cosmatic_app;

GRANT ALL ON
  user_sessions, auth_tokens, rate_limit_buckets
TO cosmatic_migrator;

-- Narrow readonly access to users: no password_hash (or future secret
-- columns) for the read-only role. RLS self_or_platform still applies.
REVOKE SELECT ON users FROM cosmatic_readonly;
GRANT SELECT (id, display_name, email, email_verified_at, status, created_at, updated_at)
  ON users TO cosmatic_readonly;
