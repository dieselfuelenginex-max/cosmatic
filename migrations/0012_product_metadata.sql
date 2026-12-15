-- COSMATIC product metadata (demo + AI assistant slice)
-- Additive only: nullable columns on shop_products. Existing RLS
-- policies and table-level grants from 0008 cover the new columns.

ALTER TABLE shop_products
  ADD COLUMN category text
    CONSTRAINT shop_products_category_check
    CHECK (category IS NULL OR category IN
      ('cleanser', 'serum', 'moisturizer', 'sunscreen', 'makeup', 'other')),
  ADD COLUMN image_url text,
  ADD COLUMN skin_types text[],
  ADD COLUMN target_concerns text[],
  ADD COLUMN key_ingredients text[],
  ADD COLUMN how_to_use text,
  ADD COLUMN avoid_warnings text;

CREATE INDEX shop_products_shop_category_idx
  ON shop_products (shop_id, category)
  WHERE category IS NOT NULL;
