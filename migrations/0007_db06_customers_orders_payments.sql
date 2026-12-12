-- COSMATIC DB-06 Customers, Orders, Payments
-- customers, customer_addresses, orders, order_items,
-- order_status_history, payments, payment_allocations, refunds.
-- RLS/grants in 0008. Recorded-only payments; separate refunds (OD-09).

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE RESTRICT,
  name text NOT NULL,
  phone text,
  email text,
  notes text,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT customers_status_check CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_shop_id_unique UNIQUE (shop_id, id)
);
CREATE INDEX customers_shop_phone_idx ON customers (shop_id, phone);
CREATE INDEX customers_shop_name_idx ON customers (shop_id, name);

CREATE TABLE customer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  label text,
  recipient_name text,
  phone text,
  address_text text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_addresses_customer_fk
    FOREIGN KEY (shop_id, customer_id)
    REFERENCES customers (shop_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX customer_addresses_one_default
  ON customer_addresses (shop_id, customer_id)
  WHERE is_default;

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE RESTRICT,
  order_number text NOT NULL,
  customer_id uuid,
  status text NOT NULL DEFAULT 'draft'
    CONSTRAINT orders_status_check
    CHECK (status IN ('draft', 'confirmed', 'completed', 'cancelled')),
  currency_code char(3) NOT NULL REFERENCES currencies (code) ON DELETE RESTRICT,
  subtotal_minor bigint NOT NULL DEFAULT 0
    CONSTRAINT orders_subtotal_check CHECK (subtotal_minor >= 0),
  discount_minor bigint NOT NULL DEFAULT 0
    CONSTRAINT orders_discount_check
    CHECK (discount_minor >= 0 AND discount_minor <= subtotal_minor),
  total_minor bigint NOT NULL DEFAULT 0
    CONSTRAINT orders_total_check
    CHECK (total_minor = subtotal_minor - discount_minor),
  notes text,
  confirmed_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_customer_fk
    FOREIGN KEY (shop_id, customer_id)
    REFERENCES customers (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT orders_shop_id_unique UNIQUE (shop_id, id),
  CONSTRAINT orders_shop_number_unique UNIQUE (shop_id, order_number)
);
CREATE INDEX orders_shop_status_idx ON orders (shop_id, status, created_at);

CREATE TABLE order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  order_id uuid NOT NULL,
  shop_product_variant_id uuid,
  product_name_snapshot text NOT NULL,
  variant_name_snapshot text,
  sku_snapshot text,
  quantity bigint NOT NULL
    CONSTRAINT order_items_quantity_check CHECK (quantity > 0),
  unit_price_minor bigint NOT NULL
    CONSTRAINT order_items_unit_price_check CHECK (unit_price_minor >= 0),
  discount_minor bigint NOT NULL DEFAULT 0
    CONSTRAINT order_items_discount_check CHECK (discount_minor >= 0),
  line_total_minor bigint NOT NULL
    CONSTRAINT order_items_line_total_check
    CHECK (line_total_minor = quantity * unit_price_minor - discount_minor),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_items_order_fk
    FOREIGN KEY (shop_id, order_id)
    REFERENCES orders (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT order_items_variant_fk
    FOREIGN KEY (shop_id, shop_product_variant_id)
    REFERENCES shop_product_variants (shop_id, id) ON DELETE RESTRICT
);
CREATE INDEX order_items_order_idx ON order_items (shop_id, order_id);

CREATE TABLE order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  order_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  changed_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_status_history_order_fk
    FOREIGN KEY (shop_id, order_id)
    REFERENCES orders (shop_id, id) ON DELETE RESTRICT
);
CREATE INDEX order_status_history_order_idx
  ON order_status_history (shop_id, order_id, created_at);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE RESTRICT,
  payment_method text NOT NULL
    CONSTRAINT payments_method_check
    CHECK (payment_method IN
      ('cash', 'kbzpay', 'wavepay', 'cb_pay', 'bank_transfer', 'other')),
  amount_minor bigint NOT NULL
    CONSTRAINT payments_amount_check CHECK (amount_minor > 0),
  currency_code char(3) NOT NULL REFERENCES currencies (code) ON DELETE RESTRICT,
  external_reference text,
  status text NOT NULL DEFAULT 'recorded'
    CONSTRAINT payments_status_check CHECK (status IN ('recorded', 'voided')),
  notes text,
  recorded_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_shop_id_unique UNIQUE (shop_id, id)
);
CREATE INDEX payments_shop_recorded_idx ON payments (shop_id, recorded_at);

CREATE TABLE payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  order_id uuid NOT NULL,
  amount_minor bigint NOT NULL
    CONSTRAINT payment_allocations_amount_check CHECK (amount_minor > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_allocations_payment_fk
    FOREIGN KEY (shop_id, payment_id)
    REFERENCES payments (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT payment_allocations_order_fk
    FOREIGN KEY (shop_id, order_id)
    REFERENCES orders (shop_id, id) ON DELETE RESTRICT
);
CREATE INDEX payment_allocations_order_idx
  ON payment_allocations (shop_id, order_id);
CREATE INDEX payment_allocations_payment_idx
  ON payment_allocations (shop_id, payment_id);

CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE RESTRICT,
  order_id uuid NOT NULL,
  payment_id uuid,
  amount_minor bigint NOT NULL
    CONSTRAINT refunds_amount_check CHECK (amount_minor > 0),
  currency_code char(3) NOT NULL REFERENCES currencies (code) ON DELETE RESTRICT,
  refund_method text NOT NULL
    CONSTRAINT refunds_method_check
    CHECK (refund_method IN
      ('cash', 'kbzpay', 'wavepay', 'cb_pay', 'bank_transfer', 'other')),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'recorded'
    CONSTRAINT refunds_status_check CHECK (status IN ('recorded', 'voided')),
  recorded_by_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refunds_order_fk
    FOREIGN KEY (shop_id, order_id)
    REFERENCES orders (shop_id, id) ON DELETE RESTRICT,
  CONSTRAINT refunds_payment_fk
    FOREIGN KEY (shop_id, payment_id)
    REFERENCES payments (shop_id, id) ON DELETE RESTRICT
);
CREATE INDEX refunds_order_idx ON refunds (shop_id, order_id);
