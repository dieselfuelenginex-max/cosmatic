-- COSMATIC Slice 1 — RLS policies + grants (DATABASE-SECURITY.md)
--
-- Context is transaction-local:
--   set_config('app.shop_id', ..., true)
--   set_config('app.user_id', ..., true)
--   set_config('app.is_platform_admin', 'true'|'false', true)
-- Unset custom settings read back as '' (empty string), not NULL, so
-- every uuid cast goes through NULLIF(..., '') to stay fail-closed
-- (0 rows) instead of raising a cast error.
--
-- Platform context is set only by trusted server-side flows
-- (platform admin operations, auth identity lookup after Firebase
-- token verification) — never from client input.

-- ------------------------------------------------------------------
-- Enable + force RLS on every Slice 1 table
-- ------------------------------------------------------------------
ALTER TABLE currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE currencies FORCE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE user_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_identities FORCE ROW LEVEL SECURITY;
ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE shops FORCE ROW LEVEL SECURITY;
ALTER TABLE shop_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_members FORCE ROW LEVEL SECURITY;
ALTER TABLE shop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admins FORCE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
ALTER TABLE brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE brands FORCE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants FORCE ROW LEVEL SECURITY;
ALTER TABLE ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingredients FORCE ROW LEVEL SECURITY;
ALTER TABLE product_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_ingredients FORCE ROW LEVEL SECURITY;
ALTER TABLE product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_images FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------
-- SELF: users
-- ------------------------------------------------------------------
CREATE POLICY self_or_platform ON users
  USING (
    id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

-- ------------------------------------------------------------------
-- PLATFORM: user_identities, platform_admins
-- ------------------------------------------------------------------
CREATE POLICY platform_only ON user_identities
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY platform_only ON platform_admins
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

-- ------------------------------------------------------------------
-- TENANT: shops (id = app.shop_id), shop_members, shop_settings
-- Platform context may also access (support/admin flows).
-- ------------------------------------------------------------------
CREATE POLICY tenant_isolation ON shops
  USING (
    id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON shop_members
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

CREATE POLICY tenant_isolation ON shop_settings
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

-- ------------------------------------------------------------------
-- GLOBAL_READ: currencies + central catalog.
-- Anyone (app role) may SELECT; only platform context may write.
-- ------------------------------------------------------------------
CREATE POLICY global_read ON currencies FOR SELECT USING (true);
CREATE POLICY platform_write ON currencies
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY global_read ON categories FOR SELECT USING (true);
CREATE POLICY platform_write ON categories
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY global_read ON brands FOR SELECT USING (true);
CREATE POLICY platform_write ON brands
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY global_read ON products FOR SELECT USING (true);
CREATE POLICY platform_write ON products
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY global_read ON product_variants FOR SELECT USING (true);
CREATE POLICY platform_write ON product_variants
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY global_read ON ingredients FOR SELECT USING (true);
CREATE POLICY platform_write ON ingredients
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY global_read ON product_ingredients FOR SELECT USING (true);
CREATE POLICY platform_write ON product_ingredients
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

CREATE POLICY global_read ON product_images FOR SELECT USING (true);
CREATE POLICY platform_write ON product_images
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

-- ------------------------------------------------------------------
-- Grants. No append-only tables exist in Slice 1
-- (inventory_movements / price_history / order_status_history /
-- audit_logs arrive in later slices with INSERT+SELECT-only grants).
-- ------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO cosmatic_app, cosmatic_migrator, cosmatic_readonly;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  currencies, users, user_identities, shops, shop_members,
  shop_settings, platform_admins, categories, brands, products,
  product_variants, ingredients, product_ingredients, product_images
TO cosmatic_app;

GRANT SELECT ON
  currencies, users, user_identities, shops, shop_members,
  shop_settings, platform_admins, categories, brands, products,
  product_variants, ingredients, product_ingredients, product_images
TO cosmatic_readonly;

GRANT ALL ON
  currencies, users, user_identities, shops, shop_members,
  shop_settings, platform_admins, categories, brands, products,
  product_variants, ingredients, product_ingredients, product_images
TO cosmatic_migrator;
