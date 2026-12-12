-- COSMATIC DB-04 Shop catalog + Pricing
-- shop_products, shop_product_variants, product_prices, price_history.
-- RLS policies/grants are in 0008.

CREATE TABLE shop_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE RESTRICT,
  central_product_id uuid REFERENCES products (id) ON DELETE RESTRICT,
  display_name_override text,
  description_override text,
  custom_name text,
  custom_description text,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT shop_products_status_check
    CHECK (status IN ('active', 'inactive', 'archived')),
  created_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_products_xor_check CHECK (
    (central_product_id IS NOT NULL AND custom_name IS NULL)
    OR (central_product_id IS NULL AND custom_name IS NOT NULL)
  ),
  CONSTRAINT shop_products_shop_id_unique UNIQUE (shop_id, id)
);
CREATE UNIQUE INDEX shop_products_central_unique
  ON shop_products (shop_id, central_product_id)
  WHERE central_product_id IS NOT NULL;
CREATE INDEX shop_products_shop_status_idx ON shop_products (shop_id, status);

CREATE TABLE shop_product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  shop_product_id uuid NOT NULL,
  central_variant_id uuid REFERENCES product_variants (id) ON DELETE RESTRICT,
  custom_variant_name text,
  sku text,
  attributes_override jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT shop_product_variants_status_check
    CHECK (status IN ('active', 'inactive', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_product_variants_product_fk
    FOREIGN KEY (shop_id, shop_product_id)
    REFERENCES shop_products (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT shop_product_variants_xor_check CHECK (
    (central_variant_id IS NOT NULL) <> (custom_variant_name IS NOT NULL)
  ),
  CONSTRAINT shop_product_variants_shop_id_unique UNIQUE (shop_id, id)
);
CREATE UNIQUE INDEX shop_product_variants_central_unique
  ON shop_product_variants (shop_id, central_variant_id)
  WHERE central_variant_id IS NOT NULL;
CREATE UNIQUE INDEX shop_product_variants_sku_unique
  ON shop_product_variants (shop_id, sku)
  WHERE sku IS NOT NULL;
CREATE INDEX shop_product_variants_product_idx
  ON shop_product_variants (shop_id, shop_product_id);

-- Cross-table invariant (DATABASE-SECURITY.md §6): a central variant
-- must belong to the parent listing's central product. A custom
-- listing cannot carry a central variant at all.
CREATE OR REPLACE FUNCTION check_shop_variant_central_parent()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_central_product_id uuid;
  variant_product_id uuid;
BEGIN
  IF NEW.central_variant_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT central_product_id INTO parent_central_product_id
    FROM shop_products
   WHERE shop_id = NEW.shop_id AND id = NEW.shop_product_id;
  IF parent_central_product_id IS NULL THEN
    RAISE EXCEPTION 'custom shop product cannot have a central variant'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT product_id INTO variant_product_id
    FROM product_variants
   WHERE id = NEW.central_variant_id;
  IF variant_product_id IS DISTINCT FROM parent_central_product_id THEN
    RAISE EXCEPTION 'central variant does not belong to parent central product'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER shop_product_variants_central_parent
  BEFORE INSERT OR UPDATE OF central_variant_id, shop_product_id, shop_id
  ON shop_product_variants
  FOR EACH ROW EXECUTE FUNCTION check_shop_variant_central_parent();

CREATE TABLE product_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  shop_product_variant_id uuid NOT NULL,
  amount_minor bigint NOT NULL
    CONSTRAINT product_prices_amount_check CHECK (amount_minor >= 0),
  currency_code char(3) NOT NULL REFERENCES currencies (code) ON DELETE RESTRICT,
  created_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_prices_variant_fk
    FOREIGN KEY (shop_id, shop_product_variant_id)
    REFERENCES shop_product_variants (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT product_prices_variant_unique
    UNIQUE (shop_id, shop_product_variant_id)
);

CREATE TABLE price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  shop_product_variant_id uuid NOT NULL,
  old_amount_minor bigint
    CONSTRAINT price_history_old_amount_check
    CHECK (old_amount_minor IS NULL OR old_amount_minor >= 0),
  new_amount_minor bigint NOT NULL
    CONSTRAINT price_history_new_amount_check CHECK (new_amount_minor >= 0),
  currency_code char(3) NOT NULL REFERENCES currencies (code) ON DELETE RESTRICT,
  changed_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  reason text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT price_history_variant_fk
    FOREIGN KEY (shop_id, shop_product_variant_id)
    REFERENCES shop_product_variants (shop_id, id) ON DELETE RESTRICT
);
CREATE INDEX price_history_variant_idx
  ON price_history (shop_id, shop_product_variant_id, changed_at);

-- Price currency must equal the shop currency (one currency per shop).
CREATE OR REPLACE FUNCTION check_price_currency_matches_shop()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  shop_currency char(3);
BEGIN
  SELECT currency_code INTO shop_currency FROM shops WHERE id = NEW.shop_id;
  IF shop_currency IS NULL THEN
    RAISE EXCEPTION 'shop not found for price' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW.currency_code <> shop_currency THEN
    RAISE EXCEPTION 'price currency % does not match shop currency %',
      NEW.currency_code, shop_currency
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER product_prices_currency_matches_shop
  BEFORE INSERT OR UPDATE OF currency_code, shop_id
  ON product_prices
  FOR EACH ROW EXECUTE FUNCTION check_price_currency_matches_shop();

CREATE TRIGGER price_history_currency_matches_shop
  BEFORE INSERT OR UPDATE OF currency_code, shop_id
  ON price_history
  FOR EACH ROW EXECUTE FUNCTION check_price_currency_matches_shop();
