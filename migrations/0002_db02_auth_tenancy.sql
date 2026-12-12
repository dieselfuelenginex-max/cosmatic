-- COSMATIC DB-02 Auth + Tenancy
-- users, user_identities, shops, shop_members, shop_settings,
-- platform_admins. RLS policies/grants are in 0004.

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT users_status_check CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  provider text NOT NULL,
  provider_uid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_identities_provider_uid_unique UNIQUE (provider, provider_uid)
);

CREATE TABLE shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  currency_code char(3) NOT NULL REFERENCES currencies (code) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT shops_status_check CHECK (status IN ('active', 'suspended', 'closed')),
  created_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shop_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  role text NOT NULL
    CONSTRAINT shop_members_role_check CHECK (role IN ('OWNER', 'MANAGER')),
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT shop_members_status_check CHECK (status IN ('active', 'invited', 'removed')),
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_members_shop_user_unique UNIQUE (shop_id, user_id),
  CONSTRAINT shop_members_shop_id_unique UNIQUE (shop_id, id)
);

-- Exactly one active OWNER per shop (OD-07).
CREATE UNIQUE INDEX shop_members_one_active_owner
  ON shop_members (shop_id)
  WHERE role = 'OWNER' AND status = 'active';

CREATE INDEX shop_members_user_idx ON shop_members (user_id);

CREATE TABLE shop_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL UNIQUE REFERENCES shops (id) ON DELETE RESTRICT,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by_user_id uuid REFERENCES users (id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_settings_shop_id_unique UNIQUE (shop_id, id)
);

CREATE TABLE platform_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  role text NOT NULL
    CONSTRAINT platform_admins_role_check
    CHECK (role IN ('super_admin', 'catalog_admin', 'support')),
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT platform_admins_status_check CHECK (status IN ('active', 'revoked')),
  created_by_user_id uuid REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX platform_admins_one_active_per_user
  ON platform_admins (user_id)
  WHERE status = 'active';
