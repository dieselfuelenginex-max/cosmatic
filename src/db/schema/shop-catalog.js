import {
  bigint,
  boolean,
  integer,
  char,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { currencies } from './iso.js';
import { users } from './auth.js';
import { shops } from './tenancy.js';
import { products, productVariants } from './catalog.js';

// DB-04 — SCAT + PRICE. All RLS: TENANT.
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const money = (name) => bigint(name, { mode: 'number' });

// Central-linked XOR shop-custom (OD-01). Central data is live-linked
// with limited shop override (OD-02).
export const shopProducts = pgTable(
  'shop_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    centralProductId: uuid('central_product_id').references(() => products.id, {
      onDelete: 'restrict',
    }),
    displayNameOverride: text('display_name_override'),
    descriptionOverride: text('description_override'),
    customName: text('custom_name'),
    customDescription: text('custom_description'),
    // Product metadata (migration 0012) — demo catalog + assistant.
    category: text('category'),
    imageUrl: text('image_url'),
    skinTypes: text('skin_types').array(),
    targetConcerns: text('target_concerns').array(),
    keyIngredients: text('key_ingredients').array(),
    howToUse: text('how_to_use'),
    avoidWarnings: text('avoid_warnings'),
    status: text('status').notNull().default('active'),
    // Storefront visibility, separate from status (0017).
    isPublished: boolean('is_published').notNull().default(true),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('shop_products_shop_id_unique').on(t.shopId, t.id),
    uniqueIndex('shop_products_central_unique')
      .on(t.shopId, t.centralProductId)
      .where(sql`${t.centralProductId} IS NOT NULL`),
    index('shop_products_shop_status_idx').on(t.shopId, t.status),
    index('shop_products_shop_published_idx').on(t.shopId, t.isPublished),
    // shop_products_custom_name_trgm_idx (0017): GIN pg_trgm,
    // migration SQL only.
    check(
      'shop_products_xor_check',
      sql`(${t.centralProductId} IS NOT NULL AND ${t.customName} IS NULL)
          OR (${t.centralProductId} IS NULL AND ${t.customName} IS NOT NULL)`,
    ),
    check(
      'shop_products_status_check',
      sql`${t.status} IN ('active', 'inactive', 'archived')`,
    ),
  ],
);

// Exactly one of central variant / custom variant name. A trigger
// (migration 0005) enforces the central variant belongs to the
// parent listing's central product.
export const shopProductVariants = pgTable(
  'shop_product_variants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    shopProductId: uuid('shop_product_id').notNull(),
    centralVariantId: uuid('central_variant_id').references(
      () => productVariants.id,
      { onDelete: 'restrict' },
    ),
    customVariantName: text('custom_variant_name'),
    sku: text('sku'),
    attributesOverride: jsonb('attributes_override')
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.shopProductId],
      foreignColumns: [shopProducts.shopId, shopProducts.id],
      name: 'shop_product_variants_product_fk',
    }).onDelete('restrict'),
    unique('shop_product_variants_shop_id_unique').on(t.shopId, t.id),
    uniqueIndex('shop_product_variants_central_unique')
      .on(t.shopId, t.centralVariantId)
      .where(sql`${t.centralVariantId} IS NOT NULL`),
    uniqueIndex('shop_product_variants_sku_unique')
      .on(t.shopId, t.sku)
      .where(sql`${t.sku} IS NOT NULL`),
    index('shop_product_variants_product_idx').on(t.shopId, t.shopProductId),
    check(
      'shop_product_variants_xor_check',
      sql`(${t.centralVariantId} IS NOT NULL) <> (${t.customVariantName} IS NOT NULL)`,
    ),
    check(
      'shop_product_variants_status_check',
      sql`${t.status} IN ('active', 'inactive', 'archived')`,
    ),
  ],
);

// Current price only — one row per variant. Currency must equal the
// shop currency (trigger in migration 0005).
export const productPrices = pgTable(
  'product_prices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    shopProductVariantId: uuid('shop_product_variant_id').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.shopProductVariantId],
      foreignColumns: [shopProductVariants.shopId, shopProductVariants.id],
      name: 'product_prices_variant_fk',
    }).onDelete('restrict'),
    unique('product_prices_variant_unique').on(t.shopId, t.shopProductVariantId),
    check('product_prices_amount_check', sql`${t.amountMinor} >= 0`),
  ],
);

// Append-only (INSERT + SELECT grants only for the app role).
export const priceHistory = pgTable(
  'price_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    shopProductVariantId: uuid('shop_product_variant_id').notNull(),
    oldAmountMinor: money('old_amount_minor'),
    newAmountMinor: money('new_amount_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    changedByUserId: uuid('changed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reason: text('reason'),
    changedAt: ts('changed_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.shopProductVariantId],
      foreignColumns: [shopProductVariants.shopId, shopProductVariants.id],
      name: 'price_history_variant_fk',
    }).onDelete('restrict'),
    index('price_history_variant_idx').on(
      t.shopId,
      t.shopProductVariantId,
      t.changedAt,
    ),
    check('price_history_new_amount_check', sql`${t.newAmountMinor} >= 0`),
    check(
      'price_history_old_amount_check',
      sql`${t.oldAmountMinor} IS NULL OR ${t.oldAmountMinor} >= 0`,
    ),
  ],
);

// Shop-owned product gallery (0017). URL-added rows have
// object_key NULL; uploads store the R2 key + public url.
// RLS: TENANT (tenant_isolation, readonly excluded).
export const shopProductImages = pgTable(
  'shop_product_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    shopProductId: uuid('shop_product_id').notNull(),
    objectKey: text('object_key').unique(),
    url: text('url').notNull(),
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
      columns: [t.shopId, t.shopProductId],
      foreignColumns: [shopProducts.shopId, shopProducts.id],
      name: 'shop_product_images_product_fk',
    }).onDelete('restrict'),
    uniqueIndex('shop_product_images_one_primary')
      .on(t.shopId, t.shopProductId)
      .where(sql`${t.isPrimary}`),
    index('shop_product_images_product_idx').on(
      t.shopId,
      t.shopProductId,
      t.displayOrder,
    ),
    check(
      'shop_product_images_status_check',
      sql`${t.status} IN ('draft', 'published')`,
    ),
    check(
      'shop_product_images_width_check',
      sql`${t.width} IS NULL OR ${t.width} > 0`,
    ),
    check(
      'shop_product_images_height_check',
      sql`${t.height} IS NULL OR ${t.height} > 0`,
    ),
    check(
      'shop_product_images_byte_size_check',
      sql`${t.byteSize} IS NULL OR ${t.byteSize} >= 0`,
    ),
  ],
);
