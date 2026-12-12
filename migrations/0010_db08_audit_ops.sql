-- COSMATIC Slice 3 — DB-08 audit + operations
-- (DATABASE-DICTIONARY.md §13-14).

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid REFERENCES shops(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  before_data jsonb,
  after_data jsonb,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_shop_created_idx
  ON audit_logs (shop_id, created_at);
CREATE INDEX audit_logs_entity_idx
  ON audit_logs (entity_type, entity_id);

CREATE TABLE system_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  severity text NOT NULL
    CONSTRAINT system_events_severity_check
    CHECK (severity IN ('info', 'warning', 'error', 'critical')),
  source text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  correlation_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX system_events_type_created_idx
  ON system_events (event_type, created_at);
CREATE INDEX system_events_severity_created_idx
  ON system_events (severity, created_at);

CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT idempotency_keys_scope_key_unique
    UNIQUE (scope, idempotency_key)
);
CREATE INDEX idempotency_keys_expires_idx
  ON idempotency_keys (expires_at);
