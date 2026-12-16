import {
  bigint,
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './auth.js';
import { shopProductVariants } from './shop-catalog.js';

// DB-05 — INV. All RLS: TENANT. Ledger-based: movements are
// append-only, balance is the locked running total. No negative
// stock, no reservation (OD-05).
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const qty = (name) => bigint(name, { mode: 'number' });

export const inventoryBalances = pgTable(
  'inventory_balances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    shopProductVariantId: uuid('shop_product_variant_id').notNull(),
    quantityOnHand: qty('quantity_on_hand').notNull().default(0),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.shopProductVariantId],
      foreignColumns: [shopProductVariants.shopId, shopProductVariants.id],
      name: 'inventory_balances_variant_fk',
    }).onDelete('restrict'),
    unique('inventory_balances_variant_unique').on(
      t.shopId,
      t.shopProductVariantId,
    ),
    check('inventory_balances_quantity_check', sql`${t.quantityOnHand} >= 0`),
  ],
);

// Append-only (INSERT + SELECT grants only for the app role).
// Corrections use reversal movements, never edits.
export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    shopProductVariantId: uuid('shop_product_variant_id').notNull(),
    movementType: text('movement_type').notNull(),
    quantityDelta: qty('quantity_delta').notNull(),
    reason: text('reason'),
    referenceType: text('reference_type'),
    referenceId: uuid('reference_id'),
    reversalOfMovementId: uuid('reversal_of_movement_id'),
    // Nullable since 0013: NULL = public storefront customer.
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    createdAt: ts('created_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.shopProductVariantId],
      foreignColumns: [shopProductVariants.shopId, shopProductVariants.id],
      name: 'inventory_movements_variant_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.shopId, t.reversalOfMovementId],
      foreignColumns: [t.shopId, t.id],
      name: 'inventory_movements_reversal_fk',
    }).onDelete('restrict'),
    unique('inventory_movements_shop_id_unique').on(t.shopId, t.id),
    index('inventory_movements_variant_idx').on(
      t.shopId,
      t.shopProductVariantId,
      t.createdAt,
    ),
    check(
      'inventory_movements_type_check',
      sql`${t.movementType} IN ('opening', 'purchase', 'sale', 'return', 'adjustment', 'reversal')`,
    ),
    check('inventory_movements_delta_check', sql`${t.quantityDelta} <> 0`),
  ],
);
