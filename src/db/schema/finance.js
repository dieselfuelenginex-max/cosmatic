import {
  bigint,
  char,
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
import { currencies } from './iso.js';
import { users } from './auth.js';
import { shops } from './tenancy.js';

// DB-07 — MONEY. Basic income/expense register only (OD-13), not
// double-entry accounting. Order payments are never copied here
// automatically; source_type/source_id is an explicit link only.
// All RLS: TENANT.
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const money = (name) => bigint(name, { mode: 'number' });

export const FINANCIAL_DIRECTIONS = ['income', 'expense'];

export const financialCategories = pgTable(
  'financial_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    direction: text('direction').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('financial_categories_shop_id_unique').on(t.shopId, t.id),
    unique('financial_categories_shop_direction_name_unique').on(
      t.shopId,
      t.direction,
      t.name,
    ),
    check(
      'financial_categories_direction_check',
      sql`${t.direction} IN ('income', 'expense')`,
    ),
    check(
      'financial_categories_status_check',
      sql`${t.status} IN ('active', 'archived')`,
    ),
  ],
);

export const financialTransactions = pgTable(
  'financial_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id'),
    direction: text('direction').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    description: text('description'),
    sourceType: text('source_type'),
    sourceId: uuid('source_id'),
    occurredAt: ts('occurred_at'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.categoryId],
      foreignColumns: [financialCategories.shopId, financialCategories.id],
      name: 'financial_transactions_category_fk',
    }).onDelete('restrict'),
    index('financial_transactions_shop_occurred_idx').on(t.shopId, t.occurredAt),
    index('financial_transactions_shop_direction_idx').on(
      t.shopId,
      t.direction,
      t.occurredAt,
    ),
    check(
      'financial_transactions_direction_check',
      sql`${t.direction} IN ('income', 'expense')`,
    ),
    check('financial_transactions_amount_check', sql`${t.amountMinor} > 0`),
  ],
);
