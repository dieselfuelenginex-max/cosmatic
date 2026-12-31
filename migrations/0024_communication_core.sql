-- GLOVERA 0024 — Communication Phase 1 core (additive only).
-- Shop-owned channel config, identities, conversations, messages
-- and delivery outbox, plus platform-scoped webhook idempotency.
-- No provider is connected by this migration; page tokens are
-- stored AES-256-GCM encrypted (app layer) and never returned.
CREATE TABLE IF NOT EXISTS shop_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('telegram','messenger')),
  status text NOT NULL DEFAULT 'disabled'
    CHECK (status IN ('disabled','enabled','disconnected','error')),
  -- 128-bit random, base64url (22 chars); rotatable by the owner.
  -- Grants customer chat routing only, never owner rights.
  deep_link_code text UNIQUE
    CHECK (deep_link_code IS NULL OR length(deep_link_code) >= 22),
  page_id text UNIQUE,
  page_token_encrypted text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(settings) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, channel),
  UNIQUE (shop_id, id),
  CHECK (channel = 'messenger' OR (page_id IS NULL AND page_token_encrypted IS NULL))
);
CREATE INDEX IF NOT EXISTS shop_channels_shop_idx
  ON shop_channels (shop_id, channel);

CREATE TABLE IF NOT EXISTS channel_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('telegram','messenger')),
  external_user_id text NOT NULL CHECK (length(trim(external_user_id)) > 0),
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','owner')),
  user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  display_name text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  UNIQUE (shop_id, channel, external_user_id),
  FOREIGN KEY (shop_id, channel)
    REFERENCES shop_channels(shop_id, channel) ON DELETE RESTRICT,
  CHECK (role <> 'owner' OR user_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS channel_identities_shop_idx
  ON channel_identities (shop_id, channel, role);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('telegram','messenger')),
  identity_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','handoff','closed')),
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, identity_id)
    REFERENCES channel_identities(shop_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_one_active_per_identity
  ON conversations (shop_id, identity_id) WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS conversations_shop_status_idx
  ON conversations (shop_id, status, last_message_at DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  conversation_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('telegram','messenger')),
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  sender_type text NOT NULL
    CHECK (sender_type IN ('customer','ai','human','system')),
  body text NOT NULL CHECK (length(body) <= 10000),
  provider_message_id text,
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','queued','sent','failed')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, conversation_id)
    REFERENCES conversations(shop_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS messages_provider_id_unique
  ON messages (shop_id, channel, provider_message_id)
  WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_conversation_idx
  ON messages (shop_id, conversation_id, created_at);

-- Platform-scoped webhook idempotency. Payload itself is never
-- stored (may carry PII); only its SHA-256 hex digest.
CREATE TABLE IF NOT EXISTS webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('telegram','messenger')),
  provider_event_id text NOT NULL CHECK (length(trim(provider_event_id)) > 0),
  shop_id uuid REFERENCES shops(id) ON DELETE RESTRICT,
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','processed','failed','ignored')),
  error_code text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX IF NOT EXISTS webhook_events_shop_idx
  ON webhook_events (shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS webhook_events_status_idx
  ON webhook_events (status, created_at);

-- Delivery outbox: written in the same transaction as the domain
-- change (e.g. order), sent after commit by a future worker, so a
-- provider failure can never block checkout.
CREATE TABLE IF NOT EXISTS communication_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('telegram','messenger')),
  kind text NOT NULL CHECK (kind IN
    ('order_notification','owner_notification','message_reply','generic')),
  recipient_identity_id uuid,
  conversation_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(payload) = 'object'),
  dedupe_key text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sending','sent','failed','dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  provider_message_id text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, recipient_identity_id)
    REFERENCES channel_identities(shop_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (shop_id, conversation_id)
    REFERENCES conversations(shop_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS communication_delivery_dedupe_unique
  ON communication_delivery_logs (shop_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS communication_delivery_queue_idx
  ON communication_delivery_logs (status, next_retry_at)
  WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS communication_delivery_shop_idx
  ON communication_delivery_logs (shop_id, created_at DESC);

-- RLS: shop-owned tables use the tenant policy (as 0023);
-- webhook_events is platform-admin only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shop_channels','channel_identities','conversations',
                           'messages','communication_delivery_logs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (shop_id = NULLIF(current_setting(''app.shop_id'', true), '''')::uuid
             OR current_setting(''app.is_platform_admin'', true) = ''true'')
         WITH CHECK (shop_id = NULLIF(current_setting(''app.shop_id'', true), '''')::uuid
             OR current_setting(''app.is_platform_admin'', true) = ''true'')', t);
  END LOOP;
END $$;

ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON webhook_events;
CREATE POLICY platform_only ON webhook_events
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

REVOKE ALL ON shop_channels, channel_identities, conversations, messages,
  webhook_events, communication_delivery_logs FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_readonly') THEN
    EXECUTE 'REVOKE ALL ON shop_channels, channel_identities, conversations, messages, webhook_events, communication_delivery_logs FROM cosmatic_readonly';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON shop_channels, channel_identities, conversations, messages, webhook_events, communication_delivery_logs TO cosmatic_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_migrator') THEN
    EXECUTE 'GRANT ALL ON shop_channels, channel_identities, conversations, messages, webhook_events, communication_delivery_logs TO cosmatic_migrator';
  END IF;
END $$;
