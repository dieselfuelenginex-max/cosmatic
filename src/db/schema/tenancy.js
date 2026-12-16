import {
  char,
  check,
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

// DB-02 — TEN + PADM domains.
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

// RLS: TENANT (id = app.shop_id). Currency immutable after creation
// (OD-04) — enforced in application layer + audit; no DB trigger in
// Slice 1 because platform-admin correction before financial
// activity must remain possible.
export const shops = pgTable(
  'shops',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    status: text('status').notNull().default('active'),
    // Phase 2A storefront payment accounts (migration 0013):
    // { kbzpay: {name, phone} | null, wavepay: {name, phone} | null },
    // shape validated with Zod in the application layer.
    paymentInfo: jsonb('payment_info').notNull().default(sql`'{}'::jsonb`),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    check('shops_status_check', sql`${t.status} IN ('active', 'suspended', 'closed')`),
  ],
);

// RLS: TENANT. Exactly one active OWNER per shop (OD-07).
export const shopMembers = pgTable(
  'shop_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    status: text('status').notNull().default('active'),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    createdAt: ts('created_at'),
  },
  (t) => [
    unique('shop_members_shop_user_unique').on(t.shopId, t.userId),
    unique('shop_members_shop_id_unique').on(t.shopId, t.id),
    uniqueIndex('shop_members_one_active_owner')
      .on(t.shopId)
      .where(sql`${t.role} = 'OWNER' AND ${t.status} = 'active'`),
    index('shop_members_user_idx').on(t.userId),
    check('shop_members_role_check', sql`${t.role} IN ('OWNER', 'MANAGER')`),
    check(
      'shop_members_status_check',
      sql`${t.status} IN ('active', 'invited', 'removed')`,
    ),
  ],
);

// RLS: TENANT. One settings row per shop; shape validated with Zod
// in the application layer.
export const shopSettings = pgTable(
  'shop_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .unique()
      .references(() => shops.id, { onDelete: 'restrict' }),
    settings: jsonb('settings').notNull().default(sql`'{}'::jsonb`),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    updatedAt: ts('updated_at'),
  },
  (t) => [unique('shop_settings_shop_id_unique').on(t.shopId, t.id)],
);

// RLS: PLATFORM. Separate from shop membership.
export const platformAdmins = pgTable(
  'platform_admins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    status: text('status').notNull().default('active'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    createdAt: ts('created_at'),
  },
  (t) => [
    uniqueIndex('platform_admins_one_active_per_user')
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
    check(
      'platform_admins_role_check',
      sql`${t.role} IN ('super_admin', 'catalog_admin', 'support')`,
    ),
    check('platform_admins_status_check', sql`${t.status} IN ('active', 'revoked')`),
  ],
);
