-- COSMATIC catalog images + storefront visibility (0017)
-- Additive only; defaults preserve current behavior:
--   * shop_products.is_published defaults true (existing listings
--     stay visible; visibility is now separate from status).
--   * shop_product_images: shop-owned gallery (URL-added or R2
--     upload). Never base64 in PostgreSQL: object_key + public url.
--   * product_images (central, 0003) gains url + metadata columns
--     and object_key becomes nullable so URL-added central images
--     work without an R2 object.
--   * pg_trgm trigram indexes for name search, guarded: if the
--     extension is unavailable (e.g. PGlite in tests) the indexes
--     are skipped with a NOTICE instead of failing the migration.
--     On Neon/real PostgreSQL pg_trgm is available and both the
--     extension and indexes are created.

ALTER TABLE shop_products
  ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS shop_products_shop_published_idx
  ON shop_products (shop_id, is_published);

CREATE TABLE IF NOT EXISTS shop_product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  shop_product_id uuid NOT NULL,
  -- R2 object key for uploaded images; NULL for URL-added images.
  object_key text UNIQUE,
  url text NOT NULL,
  alt_text text,
  display_order integer NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  width integer
    CONSTRAINT shop_product_images_width_check
    CHECK (width IS NULL OR width > 0),
  height integer
    CONSTRAINT shop_product_images_height_check
    CHECK (height IS NULL OR height > 0),
  content_type text,
  byte_size bigint
    CONSTRAINT shop_product_images_byte_size_check
    CHECK (byte_size IS NULL OR byte_size >= 0),
  status text NOT NULL DEFAULT 'published'
    CONSTRAINT shop_product_images_status_check
    CHECK (status IN ('draft', 'published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Image must belong to a listing of the same shop.
  CONSTRAINT shop_product_images_product_fk
    FOREIGN KEY (shop_id, shop_product_id)
    REFERENCES shop_products (shop_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS shop_product_images_one_primary
  ON shop_product_images (shop_id, shop_product_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS shop_product_images_product_idx
  ON shop_product_images (shop_id, shop_product_id, display_order);

-- Central images: metadata + URL support.
ALTER TABLE product_images
  ADD COLUMN IF NOT EXISTS url text,
  ADD COLUMN IF NOT EXISTS width integer
    CONSTRAINT product_images_width_check
    CHECK (width IS NULL OR width > 0),
  ADD COLUMN IF NOT EXISTS height integer
    CONSTRAINT product_images_height_check
    CHECK (height IS NULL OR height > 0),
  ADD COLUMN IF NOT EXISTS content_type text,
  ADD COLUMN IF NOT EXISTS byte_size bigint
    CONSTRAINT product_images_byte_size_check
    CHECK (byte_size IS NULL OR byte_size >= 0),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published'
    CONSTRAINT product_images_status_check
    CHECK (status IN ('draft', 'published')),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE product_images ALTER COLUMN object_key DROP NOT NULL;

-- Brand/category lookup indexes (products_brand_idx /
-- products_category_idx already exist from 0003; add status
-- composites used by shop discovery filters).
CREATE INDEX IF NOT EXISTS products_brand_status_idx
  ON products (brand_id, status);
CREATE INDEX IF NOT EXISTS products_category_status_idx
  ON products (category_id, status);
CREATE INDEX IF NOT EXISTS brands_status_idx ON brands (status);
CREATE INDEX IF NOT EXISTS categories_status_name_idx
  ON categories (status, name);

-- Trigram search indexes (guarded extension creation).
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm unavailable (%); skipping trigram indexes', SQLERRM;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS products_name_trgm_idx
               ON products USING gin (name gin_trgm_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS shop_products_custom_name_trgm_idx
               ON shop_products USING gin (custom_name gin_trgm_ops)
               WHERE custom_name IS NOT NULL';
  END IF;
END $$;

-- RLS + grants for shop_product_images, same pattern as 0008.
-- cosmatic_readonly is deliberately excluded (private shop data).
ALTER TABLE shop_product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_product_images FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON shop_product_images;
CREATE POLICY tenant_isolation ON shop_product_images
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

REVOKE ALL ON shop_product_images FROM PUBLIC;
REVOKE ALL ON shop_product_images FROM cosmatic_readonly;
GRANT SELECT, INSERT, UPDATE, DELETE ON shop_product_images TO cosmatic_app;
GRANT ALL ON shop_product_images TO cosmatic_migrator;
