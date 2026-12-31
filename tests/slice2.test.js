import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { setPrice } from '../src/services/pricing.js';
import {
  applyInventoryMovement,
  getQuantityOnHand,
} from '../src/services/inventory.js';
import {
  cancelOrder,
  confirmOrder,
  createDraftOrder,
} from '../src/services/orders.js';
import {
  allocatePayment,
  getOrderPaymentStatus,
  recordRefund,
} from '../src/services/payments.js';
import { generateOrderNumber } from '../src/services/order-number.js';

const MIGRATIONS = [
  '0001_db01_foundation.sql',
  '0002_db02_auth_tenancy.sql',
  '0003_db03_central_catalog.sql',
  '0004_rls_grants.sql',
  '0005_db04_shop_catalog_pricing.sql',
  '0006_db05_inventory.sql',
  '0007_db06_customers_orders_payments.sql',
  '0008_rls_grants_slice2.sql',
  '0009_db07_finance_subscription.sql',
  '0010_db08_audit_ops.sql',
  '0011_rls_grants_slice3.sql',
  '0012_product_metadata.sql',
  '0013_phase2a_storefront.sql',
  '0014_first_party_auth.sql', '0020_user_phone.sql', '0021_shop_branding.sql',
  '0022_competitor_features.sql',
  '0015_hardening.sql',
  '0016_members_platform.sql',
  '0017_catalog_images_visibility.sql',
  '0023_full_payment_cod.sql',
];

const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';
const SHOP_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SHOP_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const PRODUCT_1 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const PRODUCT_2 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const VARIANT_1 = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const VARIANT_2 = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

let db;
const client = { query: (sql, params) => db.query(sql, params) };

/** Run fn as cosmatic_app with tenant context; commit on success. */
async function asApp(context, fn) {
  const { shopId = '', userId = USER_A, isPlatformAdmin = false } = context ?? {};
  await db.exec('BEGIN');
  try {
    await db.exec('SET LOCAL ROLE cosmatic_app');
    await db.query(
      `SELECT set_config('app.shop_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.is_platform_admin', $3, true)`,
      [shopId, userId, isPlatformAdmin ? 'true' : 'false'],
    );
    const result = await fn(client);
    await db.exec('COMMIT');
    return result;
  } catch (err) {
    await db.exec('ROLLBACK').catch(() => {});
    throw err;
  }
}

const asShopA = (fn) => asApp({ shopId: SHOP_A, userId: USER_A }, fn);
const asShopB = (fn) => asApp({ shopId: SHOP_B, userId: USER_B }, fn);

let shopProductA; // central-linked listing in shop A
let variantA; // shop variant of VARIANT_1
let customVariantA;

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
  }
  await db.exec(`
    INSERT INTO users (id, display_name) VALUES
      ('${USER_A}', 'Owner A'), ('${USER_B}', 'Owner B');
    INSERT INTO shops (id, name, slug, currency_code, created_by_user_id) VALUES
      ('${SHOP_A}', 'Shop A', 'shop-a', 'MMK', '${USER_A}'),
      ('${SHOP_B}', 'Shop B', 'shop-b', 'MMK', '${USER_B}');
    INSERT INTO products (id, name) VALUES
      ('${PRODUCT_1}', 'Serum One'), ('${PRODUCT_2}', 'Cream Two');
    INSERT INTO product_variants (id, product_id, sku, name) VALUES
      ('${VARIANT_1}', '${PRODUCT_1}', 'SER-50', '50ml'),
      ('${VARIANT_2}', '${PRODUCT_2}', 'CRM-30', '30ml');
  `);

  // Shop A catalog fixtures through the app role + RLS.
  await asShopA(async (c) => {
    const sp = await c.query(
      `INSERT INTO shop_products (shop_id, central_product_id, created_by_user_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [SHOP_A, PRODUCT_1, USER_A],
    );
    shopProductA = sp.rows[0].id;
    const sv = await c.query(
      `INSERT INTO shop_product_variants
         (shop_id, shop_product_id, central_variant_id, sku)
       VALUES ($1, $2, $3, 'A-SER-50') RETURNING id`,
      [SHOP_A, shopProductA, VARIANT_1],
    );
    variantA = sv.rows[0].id;
    const cp = await c.query(
      `INSERT INTO shop_products (shop_id, custom_name, created_by_user_id)
       VALUES ($1, 'Local Balm', $2) RETURNING id`,
      [SHOP_A, USER_A],
    );
    const cv = await c.query(
      `INSERT INTO shop_product_variants
         (shop_id, shop_product_id, custom_variant_name, sku)
       VALUES ($1, $2, 'Small', 'A-BALM-S') RETURNING id`,
      [SHOP_A, cp.rows[0].id],
    );
    customVariantA = cv.rows[0].id;
  });
});

describe('DB-04 shop catalog + pricing', () => {
  it('XOR check rejects central+custom and neither', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO shop_products
             (shop_id, central_product_id, custom_name, created_by_user_id)
           VALUES ($1, $2, 'Both', $3)`,
          [SHOP_A, PRODUCT_2, USER_A],
        ),
      ),
    ).rejects.toThrow(/shop_products_xor_check/);
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO shop_products (shop_id, created_by_user_id)
           VALUES ($1, $2)`,
          [SHOP_A, USER_A],
        ),
      ),
    ).rejects.toThrow(/shop_products_xor_check/);
  });

  it('duplicate central listing per shop is rejected', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO shop_products (shop_id, central_product_id, created_by_user_id)
           VALUES ($1, $2, $3)`,
          [SHOP_A, PRODUCT_1, USER_A],
        ),
      ),
    ).rejects.toThrow(/shop_products_central_unique/);
  });

  it('central variant from another product is rejected by trigger', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO shop_product_variants
             (shop_id, shop_product_id, central_variant_id)
           VALUES ($1, $2, $3)`,
          [SHOP_A, shopProductA, VARIANT_2],
        ),
      ),
    ).rejects.toThrow(/does not belong/);
  });

  it('variant XOR rejects central+custom name together', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO shop_product_variants
             (shop_id, shop_product_id, central_variant_id, custom_variant_name)
           VALUES ($1, $2, $3, 'Nope')`,
          [SHOP_A, shopProductA, VARIANT_1],
        ),
      ),
    ).rejects.toThrow(/shop_product_variants_xor_check/);
  });

  it('shop SKU is unique per shop', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO shop_product_variants
             (shop_id, shop_product_id, custom_variant_name, sku)
           VALUES ($1, $2, 'Copy', 'A-SER-50')`,
          [SHOP_A, shopProductA],
        ),
      ),
    ).rejects.toThrow(/shop_product_variants_sku_unique/);
  });

  it('price currency mismatch with shop currency is rejected', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO product_prices
             (shop_id, shop_product_variant_id, amount_minor, currency_code,
              created_by_user_id)
           VALUES ($1, $2, 1000, 'USD', $3)`,
          [SHOP_A, variantA, USER_A],
        ),
      ),
    ).rejects.toThrow(/does not match shop currency/);
  });

  it('setPrice writes current price + history atomically', async () => {
    const first = await asShopA((c) =>
      setPrice(c, {
        shopId: SHOP_A,
        variantId: variantA,
        amountMinor: 1500000, // 15,000 MMK in minor units (exponent 2)
        changedByUserId: USER_A,
      }),
    );
    expect(first.oldAmountMinor).toBeNull();
    const second = await asShopA((c) =>
      setPrice(c, {
        shopId: SHOP_A,
        variantId: variantA,
        amountMinor: 1600000,
        changedByUserId: USER_A,
        reason: 'supplier increase',
      }),
    );
    expect(second.oldAmountMinor).toBe(1500000);
    await asShopA(async (c) => {
      const price = await c.query(
        `SELECT amount_minor::bigint AS a, currency_code FROM product_prices
          WHERE shop_id = $1 AND shop_product_variant_id = $2`,
        [SHOP_A, variantA],
      );
      expect(Number(price.rows[0].a)).toBe(1600000);
      expect(price.rows[0].currency_code).toBe('MMK');
      const history = await c.query(
        `SELECT old_amount_minor::bigint AS o, new_amount_minor::bigint AS n
           FROM price_history
          WHERE shop_id = $1 AND shop_product_variant_id = $2
          ORDER BY changed_at, new_amount_minor`,
        [SHOP_A, variantA],
      );
      expect(history.rows).toHaveLength(2);
      expect(history.rows[0].o).toBeNull();
      expect(Number(history.rows[1].o)).toBe(1500000);
    });
    // Price the custom variant too, for order tests.
    await asShopA((c) =>
      setPrice(c, {
        shopId: SHOP_A,
        variantId: customVariantA,
        amountMinor: 500000,
        changedByUserId: USER_A,
      }),
    );
  });

  it('price_history is append-only for the app role', async () => {
    await expect(
      asShopA((c) =>
        c.query(`UPDATE price_history SET reason = 'tamper' WHERE shop_id = $1`, [
          SHOP_A,
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asShopA((c) =>
        c.query(`DELETE FROM price_history WHERE shop_id = $1`, [SHOP_A]),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('DB-05 inventory ledger', () => {
  it('movement updates balance; negative stock is rejected', async () => {
    const opened = await asShopA((c) =>
      applyInventoryMovement(c, {
        shopId: SHOP_A,
        variantId: variantA,
        movementType: 'opening',
        quantityDelta: 10,
        createdByUserId: USER_A,
      }),
    );
    expect(opened.quantityOnHand).toBe(10);
    await asShopA((c) =>
      applyInventoryMovement(c, {
        shopId: SHOP_A,
        variantId: customVariantA,
        movementType: 'purchase',
        quantityDelta: 5,
        createdByUserId: USER_A,
      }),
    );
    await expect(
      asShopA((c) =>
        applyInventoryMovement(c, {
          shopId: SHOP_A,
          variantId: variantA,
          movementType: 'sale',
          quantityDelta: -11,
          createdByUserId: USER_A,
        }),
      ),
    ).rejects.toThrow(/insufficient stock/);
    const onHand = await asShopA((c) =>
      getQuantityOnHand(c, { shopId: SHOP_A, variantId: variantA }),
    );
    expect(onHand).toBe(10);
  });

  it('adjustment requires a reason; zero delta rejected', async () => {
    await expect(
      asShopA((c) =>
        applyInventoryMovement(c, {
          shopId: SHOP_A,
          variantId: variantA,
          movementType: 'adjustment',
          quantityDelta: -1,
          createdByUserId: USER_A,
        }),
      ),
    ).rejects.toThrow(/requires a reason/);
    await expect(
      asShopA((c) =>
        applyInventoryMovement(c, {
          shopId: SHOP_A,
          variantId: variantA,
          movementType: 'purchase',
          quantityDelta: 0,
          createdByUserId: USER_A,
        }),
      ),
    ).rejects.toThrow(/non-zero/);
  });

  it('movements are append-only for the app role', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `UPDATE inventory_movements SET quantity_delta = 99 WHERE shop_id = $1`,
          [SHOP_A],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asShopA((c) =>
        c.query(`DELETE FROM inventory_movements WHERE shop_id = $1`, [SHOP_A]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('balance reconciles to movement sum', async () => {
    const { rows } = await db.query(
      `SELECT b.quantity_on_hand::bigint AS balance,
              COALESCE(SUM(m.quantity_delta), 0)::bigint AS movement_sum
         FROM inventory_balances b
         LEFT JOIN inventory_movements m
           ON m.shop_id = b.shop_id
          AND m.shop_product_variant_id = b.shop_product_variant_id
        WHERE b.shop_id = $1
        GROUP BY b.shop_product_variant_id, b.quantity_on_hand`,
      [SHOP_A],
    );
    for (const row of rows) {
      expect(Number(row.balance)).toBe(Number(row.movement_sum));
    }
  });
});

describe('DB-06 orders + payments', () => {
  let orderId;
  let paymentId;

  it('order number format is ORD-YYYYMMDD-XXXXXX base32', () => {
    expect(generateOrderNumber(new Date('2026-12-12T00:00:00Z'))).toMatch(
      /^ORD-20261212-[A-Z2-7]{6}$/,
    );
  });

  it('draft order snapshots prices and does not deduct stock', async () => {
    const order = await asShopA((c) =>
      createDraftOrder(c, {
        shopId: SHOP_A,
        items: [
          { variantId: variantA, quantity: 2 },
          { variantId: customVariantA, quantity: 1 },
        ],
        createdByUserId: USER_A,
      }),
    );
    orderId = order.orderId;
    expect(order.orderNumber).toMatch(/^ORD-\d{8}-[A-Z2-7]{6}$/);
    expect(order.totalMinor).toBe(2 * 1600000 + 500000);
    const onHand = await asShopA((c) =>
      getQuantityOnHand(c, { shopId: SHOP_A, variantId: variantA }),
    );
    expect(onHand).toBe(10);
    await asShopA(async (c) => {
      const items = await c.query(
        `SELECT product_name_snapshot, unit_price_minor::bigint AS p
           FROM order_items WHERE shop_id = $1 AND order_id = $2
          ORDER BY unit_price_minor DESC`,
        [SHOP_A, orderId],
      );
      expect(items.rows[0].product_name_snapshot).toBe('Serum One');
      expect(Number(items.rows[0].p)).toBe(1600000);
      expect(items.rows[1].product_name_snapshot).toBe('Local Balm');
    });
  });

  it('confirm deducts stock; double confirm rejected', async () => {
    await asShopA((c) => confirmOrder(c, { shopId: SHOP_A, orderId, userId: USER_A }));
    const onHand = await asShopA((c) =>
      getQuantityOnHand(c, { shopId: SHOP_A, variantId: variantA }),
    );
    expect(onHand).toBe(8);
    const customOnHand = await asShopA((c) =>
      getQuantityOnHand(c, { shopId: SHOP_A, variantId: customVariantA }),
    );
    expect(customOnHand).toBe(4);
    await expect(
      asShopA((c) => confirmOrder(c, { shopId: SHOP_A, orderId, userId: USER_A })),
    ).rejects.toThrow(/cannot confirm/);
  });

  it('allocation cap and payment status derivation', async () => {
    const payment = await asShopA(async (c) => {
      const inserted = await c.query(
        `INSERT INTO payments
           (shop_id, payment_method, amount_minor, currency_code, recorded_by_user_id)
         VALUES ($1, 'kbzpay', 4000000, 'MMK', $2) RETURNING id`,
        [SHOP_A, USER_A],
      );
      return inserted.rows[0].id;
    });
    paymentId = payment;
    // Order total is 3,700,000; allocating more must fail.
    await expect(
      asShopA((c) =>
        allocatePayment(c, {
          shopId: SHOP_A,
          paymentId,
          orderId,
          amountMinor: 3700001,
        }),
      ),
    ).rejects.toThrow(/exceeds order total/);
    await asShopA((c) =>
      allocatePayment(c, { shopId: SHOP_A, paymentId, orderId, amountMinor: 2000000 }),
    );
    let status = await asShopA((c) =>
      getOrderPaymentStatus(c, { shopId: SHOP_A, orderId }),
    );
    expect(status.status).toBe('partial');
    expect(status.netPaidMinor).toBe(2000000);
    await asShopA((c) =>
      allocatePayment(c, { shopId: SHOP_A, paymentId, orderId, amountMinor: 1700000 }),
    );
    status = await asShopA((c) => getOrderPaymentStatus(c, { shopId: SHOP_A, orderId }));
    expect(status.status).toBe('paid');
  });

  it('refund cap: cannot refund more than paid', async () => {
    await expect(
      asShopA((c) =>
        recordRefund(c, {
          shopId: SHOP_A,
          orderId,
          paymentId,
          amountMinor: 3700001,
          refundMethod: 'kbzpay',
          reason: 'too much',
          recordedByUserId: USER_A,
        }),
      ),
    ).rejects.toThrow(/exceeds paid amount/);
    await asShopA((c) =>
      recordRefund(c, {
        shopId: SHOP_A,
        orderId,
        paymentId,
        amountMinor: 700000,
        refundMethod: 'kbzpay',
        reason: 'customer returned balm',
        recordedByUserId: USER_A,
      }),
    );
    const status = await asShopA((c) =>
      getOrderPaymentStatus(c, { shopId: SHOP_A, orderId }),
    );
    expect(status.status).toBe('partial');
    expect(status.netPaidMinor).toBe(3000000);
  });

  it('cancel confirmed order restores stock via reversal movements', async () => {
    const order = await asShopA((c) =>
      createDraftOrder(c, {
        shopId: SHOP_A,
        items: [{ variantId: variantA, quantity: 3 }],
        createdByUserId: USER_A,
      }),
    );
    await asShopA((c) =>
      confirmOrder(c, { shopId: SHOP_A, orderId: order.orderId, userId: USER_A }),
    );
    let onHand = await asShopA((c) =>
      getQuantityOnHand(c, { shopId: SHOP_A, variantId: variantA }),
    );
    expect(onHand).toBe(5);
    await asShopA((c) =>
      cancelOrder(c, {
        shopId: SHOP_A,
        orderId: order.orderId,
        userId: USER_A,
        reason: 'customer changed mind',
      }),
    );
    onHand = await asShopA((c) =>
      getQuantityOnHand(c, { shopId: SHOP_A, variantId: variantA }),
    );
    expect(onHand).toBe(8);
    const { rows } = await db.query(
      `SELECT movement_type, quantity_delta::bigint AS d,
              reversal_of_movement_id IS NOT NULL AS has_reversal_link
         FROM inventory_movements
        WHERE shop_id = $1 AND reference_type = 'order' AND reference_id = $2
        ORDER BY created_at, movement_type`,
      [SHOP_A, order.orderId],
    );
    expect(rows.map((r) => r.movement_type).sort()).toEqual(['reversal', 'sale']);
    const reversal = rows.find((r) => r.movement_type === 'reversal');
    expect(Number(reversal.d)).toBe(3);
    expect(reversal.has_reversal_link).toBe(true);
  });

  it('confirm fails atomically when stock is insufficient', async () => {
    const order = await asShopA((c) =>
      createDraftOrder(c, {
        shopId: SHOP_A,
        items: [{ variantId: customVariantA, quantity: 99 }],
        createdByUserId: USER_A,
      }),
    );
    await expect(
      asShopA((c) =>
        confirmOrder(c, { shopId: SHOP_A, orderId: order.orderId, userId: USER_A }),
      ),
    ).rejects.toThrow(/insufficient stock/);
    const { rows } = await db.query('SELECT status FROM orders WHERE id = $1', [
      order.orderId,
    ]);
    expect(rows[0].status).toBe('draft');
  });

  it('order total check constraint rejects inconsistent totals', async () => {
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO orders
             (shop_id, order_number, currency_code, subtotal_minor,
              discount_minor, total_minor, created_by_user_id)
           VALUES ($1, 'ORD-BAD', 'MMK', 1000, 100, 9999, $2)`,
          [SHOP_A, USER_A],
        ),
      ),
    ).rejects.toThrow(/orders_total_check/);
  });
});

describe('tenant isolation on Slice 2 tables', () => {
  it('shop B cannot read shop A catalog/orders/payments', async () => {
    await asShopB(async (c) => {
      for (const table of [
        'shop_products',
        'shop_product_variants',
        'product_prices',
        'inventory_balances',
        'orders',
        'payments',
        'refunds',
      ]) {
        const { rows } = await c.query(
          `SELECT count(*)::int AS n FROM ${table} WHERE shop_id = $1`,
          [SHOP_A],
        );
        expect(rows[0].n, table).toBe(0);
      }
    });
  });

  it('no context reads 0 rows on new tenant tables (fail-closed)', async () => {
    await asApp({}, async (c) => {
      for (const table of ['shop_products', 'orders', 'inventory_movements']) {
        const { rows } = await c.query(`SELECT count(*)::int AS n FROM ${table}`);
        expect(rows[0].n, table).toBe(0);
      }
    });
  });

  it('shop B cannot insert rows into shop A (RLS WITH CHECK)', async () => {
    await expect(
      asShopB((c) =>
        c.query(
          `INSERT INTO customers (shop_id, name) VALUES ($1, 'Intruder')`,
          [SHOP_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('composite FK rejects cross-shop references even for superuser', async () => {
    // Shop B order item pointing at shop A variant: composite FK
    // (shop_id, variant_id) must reject it regardless of RLS.
    const orderB = await asShopB(async (c) => {
      const inserted = await c.query(
        `INSERT INTO orders
           (shop_id, order_number, currency_code, created_by_user_id)
         VALUES ($1, 'ORD-B-1', 'MMK', $2) RETURNING id`,
        [SHOP_B, USER_B],
      );
      return inserted.rows[0].id;
    });
    await expect(
      db.query(
        `INSERT INTO order_items
           (shop_id, order_id, shop_product_variant_id, product_name_snapshot,
            quantity, unit_price_minor, line_total_minor)
         VALUES ($1, $2, $3, 'Stolen', 1, 100, 100)`,
        [SHOP_B, orderB, variantA],
      ),
    ).rejects.toThrow(/order_items_variant_fk/);
  });

  it('customer default address is unique per customer', async () => {
    const customerId = await asShopA(async (c) => {
      const inserted = await c.query(
        `INSERT INTO customers (shop_id, name, phone)
         VALUES ($1, 'Ma Thida', '09-123') RETURNING id`,
        [SHOP_A],
      );
      const id = inserted.rows[0].id;
      await c.query(
        `INSERT INTO customer_addresses
           (shop_id, customer_id, address_text, is_default)
         VALUES ($1, $2, 'Yangon', true)`,
        [SHOP_A, id],
      );
      return id;
    });
    await expect(
      asShopA((c) =>
        c.query(
          `INSERT INTO customer_addresses
             (shop_id, customer_id, address_text, is_default)
           VALUES ($1, $2, 'Mandalay', true)`,
          [SHOP_A, customerId],
        ),
      ),
    ).rejects.toThrow(/customer_addresses_one_default/);
  });
});
