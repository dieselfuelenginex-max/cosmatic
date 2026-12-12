-- COSMATIC DB-05 Inventory (ledger)
-- inventory_balances, inventory_movements. RLS/grants in 0008.
-- No negative stock, no reservation (OD-05).

CREATE TABLE inventory_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  shop_product_variant_id uuid NOT NULL,
  quantity_on_hand bigint NOT NULL DEFAULT 0
    CONSTRAINT inventory_balances_quantity_check CHECK (quantity_on_hand >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_balances_variant_fk
    FOREIGN KEY (shop_id, shop_product_variant_id)
    REFERENCES shop_product_variants (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_balances_variant_unique
    UNIQUE (shop_id, shop_product_variant_id)
);

CREATE TABLE inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  shop_product_variant_id uuid NOT NULL,
  movement_type text NOT NULL
    CONSTRAINT inventory_movements_type_check
    CHECK (movement_type IN
      ('opening', 'purchase', 'sale', 'return', 'adjustment', 'reversal')),
  quantity_delta bigint NOT NULL
    CONSTRAINT inventory_movements_delta_check CHECK (quantity_delta <> 0),
  reason text,
  reference_type text,
  reference_id uuid,
  reversal_of_movement_id uuid,
  created_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_movements_variant_fk
    FOREIGN KEY (shop_id, shop_product_variant_id)
    REFERENCES shop_product_variants (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movements_reversal_fk
    FOREIGN KEY (shop_id, reversal_of_movement_id)
    REFERENCES inventory_movements (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movements_shop_id_unique UNIQUE (shop_id, id)
);
CREATE INDEX inventory_movements_variant_idx
  ON inventory_movements (shop_id, shop_product_variant_id, created_at);
