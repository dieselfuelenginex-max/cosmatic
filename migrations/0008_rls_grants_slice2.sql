-- COSMATIC Slice 2 — RLS policies + grants for DB-04..DB-06 tables
-- (DATABASE-SECURITY.md). Same transaction-local context and NULLIF
-- fail-closed pattern as 0004. All 14 new tables are TENANT class.
-- Append-only tables (price_history, inventory_movements,
-- order_status_history) get INSERT + SELECT only for cosmatic_app:
-- corrections happen through new reversal/compensating records.

ALTER TABLE shop_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_products FORCE ROW LEVEL SECURITY;
ALTER TABLE shop_product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_product_variants FORCE ROW LEVEL SECURITY;
ALTER TABLE product_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_prices FORCE ROW LEVEL SECURITY;
ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_balances FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements FORCE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_addresses FORCE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;
ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_allocations FORCE ROW LEVEL SECURITY;
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON shop_products
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON shop_product_variants
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON product_prices
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON price_history
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON inventory_balances
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON inventory_movements
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON customers
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON customer_addresses
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON orders
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON order_items
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON order_status_history
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON payments
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON payment_allocations
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON refunds
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  shop_products, shop_product_variants, product_prices, inventory_balances, customers, customer_addresses, orders, order_items, payments, payment_allocations, refunds
TO cosmatic_app;

-- Append-only: no UPDATE/DELETE for the app role.
GRANT SELECT, INSERT ON
  price_history, inventory_movements, order_status_history
TO cosmatic_app;

GRANT SELECT ON
  shop_products, shop_product_variants, product_prices, price_history, inventory_balances, inventory_movements, customers, customer_addresses, orders, order_items, order_status_history, payments, payment_allocations, refunds
TO cosmatic_readonly;

GRANT ALL ON
  shop_products, shop_product_variants, product_prices, price_history, inventory_balances, inventory_movements, customers, customer_addresses, orders, order_items, order_status_history, payments, payment_allocations, refunds
TO cosmatic_migrator;
