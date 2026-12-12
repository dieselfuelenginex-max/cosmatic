-- COSMATIC DB-03 Central Catalog
-- categories, brands, products, product_variants, ingredients,
-- product_ingredients, product_images. RLS in 0004.

CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES categories (id) ON DELETE RESTRICT,
  name text NOT NULL,
  name_my text,
  slug text NOT NULL,
  description text,
  description_my text,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT categories_status_check CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Slug unique per parent, including root (parent_id NULL).
CREATE UNIQUE INDEX categories_parent_slug_unique
  ON categories (
    COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    slug
  );
CREATE INDEX categories_parent_idx ON categories (parent_id);
CREATE INDEX categories_status_idx ON categories (status);

CREATE TABLE brands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_my text,
  slug text NOT NULL UNIQUE,
  description text,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT brands_status_check CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid REFERENCES categories (id) ON DELETE RESTRICT,
  brand_id uuid REFERENCES brands (id) ON DELETE RESTRICT,
  name text NOT NULL,
  name_my text,
  description text,
  description_my text,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT products_status_check CHECK (status IN ('draft', 'active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX products_category_idx ON products (category_id);
CREATE INDEX products_brand_idx ON products (brand_id);
CREATE INDEX products_status_idx ON products (status);

CREATE TABLE product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  sku text,
  barcode text,
  name text NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT product_variants_status_check CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_variants_product_id_unique UNIQUE (product_id, id)
);

CREATE UNIQUE INDEX product_variants_sku_unique
  ON product_variants (sku) WHERE sku IS NOT NULL;
CREATE UNIQUE INDEX product_variants_barcode_unique
  ON product_variants (barcode) WHERE barcode IS NOT NULL;
CREATE INDEX product_variants_product_idx ON product_variants (product_id);

CREATE TABLE ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_my text,
  description text,
  status text NOT NULL DEFAULT 'active'
    CONSTRAINT ingredients_status_check CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE product_ingredients (
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  ingredient_id uuid NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
  display_order integer NOT NULL DEFAULT 0,
  notes text,
  PRIMARY KEY (product_id, ingredient_id)
);

CREATE TABLE product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  product_variant_id uuid,
  object_key text NOT NULL UNIQUE,
  alt_text text,
  display_order integer NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Variant must belong to the same product.
  CONSTRAINT product_images_variant_fk
    FOREIGN KEY (product_id, product_variant_id)
    REFERENCES product_variants (product_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX product_images_one_primary
  ON product_images (product_id) WHERE is_primary;
CREATE INDEX product_images_product_idx ON product_images (product_id);
