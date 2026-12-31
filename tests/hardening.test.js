import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  ALL_MIGRATIONS,
  applyMigrations,
  pglitePool,
  seedUserSession,
} from './helpers/auth.js';
import { toSafeMinor, mulMinor, addMinor, sumMinor } from '../src/services/money.js';
import { validateSlipDataUrl } from '../src/storage/slip-storage.js';
import { getAiProvider } from '../src/ai/provider.js';
import { buildAssistantReply, buildAssistantReplyWithProvider } from '../src/services/assistant.js';
import { checkPublicRateLimit } from '../src/services/rate-limit.js';

/**
 * Hardening workstream B (spec §4-5, brief §7): payment_status
 * separation, public-checkout idempotency, subscription policy,
 * reservation expiry, money safe-integer bounds, assistant
 * variant stock, slip magic bytes, PG rate limiting, disabled
 * AiProvider. Uses the first-party-auth test helper (cookie
 * session) and applies 0015 on top of the shared migration list.
 */

const SLUG = 'hardening-glow';
const PNG_SLIP = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const JPEG_SLIP = `data:image/jpeg;base64,${Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
]).toString('base64')}`;
const PHONE = '09123456789';

let db;
let pool;
let app;
let owner;
let manager;
let shopId;
let serumVariant;
let cheapLipVariant;
let expensiveLipVariant;

const orderBody = (overrides = {}) => ({
  customerName: 'Aye Aye',
  customerPhone: PHONE,
  shippingAddress: 'No. 1, Pyay Road, Yangon',
  paymentMethod: 'cod',
  items: [{ variantId: serumVariant, quantity: 1 }],
  ...overrides,
});
const publicOrder = (body, slug = SLUG) =>
  request(app).post(`/public/shops/${slug}/orders`).send(body);

async function quantity(variantId) {
  const res = await request(app)
    .get(`/shops/${shopId}/variants/${variantId}/quantity`)
    .set(owner.headers)
    .expect(200);
  return res.body.quantityOnHand;
}

async function orderRow(orderId) {
  const { rows } = await db.query(
    `SELECT status, payment_status, reserved_until
       FROM orders WHERE id = $1`,
    [orderId],
  );
  return rows[0];
}

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db, [
    ...ALL_MIGRATIONS.filter((f) => f !== '0023_full_payment_cod.sql'),
    '0015_hardening.sql',
    '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql',
    '0023_full_payment_cod.sql',
  ]);
  pool = pglitePool(db);
  app = createApp({ pool });
  owner = await seedUserSession(db, { email: 'owner@hardening.example' });
  manager = await seedUserSession(db, { email: 'manager@hardening.example' });

  const shop = await request(app)
    .post('/shops')
    .set(owner.headers)
    .send({ name: 'Hardening Glow', slug: SLUG, currencyCode: 'MMK' })
    .expect(201);
  shopId = shop.body.shop.id;
  await request(app).put(`/shops/${shopId}/payment-methods`).set(owner.headers)
    .send({ paymentMethods: [{ method: 'cod', enabled: true },
      { method: 'kbzpay', enabled: true, accountHolderName: 'Test', accountNumber: '09123456789' },
      { method: 'wavepay', enabled: true, accountHolderName: 'Test', accountNumber: '09123456789' }] }).expect(200);
  await db.query(
    `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
     VALUES ($1, $2, 'MANAGER', 'active', now())`,
    [shopId, manager.userId],
  );

  const serum = await request(app)
    .post(`/shops/${shopId}/products`)
    .set(owner.headers)
    .send({
      customName: 'Glow Serum',
      category: 'serum',
      variants: [
        { customVariantName: '30ml', priceMinor: 2500000, stockQuantity: 100 },
      ],
    })
    .expect(201);
  serumVariant = serum.body.variants[0].id;

  // Multi-variant product: cheap variant has little stock, the
  // expensive one plenty — assistant must quote the cheap
  // variant's exact stock, not the aggregate.
  const lip = await request(app)
    .post(`/shops/${shopId}/products`)
    .set(owner.headers)
    .send({
      customName: 'Hardening Lipstick',
      category: 'makeup',
      variants: [
        { customVariantName: 'Red', priceMinor: 100000, stockQuantity: 2 },
        { customVariantName: 'Pink', priceMinor: 200000, stockQuantity: 50 },
      ],
    })
    .expect(201);
  cheapLipVariant = lip.body.variants[0].id;
  expensiveLipVariant = lip.body.variants[1].id;
});

describe('payment_status separation (COD vs transfer)', () => {
  it('COD: fulfillment confirmed, payment cod_pending, 7d reservation', async () => {
    const before = await quantity(serumVariant);
    const res = await publicOrder(orderBody()).expect(201);
    const order = res.body.order;
    expect(order).toMatchObject({
      status: 'confirmed',
      paymentStatus: 'cod_pending',
      paymentMethod: 'cod',
    });
    const days =
      (new Date(order.reservedUntil) - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
    expect(await quantity(serumVariant)).toBe(before - 1);

    // Delivering keeps cod_pending; completing collects the cash.
    const delivering = await request(app)
      .patch(`/shops/${shopId}/orders/${order.orderId}/status`)
      .set(owner.headers)
      .send({ status: 'delivering' })
      .expect(200);
    expect(delivering.body.paymentStatus).toBe('cod_pending');
    const completed = await request(app)
      .patch(`/shops/${shopId}/orders/${order.orderId}/status`)
      .set(owner.headers)
      .send({ status: 'completed' })
      .expect(200);
    expect(completed.body.paymentStatus).toBe('paid');
    const row = await orderRow(order.orderId);
    expect(row).toMatchObject({ status: 'completed', payment_status: 'paid' });
    expect(row.reserved_until).toBeNull();
  });

  it('transfer: pending_verification both, 48h reservation, confirm pays', async () => {
    const res = await publicOrder(
      orderBody({ paymentMethod: 'kbzpay', paymentSlip: PNG_SLIP }),
    ).expect(201);
    const order = res.body.order;
    expect(order).toMatchObject({
      status: 'pending_verification',
      paymentStatus: 'pending_verification',
    });
    const hours = (new Date(order.reservedUntil) - Date.now()) / (60 * 60 * 1000);
    expect(hours).toBeGreaterThan(47);
    expect(hours).toBeLessThan(49);

    const list = await request(app)
      .get(`/shops/${shopId}/orders?status=pending_verification`)
      .set(owner.headers)
      .expect(200);
    const listed = list.body.orders.find((o) => o.id === order.orderId);
    expect(listed.payment_status).toBe('pending_verification');
    expect(listed.has_payment_slip).toBe(true);

    const confirmed = await request(app)
      .patch(`/shops/${shopId}/orders/${order.orderId}/status`)
      .set(owner.headers)
      .send({ status: 'confirmed' })
      .expect(200);
    expect(confirmed.body).toMatchObject({
      status: 'confirmed',
      fromStatus: 'pending_verification',
      paymentStatus: 'paid',
    });
    const row = await orderRow(order.orderId);
    expect(row.payment_status).toBe('paid');
    expect(row.reserved_until).toBeNull();
  });
});

describe('public checkout idempotency', () => {
  it('same key + same body replays; stock deducted once', async () => {
    const before = await quantity(serumVariant);
    const body = orderBody();
    const first = await publicOrder(body)
      .set('Idempotency-Key', 'checkout-key-1')
      .expect(201);
    const replay = await publicOrder(body)
      .set('Idempotency-Key', 'checkout-key-1')
      .expect(201);
    expect(replay.body.order.orderId).toBe(first.body.order.orderId);
    expect(replay.body.order.orderNumber).toBe(first.body.order.orderNumber);
    expect(await quantity(serumVariant)).toBe(before - 1);
  });

  it('same key + different body is 409 IDEMPOTENCY_CONFLICT', async () => {
    const res = await publicOrder(
      orderBody({ items: [{ variantId: serumVariant, quantity: 2 }] }),
    )
      .set('Idempotency-Key', 'checkout-key-1')
      .expect(409);
    expect(res.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('key is optional: no key still creates distinct orders', async () => {
    const a = await publicOrder(orderBody()).expect(201);
    const b = await publicOrder(orderBody()).expect(201);
    expect(a.body.order.orderId).not.toBe(b.body.order.orderId);
  });
});

describe('subscription policy for public orders', () => {
  it('past_due and expired reject orders, browsing still works', async () => {
    try {
      await db.query(
        `UPDATE subscriptions SET status = 'past_due' WHERE shop_id = $1`,
        [shopId],
      );
      const pastDue = await publicOrder(orderBody()).expect(403);
      expect(pastDue.body.error.code).toBe('SUBSCRIPTION_READ_ONLY');
      await request(app).get(`/public/shops/${SLUG}`).expect(200);

      await db.query(
        `UPDATE subscriptions
            SET status = 'active',
                current_period_start = now() - interval '31 days',
                current_period_end = now() - interval '1 day'
          WHERE shop_id = $1`,
        [shopId],
      );
      const expired = await publicOrder(orderBody()).expect(403);
      expect(expired.body.error.code).toBe('SUBSCRIPTION_READ_ONLY');
    } finally {
      // Restore an active, in-period subscription for later tests.
      await db.query(
        `UPDATE subscriptions
            SET status = 'trialing',
                current_period_start = now(),
                current_period_end = now() + interval '14 days'
          WHERE shop_id = $1`,
        [shopId],
      );
    }
  });

  it('no subscription rejects orders, browsing still works', async () => {
    const shop = await request(app)
      .post('/shops')
      .set(owner.headers)
      .send({ name: 'No Sub Glow', slug: 'no-sub-glow', currencyCode: 'MMK' })
      .expect(201);
    await db.query('DELETE FROM subscriptions WHERE shop_id = $1', [
      shop.body.shop.id,
    ]);
    const res = await publicOrder(orderBody(), 'no-sub-glow').expect(403);
    expect(res.body.error.code).toBe('SUBSCRIPTION_READ_ONLY');
    await request(app).get('/public/shops/no-sub-glow').expect(200);
  });
});

describe('reservation expiry release', () => {
  it('releases expired transfer + COD once, restores stock, idempotent', async () => {
    const transfer = await publicOrder(
      orderBody({ paymentMethod: 'wavepay', paymentSlip: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB' }),
    ).expect(201);
    const cod = await publicOrder(orderBody()).expect(201);
    const stockAfterOrders = await quantity(serumVariant);
    await db.query(
      `UPDATE orders SET reserved_until = now() - interval '1 hour'
        WHERE id = ANY($1::uuid[])`,
      [[transfer.body.order.orderId, cod.body.order.orderId]],
    );

    // Manager may not release; owner may.
    await request(app)
      .post(`/shops/${shopId}/orders/release-expired`)
      .set(manager.headers)
      .send({})
      .expect(403);
    const released = await request(app)
      .post(`/shops/${shopId}/orders/release-expired`)
      .set(owner.headers)
      .send({})
      .expect(200);
    expect(released.body.count).toBe(2);
    expect(released.body.released).toEqual(
      expect.arrayContaining([
        transfer.body.order.orderId,
        cod.body.order.orderId,
      ]),
    );
    expect(await quantity(serumVariant)).toBe(stockAfterOrders + 2);
    for (const id of [transfer.body.order.orderId, cod.body.order.orderId]) {
      const row = await orderRow(id);
      expect(row).toMatchObject({ status: 'cancelled', payment_status: 'unpaid' });
      expect(row.reserved_until).toBeNull();
    }

    const again = await request(app)
      .post(`/shops/${shopId}/orders/release-expired`)
      .set(owner.headers)
      .send({})
      .expect(200);
    expect(again.body.count).toBe(0);
    expect(await quantity(serumVariant)).toBe(stockAfterOrders + 2);
  });
});

describe('money safe-integer bounds', () => {
  it('unit: boundary values pass, beyond throws VALIDATION', () => {
    expect(toSafeMinor('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
    expect(toSafeMinor('-9007199254740991')).toBe(Number.MIN_SAFE_INTEGER);
    expect(() => toSafeMinor('9007199254740992')).toThrowError(
      /safe integer/,
    );
    expect(mulMinor(3, 2500000)).toBe(7500000);
    expect(() => mulMinor(2, Number.MAX_SAFE_INTEGER)).toThrowError(
      /safe integer/,
    );
    expect(addMinor(Number.MAX_SAFE_INTEGER, 0)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => addMinor(Number.MAX_SAFE_INTEGER, 1)).toThrowError(
      /safe integer/,
    );
    expect(sumMinor([1, 2, 3])).toBe(6);
    expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 1])).toThrowError(
      /safe integer/,
    );
  });

  it('API: line total overflow is rejected, not rounded', async () => {
    await db.query(
      `UPDATE product_prices SET amount_minor = $2
        WHERE shop_id = $1 AND shop_product_variant_id = $3`,
      [shopId, String(Number.MAX_SAFE_INTEGER), serumVariant],
    );
    try {
      const res = await publicOrder(
        orderBody({ items: [{ variantId: serumVariant, quantity: 2 }] }),
      ).expect(400);
      expect(res.body.error.code).toBe('VALIDATION');
      expect(res.body.error.message).toMatch(/safe integer/);
    } finally {
      await db.query(
        `UPDATE product_prices SET amount_minor = 2500000
          WHERE shop_id = $1 AND shop_product_variant_id = $2`,
        [shopId, serumVariant],
      );
    }
  });
});

describe('assistant variant-level stock', () => {
  it('quotes the chosen variant exact stock, not the aggregate', async () => {
    const res = await request(app)
      .post(`/public/shops/${SLUG}/assistant`)
      .send({ message: 'lipstick' })
      .expect(200);
    const lip = res.body.products.find((p) => p.name === 'Hardening Lipstick');
    expect(lip).toBeTruthy();
    expect(lip.variantId).toBe(cheapLipVariant);
    expect(lip.variantId).not.toBe(expensiveLipVariant);
    expect(lip.stock).toBe(2);
    expect(res.body.reply).toContain('stock 2');
  });
});

describe('slip magic-byte validation', () => {
  it('unit: declared type must match signature', () => {
    expect(validateSlipDataUrl(PNG_SLIP).contentType).toBe('image/png');
    expect(validateSlipDataUrl(JPEG_SLIP).contentType).toBe('image/jpeg');
    const fakePng = `data:image/png;base64,${Buffer.from('not an image').toString('base64')}`;
    expect(() => validateSlipDataUrl(fakePng)).toThrowError(/does not match/);
    const pngAsJpeg = PNG_SLIP.replace('image/png', 'image/jpeg');
    expect(() => validateSlipDataUrl(pngAsJpeg)).toThrowError(/does not match/);
  });

  it('API: fake slip rejected, real jpeg accepted, oversized rejected', async () => {
    const fake = await publicOrder(
      orderBody({
        paymentMethod: 'kbzpay',
        paymentSlip: `data:image/png;base64,${Buffer.from('hello world').toString('base64')}`,
      }),
    ).expect(400);
    expect(fake.body.error.code).toBe('VALIDATION');

    await publicOrder(
      orderBody({ paymentMethod: 'kbzpay', paymentSlip: JPEG_SLIP }),
    ).expect(201);

    const oversized = await publicOrder(
      orderBody({
        paymentMethod: 'kbzpay',
        paymentSlip: `data:image/png;base64,${'A'.repeat(2_800_000)}`,
      }),
    ).expect(400);
    expect(oversized.body.error.message).toContain('at most 2MB');
  });
});

describe('PG rate limiting + disabled AI provider', () => {
  it('publicOrders bucket: 20 allowed, 21st RATE_LIMITED', async () => {
    const now = new Date('2026-12-19T12:00:00Z');
    for (let i = 0; i < 20; i++) {
      await checkPublicRateLimit(pool, {
        scope: 'publicOrders',
        identifier: 'hardening-test-ip',
        now,
      });
    }
    await expect(
      checkPublicRateLimit(pool, {
        scope: 'publicOrders',
        identifier: 'hardening-test-ip',
        now,
      }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('no provider configured (incl. deepseek) -> deterministic fallback', async () => {
    expect(getAiProvider({}).isEnabled()).toBe(false);
    expect(getAiProvider({ AI_PROVIDER: 'deepseek' }).isEnabled()).toBe(false);
    await expect(getAiProvider({}).generate({})).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
    });
    const products = [
      {
        id: 'p1', name: 'Glow Serum', category: 'serum', imageUrl: null,
        skinTypes: ['oily'], targetConcerns: ['acne'], keyIngredients: [],
        priceMinor: 2500000, stock: 5, variantId: 'v1',
      },
    ];
    const viaProvider = await buildAssistantReplyWithProvider(
      'oily acne serum', products, 'MMK', { provider: getAiProvider({}) },
    );
    expect(viaProvider).toEqual(
      buildAssistantReply('oily acne serum', products, 'MMK'),
    );
  });
});

describe('0015 backfill of legacy orders', () => {
  it('COD pending -> confirmed/cod_pending; transfer pending keeps 48h hold', async () => {
    const legacy = new PGlite();
    try {
      await applyMigrations(legacy, ALL_MIGRATIONS);
      const { rows: users } = await legacy.query(
        `INSERT INTO users (display_name, email, status)
         VALUES ('Legacy', 'legacy@example.com', 'active') RETURNING id`,
      );
      const { rows: shops } = await legacy.query(
        `INSERT INTO shops (name, slug, currency_code, created_by_user_id)
         VALUES ('Legacy Glow', 'legacy-glow', 'MMK', $1) RETURNING id`,
        [users[0].id],
      );
      const legacyShopId = shops[0].id;
      const insert = (number, method, status, slip) =>
        legacy.query(
          `INSERT INTO orders
             (shop_id, order_number, status, currency_code,
              subtotal_minor, total_minor, payment_method,
              payment_slip_url, created_by_user_id, created_at)
           VALUES ($1, $2, $3, 'MMK', 1000, 1000, $4, $5, NULL,
                   now() - interval '1 day')`,
          [legacyShopId, number, status, method, slip],
        );
      await insert('ORD-LEGACY-COD', 'cod', 'pending_verification', null);
      await insert('ORD-LEGACY-KBZ', 'kbzpay', 'pending_verification', PNG_SLIP);
      await insert('ORD-LEGACY-DONE', 'cod', 'completed', null);

      await applyMigrations(legacy, ['0015_hardening.sql']);
      const { rows } = await legacy.query(
        `SELECT order_number, status, payment_status, reserved_until
           FROM orders ORDER BY order_number`,
      );
      const byNumber = Object.fromEntries(rows.map((r) => [r.order_number, r]));
      expect(byNumber['ORD-LEGACY-COD']).toMatchObject({
        status: 'confirmed',
        payment_status: 'cod_pending',
      });
      expect(byNumber['ORD-LEGACY-COD'].reserved_until).not.toBeNull();
      expect(byNumber['ORD-LEGACY-KBZ']).toMatchObject({
        status: 'pending_verification',
        payment_status: 'pending_verification',
      });
      expect(byNumber['ORD-LEGACY-KBZ'].reserved_until).not.toBeNull();
      expect(byNumber['ORD-LEGACY-DONE']).toMatchObject({
        status: 'completed',
        payment_status: 'paid',
      });
    } finally {
      await legacy.close();
    }
  });
});
