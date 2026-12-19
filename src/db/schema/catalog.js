import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// DB-03 — CAT central catalog. All RLS: GLOBAL_READ
// (shop users read; platform context writes).
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parentId: uuid('parent_id').references(() => categories.id, {
      onDelete: 'restrict',
    }),
    name: text('name').notNull(),
    nameMy: text('name_my'),
    slug: text('slug').notNull(),
    description: text('description'),
    descriptionMy: text('description_my'),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    // Slug unique per parent, including root (parent_id NULL).
    uniqueIndex('categories_parent_slug_unique').on(
      sql`COALESCE(${t.parentId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      t.slug,
    ),
    index('categories_parent_idx').on(t.parentId),
    index('categories_status_idx').on(t.status),
    check('categories_status_check', sql`${t.status} IN ('active', 'archived')`),
  ],
);

export const brands = pgTable(
  'brands',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    nameMy: text('name_my'),
    slug: text('slug').notNull().unique(),
    description: text('description'),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [check('brands_status_check', sql`${t.status} IN ('active', 'archived')`)],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    categoryId: uuid('category_id').references(() => categories.id, {
      onDelete: 'restrict',
    }),
    brandId: uuid('brand_id').references(() => brands.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    nameMy: text('name_my'),
    description: text('description'),
    descriptionMy: text('description_my'),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    index('products_category_idx').on(t.categoryId),
    index('products_brand_idx').on(t.brandId),
    index('products_brand_status_idx').on(t.brandId, t.status),
    index('products_category_status_idx').on(t.categoryId, t.status),
    // products_name_trgm_idx (0017) is a GIN pg_trgm index created
    // by migration SQL only; Drizzle schema does not model it.
    index('products_status_idx').on(t.status),
    check('products_status_check', sql`${t.status} IN ('draft', 'active', 'archived')`),
  ],
);

export const productVariants = pgTable(
  'product_variants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    sku: text('sku'),
    barcode: text('barcode'),
    name: text('name').notNull(),
    attributes: jsonb('attributes').notNull().default(sql`'{}'::jsonb`),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('product_variants_product_id_unique').on(t.productId, t.id),
    uniqueIndex('product_variants_sku_unique')
      .on(t.sku)
      .where(sql`${t.sku} IS NOT NULL`),
    uniqueIndex('product_variants_barcode_unique')
      .on(t.barcode)
      .where(sql`${t.barcode} IS NOT NULL`),
    index('product_variants_product_idx').on(t.productId),
    check('product_variants_status_check', sql`${t.status} IN ('active', 'archived')`),
  ],
);

export const ingredients = pgTable(
  'ingredients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    nameMy: text('name_my'),
    description: text('description'),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [check('ingredients_status_check', sql`${t.status} IN ('active', 'archived')`)],
);

export const productIngredients = pgTable(
  'product_ingredients',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    ingredientId: uuid('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'restrict' }),
    displayOrder: integer('display_order').notNull().default(0),
    notes: text('notes'),
  },
  (t) => [primaryKey({ columns: [t.productId, t.ingredientId] })],
);

// Images live in Cloudflare R2; PostgreSQL stores the object key.
// Composite FK guarantees the variant belongs to the product.
export const productImages = pgTable(
  'product_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productVariantId: uuid('product_variant_id'),
    // NULL for URL-added images (0017); unique when present.
    objectKey: text('object_key').unique(),
    url: text('url'),
    altText: text('alt_text'),
    displayOrder: integer('display_order').notNull().default(0),
    isPrimary: boolean('is_primary').notNull().default(false),
    width: integer('width'),
    height: integer('height'),
    contentType: text('content_type'),
    byteSize: bigint('byte_size', { mode: 'number' }),
    status: text('status').notNull().default('published'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.productId, t.productVariantId],
      foreignColumns: [productVariants.productId, productVariants.id],
      name: 'product_images_variant_fk',
    }).onDelete('restrict'),
    uniqueIndex('product_images_one_primary')
      .on(t.productId)
      .where(sql`${t.isPrimary}`),
    index('product_images_product_idx').on(t.productId),
    check(
      'product_images_status_check',
      sql`${t.status} IN ('draft', 'published')`,
    ),
    check('product_images_width_check', sql`${t.width} IS NULL OR ${t.width} > 0`),
    check('product_images_height_check', sql`${t.height} IS NULL OR ${t.height} > 0`),
    check(
      'product_images_byte_size_check',
      sql`${t.byteSize} IS NULL OR ${t.byteSize} >= 0`,
    ),
  ],
);
