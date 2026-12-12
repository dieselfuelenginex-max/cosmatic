import {
  bigint,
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

// DB-07 — SUB. Manual billing only; no automated charge.
// subscription_plans RLS: GLOBAL_READ (platform writes only).
// subscriptions/invoices/payments RLS: TENANT.
// OD-06 approved values are seeded in migration 0009.
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const money = (name) => bigint(name, { mode: 'number' });

export const subscriptionPlans = pgTable(
  'subscription_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    priceMinor: money('price_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    billingPeriod: text('billing_period').notNull(),
    limits: jsonb('limits').notNull().default(sql`'{}'::jsonb`),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    check('subscription_plans_price_check', sql`${t.priceMinor} >= 0`),
    check(
      'subscription_plans_billing_period_check',
      sql`${t.billingPeriod} IN ('monthly', 'yearly')`,
    ),
    check(
      'subscription_plans_status_check',
      sql`${t.status} IN ('active', 'archived')`,
    ),
  ],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('active'),
    startedAt: ts('started_at'),
    currentPeriodStart: timestamp('current_period_start', {
      withTimezone: true,
    }).notNull(),
    currentPeriodEnd: timestamp('current_period_end', {
      withTimezone: true,
    }).notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('subscriptions_shop_id_unique').on(t.shopId, t.id),
    // One active-ish subscription per shop.
    uniqueIndex('subscriptions_one_active_per_shop')
      .on(t.shopId)
      .where(sql`${t.status} IN ('trialing', 'active', 'past_due')`),
    index('subscriptions_shop_status_idx').on(t.shopId, t.status),
    check(
      'subscriptions_status_check',
      sql`${t.status} IN ('trialing', 'active', 'past_due', 'cancelled', 'expired')`,
    ),
    check(
      'subscriptions_period_check',
      sql`${t.currentPeriodEnd} > ${t.currentPeriodStart}`,
    ),
  ],
);

export const subscriptionInvoices = pgTable(
  'subscription_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    subscriptionId: uuid('subscription_id').notNull(),
    invoiceNumber: text('invoice_number').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    status: text('status').notNull().default('issued'),
    issuedAt: ts('issued_at'),
    dueAt: timestamp('due_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.subscriptionId],
      foreignColumns: [subscriptions.shopId, subscriptions.id],
      name: 'subscription_invoices_subscription_fk',
    }).onDelete('restrict'),
    unique('subscription_invoices_shop_id_unique').on(t.shopId, t.id),
    unique('subscription_invoices_shop_number_unique').on(
      t.shopId,
      t.invoiceNumber,
    ),
    index('subscription_invoices_shop_status_idx').on(t.shopId, t.status),
    check('subscription_invoices_amount_check', sql`${t.amountMinor} >= 0`),
    check(
      'subscription_invoices_status_check',
      sql`${t.status} IN ('issued', 'paid', 'void', 'overdue')`,
    ),
  ],
);

export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    subscriptionInvoiceId: uuid('subscription_invoice_id').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    paymentMethod: text('payment_method').notNull(),
    externalReference: text('external_reference'),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    recordedAt: ts('recorded_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.subscriptionInvoiceId],
      foreignColumns: [subscriptionInvoices.shopId, subscriptionInvoices.id],
      name: 'subscription_payments_invoice_fk',
    }).onDelete('restrict'),
    index('subscription_payments_invoice_idx').on(
      t.shopId,
      t.subscriptionInvoiceId,
    ),
    check('subscription_payments_amount_check', sql`${t.amountMinor} > 0`),
    check(
      'subscription_payments_method_check',
      sql`${t.paymentMethod} IN ('cash', 'kbzpay', 'wavepay', 'cb_pay', 'bank_transfer', 'other')`,
    ),
  ],
);
