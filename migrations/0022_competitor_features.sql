-- COSMATIC 0022 — expiry, barcode, promo codes, loyalty points.
ALTER TABLE shop_product_variants ADD COLUMN IF NOT EXISTS expiry_date date;
ALTER TABLE shop_product_variants ADD COLUMN IF NOT EXISTS barcode text;
CREATE UNIQUE INDEX IF NOT EXISTS shop_product_variants_barcode_unique
  ON shop_product_variants (shop_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS shop_product_variants_expiry_idx
  ON shop_product_variants (shop_id, expiry_date) WHERE expiry_date IS NOT NULL;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS loyalty_points integer NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='customers_loyalty_points_check') THEN
    ALTER TABLE customers ADD CONSTRAINT customers_loyalty_points_check CHECK (loyalty_points >= 0);
  END IF;
END $$;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_code text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS loyalty_points_redeemed integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS loyalty_points_earned integer NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='orders_loyalty_points_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_loyalty_points_check
      CHECK (loyalty_points_redeemed >= 0 AND loyalty_points_earned >= 0);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  code text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('percent','fixed')),
  percent integer CHECK (percent BETWEEN 1 AND 100),
  fixed_minor bigint CHECK (fixed_minor > 0),
  min_subtotal_minor bigint NOT NULL DEFAULT 0 CHECK (min_subtotal_minor >= 0),
  max_discount_minor bigint CHECK (max_discount_minor > 0),
  active boolean NOT NULL DEFAULT true,
  valid_from timestamptz,
  valid_until timestamptz,
  usage_limit integer CHECK (usage_limit > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind='percent' AND percent IS NOT NULL AND fixed_minor IS NULL)
      OR (kind='fixed' AND fixed_minor IS NOT NULL AND percent IS NULL)),
  CHECK (usage_limit IS NULL OR used_count <= usage_limit)
);
CREATE UNIQUE INDEX IF NOT EXISTS promo_codes_shop_code_unique
  ON promo_codes (shop_id, lower(code));
CREATE INDEX IF NOT EXISTS promo_codes_shop_idx ON promo_codes (shop_id, active);

CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  order_id uuid,
  kind text NOT NULL CHECK (kind IN ('earn','redeem','adjust','refund')),
  delta integer NOT NULL,
  balance_after integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id, order_id) REFERENCES orders(shop_id, id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS loyalty_ledger_earn_once
  ON loyalty_ledger (order_id) WHERE kind='earn' AND order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS loyalty_ledger_redeem_once
  ON loyalty_ledger (order_id) WHERE kind='redeem' AND order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS loyalty_ledger_customer_idx
  ON loyalty_ledger (shop_id, customer_id, created_at DESC);

ALTER TABLE promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE promo_codes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON promo_codes;
CREATE POLICY tenant_isolation ON promo_codes
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true');
ALTER TABLE loyalty_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_ledger FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON loyalty_ledger;
CREATE POLICY tenant_isolation ON loyalty_ledger
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
      OR current_setting('app.is_platform_admin', true) = 'true');
REVOKE ALL ON promo_codes FROM PUBLIC;
REVOKE ALL ON loyalty_ledger FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_readonly') THEN
    EXECUTE 'REVOKE ALL ON promo_codes FROM cosmatic_readonly';
    EXECUTE 'REVOKE ALL ON loyalty_ledger FROM cosmatic_readonly';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON promo_codes TO cosmatic_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON loyalty_ledger TO cosmatic_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cosmatic_migrator') THEN
    EXECUTE 'GRANT ALL ON promo_codes TO cosmatic_migrator';
    EXECUTE 'GRANT ALL ON loyalty_ledger TO cosmatic_migrator';
  END IF;
END $$;
