import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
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
import { shopProductVariants } from './shop-catalog.js';

// DB-06 — ORD + PAY. All RLS: TENANT. Customers are shop-scoped
// (OD-03); order statuses draft/confirmed/completed/cancelled with
// stock deducted at confirmation (OD-08); payments recorded-only;
// refunds are a separate record, never negative allocations (OD-09).
// Phase 2A (0013) adds pending_verification/delivering for public
// storefront orders (stock deducted at placement) and nullable
// actor columns (NULL = public customer).
// Hardening (0015) separates payment_status from fulfillment
// status and adds reserved_until (public-checkout stock hold:
// transfer 48h, COD 7d) + payment_slip_storage_key (future R2;
// slips stay validated base64 until R2 is configured).
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const money = (name) => bigint(name, { mode: 'number' });
export const PAYMENT_METHODS = [
  'cash',
  'kbzpay',
  'wavepay',
  'cb_pay',
  'bank_transfer',
  'other',
];
export const PAYMENT_STATUSES = [
  'unpaid',
  'pending_verification',
  'cod_pending',
  'partial',
  'paid',
  'refunded',
];
const methodCheck = (col) =>
  sql`${col} IN ('cash', 'kbzpay', 'wavepay', 'cb_pay', 'bank_transfer', 'other')`;

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    notes: text('notes'),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('customers_shop_id_unique').on(t.shopId, t.id),
    index('customers_shop_phone_idx').on(t.shopId, t.phone),
    index('customers_shop_name_idx').on(t.shopId, t.name),
    check('customers_status_check', sql`${t.status} IN ('active', 'archived')`),
  ],
);

export const customerAddresses = pgTable(
  'customer_addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    label: text('label'),
    recipientName: text('recipient_name'),
    phone: text('phone'),
    addressText: text('address_text').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.customerId],
      foreignColumns: [customers.shopId, customers.id],
      name: 'customer_addresses_customer_fk',
    }).onDelete('restrict'),
    uniqueIndex('customer_addresses_one_default')
      .on(t.shopId, t.customerId)
      .where(sql`${t.isDefault}`),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    orderNumber: text('order_number').notNull(),
    customerId: uuid('customer_id'),
    status: text('status').notNull().default('draft'),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    subtotalMinor: money('subtotal_minor').notNull().default(0),
    discountMinor: money('discount_minor').notNull().default(0),
    totalMinor: money('total_minor').notNull().default(0),
    notes: text('notes'),
    // Phase 2A public-order snapshot fields (0013). paymentMethod is
    // the customer's chosen storefront method, distinct from the
    // recorded-only payments table; paymentSlipUrl holds the slip
    // image (data URL) for kbzpay/wavepay.
    customerName: text('customer_name'),
    customerPhone: text('customer_phone'),
    shippingAddress: text('shipping_address'),
    customerNote: text('customer_note'),
    paymentMethod: text('payment_method'),
    paymentSlipUrl: text('payment_slip_url'),
    paymentStatus: text('payment_status').notNull().default('unpaid'),
    reservedUntil: timestamp('reserved_until', { withTimezone: true }),
    paymentSlipStorageKey: text('payment_slip_storage_key'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    // Nullable since 0013: NULL = public storefront customer.
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.customerId],
      foreignColumns: [customers.shopId, customers.id],
      name: 'orders_customer_fk',
    }).onDelete('restrict'),
    unique('orders_shop_id_unique').on(t.shopId, t.id),
    unique('orders_shop_number_unique').on(t.shopId, t.orderNumber),
    index('orders_shop_status_idx').on(t.shopId, t.status, t.createdAt),
    index('orders_shop_status_created_idx').on(
      t.shopId,
      t.status,
      t.createdAt.desc(),
    ),
    check(
      'orders_status_check',
      sql`${t.status} IN ('draft', 'pending_verification', 'confirmed',
                           'delivering', 'completed', 'cancelled')`,
    ),
    check(
      'orders_payment_method_check',
      sql`${t.paymentMethod} IS NULL
          OR ${t.paymentMethod} IN ('kbzpay', 'wavepay', 'cod')`,
    ),
    check(
      'orders_payment_slip_check',
      sql`${t.paymentMethod} IS NULL OR ${t.paymentMethod} = 'cod'
          OR ${t.paymentSlipUrl} IS NOT NULL
          OR ${t.paymentSlipStorageKey} IS NOT NULL`,
    ),
    check(
      'orders_payment_status_check',
      sql`${t.paymentStatus} IN ('unpaid', 'pending_verification',
                                 'cod_pending', 'partial', 'paid',
                                 'refunded')`,
    ),
    check('orders_subtotal_check', sql`${t.subtotalMinor} >= 0`),
    check(
      'orders_discount_check',
      sql`${t.discountMinor} >= 0 AND ${t.discountMinor} <= ${t.subtotalMinor}`,
    ),
    check(
      'orders_total_check',
      sql`${t.totalMinor} = ${t.subtotalMinor} - ${t.discountMinor}`,
    ),
  ],
);

// Snapshot lines: historical display never depends on the live
// catalog or current price.
export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    orderId: uuid('order_id').notNull(),
    shopProductVariantId: uuid('shop_product_variant_id'),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    variantNameSnapshot: text('variant_name_snapshot'),
    skuSnapshot: text('sku_snapshot'),
    quantity: bigint('quantity', { mode: 'number' }).notNull(),
    unitPriceMinor: money('unit_price_minor').notNull(),
    discountMinor: money('discount_minor').notNull().default(0),
    lineTotalMinor: money('line_total_minor').notNull(),
    createdAt: ts('created_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.orderId],
      foreignColumns: [orders.shopId, orders.id],
      name: 'order_items_order_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.shopId, t.shopProductVariantId],
      foreignColumns: [shopProductVariants.shopId, shopProductVariants.id],
      name: 'order_items_variant_fk',
    }).onDelete('restrict'),
    index('order_items_order_idx').on(t.shopId, t.orderId),
    check('order_items_quantity_check', sql`${t.quantity} > 0`),
    check('order_items_unit_price_check', sql`${t.unitPriceMinor} >= 0`),
    check('order_items_discount_check', sql`${t.discountMinor} >= 0`),
    check(
      'order_items_line_total_check',
      sql`${t.lineTotalMinor} = ${t.quantity} * ${t.unitPriceMinor} - ${t.discountMinor}`,
    ),
  ],
);

// Append-only (INSERT + SELECT grants only for the app role).
export const orderStatusHistory = pgTable(
  'order_status_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    orderId: uuid('order_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    // Nullable since 0013: NULL = public storefront customer.
    changedByUserId: uuid('changed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    reason: text('reason'),
    createdAt: ts('created_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.orderId],
      foreignColumns: [orders.shopId, orders.id],
      name: 'order_status_history_order_fk',
    }).onDelete('restrict'),
    index('order_status_history_order_idx').on(t.shopId, t.orderId, t.createdAt),
  ],
);

// Recorded-only: no gateway verification in Phase 1.
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    paymentMethod: text('payment_method').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    externalReference: text('external_reference'),
    status: text('status').notNull().default('recorded'),
    notes: text('notes'),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    recordedAt: ts('recorded_at'),
    createdAt: ts('created_at'),
  },
  (t) => [
    unique('payments_shop_id_unique').on(t.shopId, t.id),
    index('payments_shop_recorded_idx').on(t.shopId, t.recordedAt),
    check('payments_method_check', methodCheck(t.paymentMethod)),
    check('payments_amount_check', sql`${t.amountMinor} > 0`),
    check('payments_status_check', sql`${t.status} IN ('recorded', 'voided')`),
  ],
);

export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    orderId: uuid('order_id').notNull(),
    amountMinor: money('amount_minor').notNull(),
    createdAt: ts('created_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.paymentId],
      foreignColumns: [payments.shopId, payments.id],
      name: 'payment_allocations_payment_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.shopId, t.orderId],
      foreignColumns: [orders.shopId, orders.id],
      name: 'payment_allocations_order_fk',
    }).onDelete('restrict'),
    index('payment_allocations_order_idx').on(t.shopId, t.orderId),
    index('payment_allocations_payment_idx').on(t.shopId, t.paymentId),
    check('payment_allocations_amount_check', sql`${t.amountMinor} > 0`),
  ],
);

// Separate refund record (OD-09) — never a negative allocation.
export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    orderId: uuid('order_id').notNull(),
    paymentId: uuid('payment_id'),
    amountMinor: money('amount_minor').notNull(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    refundMethod: text('refund_method').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('recorded'),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    recordedAt: ts('recorded_at'),
    createdAt: ts('created_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.shopId, t.orderId],
      foreignColumns: [orders.shopId, orders.id],
      name: 'refunds_order_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.shopId, t.paymentId],
      foreignColumns: [payments.shopId, payments.id],
      name: 'refunds_payment_fk',
    }).onDelete('restrict'),
    index('refunds_order_idx').on(t.shopId, t.orderId),
    check('refunds_method_check', methodCheck(t.refundMethod)),
    check('refunds_amount_check', sql`${t.amountMinor} > 0`),
    check('refunds_status_check', sql`${t.status} IN ('recorded', 'voided')`),
  ],
);

// 0023 — shop payment methods + structured payment claims.
export const shopPaymentMethods = pgTable('shop_payment_methods', {
  id: uuid('id').primaryKey().defaultRandom(),
  shopId: uuid('shop_id').notNull().references(() => shops.id, { onDelete: 'restrict' }),
  method: text('method').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(false),
  accountHolderName: text('account_holder_name'),
  accountNumber: text('account_number'),
  bankName: text('bank_name'),
  qrImageUrl: text('qr_image_url'),
  instructions: text('instructions'),
  displayOrder: bigint('display_order', { mode: 'number' }).notNull().default(0),
  createdAt: ts('created_at'), updatedAt: ts('updated_at'),
}, (t) => [unique('shop_payment_methods_shop_method_unique').on(t.shopId, t.method),
  unique('shop_payment_methods_shop_id_unique').on(t.shopId, t.id)]);

export const orderPaymentClaims = pgTable('order_payment_claims', {
  id: uuid('id').primaryKey().defaultRandom(),
  shopId: uuid('shop_id').notNull().references(() => shops.id, { onDelete: 'restrict' }),
  orderId: uuid('order_id').notNull(),
  method: text('method').notNull(),
  status: text('status').notNull().default('pending_verification'),
  claimedAmountMinor: money('claimed_amount_minor'),
  verifiedAmountMinor: money('verified_amount_minor'),
  currencyCode: char('currency_code', { length: 3 }).notNull(),
  transactionReference: text('transaction_reference'),
  createdAt: ts('created_at'), updatedAt: ts('updated_at'),
}, (t) => [unique('order_payment_claims_shop_id_unique').on(t.shopId, t.id),
  index('order_payment_claims_order_idx').on(t.shopId, t.orderId)]);
