-- GLOVERA 0023 — full payment only + optional free COD.
-- Shop payment method configuration, structured payment claims,
-- destination snapshots, unified-ledger linkage. Additive only.
CREATE TABLE IF NOT EXISTS shop_payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('kbzpay','wavepay','bank_transfer','cod')),
  is_enabled boolean NOT NULL DEFAULT false,
  account_holder_name text,
  account_number text,
  bank_name text,
  qr_image_url text,
  instructions text,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  updated_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, method),
  UNIQUE (shop_id, id),
  CHECK (method = 'cod' OR is_enabled = false OR
    (account_holder_name IS NOT NULL AND length(trim(account_holder_name)) > 0
     AND account_number IS NOT NULL AND length(trim(account_number)) > 0)),
  CHECK (method <> 'bank_transfer' OR is_enabled = false OR
    (bank_name IS NOT NULL AND length(trim(bank_name)) > 0))
);
CREATE INDEX IF NOT EXISTS shop_payment_methods_shop_idx
  ON shop_payment_methods (shop_id, is_enabled, display_order);

CREATE TABLE IF NOT EXISTS order_payment_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL,
  shop_payment_method_id uuid,
  method text NOT NULL CHECK (method IN ('kbzpay','wavepay','bank_transfer','cod')),
  status text NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification','pending_collection','verified',
                      'rejected','needs_resubmission','expired')),
  claimed_amount_minor bigint CHECK (claimed_amount_minor IS NULL OR claimed_amount_minor > 0),
  verified_amount_minor bigint CHECK (verified_amount_minor IS NULL OR verified_amount_minor > 0),
  currency_code char(3) NOT NULL REFERENCES currencies(code) ON DELETE RESTRICT,
  transaction_reference text,
  sender_name text,
  sender_account text,
  transferred_at timestamptz,
  slip_storage_key text,
  slip_inline_url text,
  slip_sha256 text,
  destination_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_overpayment boolean NOT NULL DEFAULT false,
  overpayment_resolution text,
  decision_note text,
  rejection_reason text,
  verified_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  rejected_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  rejected_at timestamptz,
  payment_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, order_id) REFERENCES orders(shop_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (shop_id, shop_payment_method_id)
    REFERENCES shop_payment_methods(shop_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (shop_id, payment_id) REFERENCES payments(shop_id, id) ON DELETE RESTRICT,
  CHECK (status <> 'verified' OR verified_amount_minor IS NOT NULL),
  CHECK (status NOT IN ('rejected','needs_resubmission') OR rejection_reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS order_payment_claims_order_idx
  ON order_payment_claims (shop_id, order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS order_payment_claims_queue_idx
  ON order_payment_claims (shop_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS order_payment_claims_txn_unique
  ON order_payment_claims (shop_id, method, transaction_reference)
  WHERE transaction_reference IS NOT NULL
    AND status IN ('pending_verification','verified');
CREATE UNIQUE INDEX IF NOT EXISTS order_payment_claims_slip_unique
  ON order_payment_claims (shop_id, slip_sha256)
  WHERE slip_sha256 IS NOT NULL
    AND status IN ('pending_verification','verified');
CREATE UNIQUE INDEX IF NOT EXISTS order_payment_claims_payment_unique
  ON order_payment_claims (shop_id, payment_id) WHERE payment_id IS NOT NULL;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_destination_snapshot jsonb;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cod_collected_amount_minor bigint
  CHECK (cod_collected_amount_minor IS NULL OR cod_collected_amount_minor > 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cod_collected_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cod_collected_by_user_id uuid
  REFERENCES users(id) ON DELETE RESTRICT;

DO $$ BEGIN
  ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
  ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check
    CHECK (payment_method IS NULL OR payment_method IN ('kbzpay','wavepay','bank_transfer','cod'));
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_name='orders' AND column_name='payment_status') THEN
    ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
    ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check
      CHECK (payment_status IN ('unpaid','pending_verification','cod_pending',
                                 'partial','paid','refunded','payment_rejected'));
  END IF;
END $$;

-- Backfill existing shops: configured KBZ/Wave enabled; COD was
-- always offered before this migration, so preserve it enabled for
-- pre-existing shops only. New shops are seeded disabled by the API.
INSERT INTO shop_payment_methods (shop_id, method, is_enabled, account_holder_name, account_number, display_order)
SELECT id, 'kbzpay',
       COALESCE(payment_info->'kbzpay'->>'name','') <> '' AND COALESCE(payment_info->'kbzpay'->>'phone','') <> '',
       payment_info->'kbzpay'->>'name', payment_info->'kbzpay'->>'phone', 1 FROM shops
ON CONFLICT (shop_id, method) DO NOTHING;
INSERT INTO shop_payment_methods (shop_id, method, is_enabled, account_holder_name, account_number, display_order)
SELECT id, 'wavepay',
       COALESCE(payment_info->'wavepay'->>'name','') <> '' AND COALESCE(payment_info->'wavepay'->>'phone','') <> '',
       payment_info->'wavepay'->>'name', payment_info->'wavepay'->>'phone', 2 FROM shops
ON CONFLICT (shop_id, method) DO NOTHING;
INSERT INTO shop_payment_methods (shop_id, method, is_enabled, display_order)
SELECT id, 'bank_transfer', false, 3 FROM shops
ON CONFLICT (shop_id, method) DO NOTHING;
INSERT INTO shop_payment_methods (shop_id, method, is_enabled, display_order)
SELECT id, 'cod', true, 4 FROM shops
ON CONFLICT (shop_id, method) DO NOTHING;

ALTER TABLE shop_payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_payment_methods FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON shop_payment_methods;
CREATE POLICY tenant_isolation ON shop_payment_methods
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true');
ALTER TABLE order_payment_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_payment_claims FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON order_payment_claims;
CREATE POLICY tenant_isolation ON order_payment_claims
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true');
REVOKE ALL ON shop_payment_methods, order_payment_claims FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_readonly') THEN
    EXECUTE 'REVOKE ALL ON shop_payment_methods, order_payment_claims FROM cosmatic_readonly';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON shop_payment_methods, order_payment_claims TO cosmatic_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_migrator') THEN
    EXECUTE 'GRANT ALL ON shop_payment_methods, order_payment_claims TO cosmatic_migrator';
  END IF;
END $$;
