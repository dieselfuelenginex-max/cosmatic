import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pglitePool, seedUserSession } from './helpers/auth.js';
import { resetPublicRateLimits } from '../src/api/routes.js';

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

let db;
let app;
let OWNER;
let MANAGER;
let OTHER;
let managerUserId;

const SLUG = 'moon-glow';
const SLIP = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const PHONE = '09123456789';

let shopId;
let otherShopId;
let serum30;
let serum50;
let lipstick;
let otherVariantId;
let kbzpayOrderId;
let kbzpayOrderNumber;
let codOrderId;

async function quantity(variantId) {
  const res = await request(app)
    .get(`/shops/${shopId}/variants/${variantId}/quantity`)
    .set(OWNER)
    .expect(200);
  return res.body.quantityOnHand;
}

function publicOrder(body, slug = SLUG) {
  return request(app).post(`/public/shops/${slug}/orders`).send(body);
}

const orderBody = (overrides = {}) => ({
  customerName: 'Aye Aye',
  customerPhone: PHONE,
  shippingAddress: 'No. 1, Pyay Road, Yangon',
  paymentMethod: 'cod',
  items: [{ variantId: lipstick, quantity: 1 }],
  ...overrides,
});

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
  }
  OWNER = (await seedUserSession(db, { email: 'owner@example.com', displayName: 'Owner' })).headers;
  const manager = await seedUserSession(db, { email: 'manager@example.com', displayName: 'Manager' });
  MANAGER = manager.headers;
  managerUserId = manager.userId;
  OTHER = (await seedUserSession(db, { email: 'other@example.com', displayName: 'Other' })).headers;
  app = createApp({ pool: pglitePool(db) });

  const shop = await request(app)
    .post('/shops')
    .set(OWNER)
    .send({ name: 'Moon Glow', slug: SLUG, currencyCode: 'MMK' })
    .expect(201);
  shopId = shop.body.shop.id;
  // COD is opt-in for new shops (0023): owner enables it.
  await request(app).put(`/shops/${shopId}/payment-methods`).set(OWNER)
    .send({ paymentMethods: [{ method: 'cod', enabled: true }] }).expect(200);

  const serum = await request(app)
    .post(`/shops/${shopId}/products`)
    .set(OWNER)
    .send({
      customName: 'Glow Serum',
      category: 'serum',
      imageUrl: 'https://example.com/serum.png',
      skinTypes: ['oily'],
      targetConcerns: ['acne'],
      keyIngredients: ['niacinamide'],
      howToUse: 'Apply at night',
      variants: [
        { customVariantName: '30ml', sku: 'GS-30', priceMinor: 2500000, stockQuantity: 10 },
        { customVariantName: '50ml', sku: 'GS-50', priceMinor: 4000000, stockQuantity: 3 },
      ],
    })
    .expect(201);
  serum30 = serum.body.variants[0].id;
  serum50 = serum.body.variants[1].id;

  const lip = await request(app)
    .post(`/shops/${shopId}/products`)
    .set(OWNER)
    .send({
      customName: 'Matte Lipstick',
      category: 'makeup',
      variants: [
        { customVariantName: 'Red', sku: 'ML-RED', priceMinor: 1500000, stockQuantity: 5 },
      ],
    })
    .expect(201);
  lipstick = lip.body.variants[0].id;

  // Sold-out priced products appear as sold_out (0017); unpriced do not.
  await request(app)
    .post(`/shops/${shopId}/products`)
    .set(OWNER)
    .send({
      customName: 'Sold Out Cream',
      category: 'moisturizer',
      variants: [{ customVariantName: 'Jar', priceMinor: 1000000, stockQuantity: 0 }],
    })
    .expect(201);
  await request(app)
    .post(`/shops/${shopId}/products`)
    .set(OWNER)
    .send({
      customName: 'Unpriced Toner',
      category: 'other',
      variants: [{ customVariantName: '100ml', stockQuantity: 5 }],
    })
    .expect(201);

  // Second shop (cross-shop variant + duplicate slug target).
  const other = await request(app)
    .post('/shops')
    .set(OTHER)
    .send({ name: 'Other Glow', slug: 'other-glow', currencyCode: 'MMK' })
    .expect(201);
  otherShopId = other.body.shop.id;
  const otherProduct = await request(app)
    .post(`/shops/${otherShopId}/products`)
    .set(OTHER)
    .send({
      customName: 'Other Serum',
      category: 'serum',
      variants: [
        { customVariantName: '30ml', priceMinor: 900000, stockQuantity: 4 },
      ],
    })
    .expect(201);
  otherVariantId = otherProduct.body.variants[0].id;

  // Manager membership for the owner-only settings test.
  await db.query(
    `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
     VALUES ($1, $2, 'MANAGER', 'active', now())`,
    [shopId, managerUserId],
  );
});

describe('public shop fetch', () => {
  it('returns shop + in-stock priced variants without auth', async () => {
    const res = await request(app).get(`/public/shops/${SLUG}`).expect(200);
    expect(res.body.shop).toMatchObject({
      id: shopId,
      name: 'Moon Glow',
      slug: SLUG,
      currencyCode: 'MMK',
      paymentInfo: { kbzpay: null, wavepay: null },
    });
    // One row per variant; sold-out priced included (0017),
    // unpriced excluded.
    expect(res.body.total).toBe(4);
    expect(res.body.products.map((p) => p.name)).toEqual([
      'Glow Serum',
      'Glow Serum',
      'Matte Lipstick',
      'Sold Out Cream',
    ]);
    expect(res.body.products[3]).toMatchObject({
      stock: 0,
      availability: 'sold_out',
    });
    expect(res.body.products[0].availability).toBe('in_stock');
    const first = res.body.products[0];
    expect(first).toMatchObject({
      variantId: serum30,
      variantName: '30ml',
      sku: 'GS-30',
      category: 'serum',
      imageUrl: 'https://example.com/serum.png',
      skinTypes: ['oily'],
      targetConcerns: ['acne'],
      keyIngredients: ['niacinamide'],
      howToUse: 'Apply at night',
      priceMinor: 2500000,
      stock: 10,
    });
    expect(first.id).toBeTruthy();
  });

  it('search, category and pagination', async () => {
    const byName = await request(app)
      .get(`/public/shops/${SLUG}?search=lipstick`)
      .expect(200);
    expect(byName.body.total).toBe(1);
    expect(byName.body.products[0].variantId).toBe(lipstick);

    const bySku = await request(app)
      .get(`/public/shops/${SLUG}?search=GS-50`)
      .expect(200);
    expect(bySku.body.total).toBe(1);
    expect(bySku.body.products[0].variantId).toBe(serum50);

    const byCategory = await request(app)
      .get(`/public/shops/${SLUG}?category=serum`)
      .expect(200);
    expect(byCategory.body.total).toBe(2);

    const page1 = await request(app)
      .get(`/public/shops/${SLUG}?limit=2&page=1`)
      .expect(200);
    expect(page1.body.products).toHaveLength(2);
    expect(page1.body).toMatchObject({ total: 4, page: 1, limit: 2 });
    const page2 = await request(app)
      .get(`/public/shops/${SLUG}?limit=2&page=2`)
      .expect(200);
    expect(page2.body.products).toHaveLength(2);
  });

  it('404 for unknown or malformed slug', async () => {
    const res = await request(app).get('/public/shops/no-such-shop').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    await request(app).get('/public/shops/Bad%20Slug').expect(404);
  });
});

describe('owner settings (slug + payment info)', () => {
  it('manager cannot update settings (403)', async () => {
    await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(MANAGER)
      .send({ paymentInfo: { kbzpay: { name: 'Moon', phone: PHONE } } })
      .expect(403);
  });

  it('owner sets payment info; public shop + shop detail reflect it', async () => {
    const res = await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(OWNER)
      .send({ paymentInfo: { kbzpay: { name: 'Moon Glow', phone: '09987654321' } } })
      .expect(200);
    expect(res.body.shop.payment_info).toEqual({
      kbzpay: { name: 'Moon Glow', phone: '09987654321' },
      wavepay: null,
    });

    const pub = await request(app).get(`/public/shops/${SLUG}`).expect(200);
    expect(pub.body.shop.paymentInfo.kbzpay).toEqual({
      name: 'Moon Glow',
      phone: '09987654321',
    });

    const detail = await request(app).get(`/shops/${shopId}`).set(OWNER).expect(200);
    expect(detail.body.shop.payment_info.kbzpay.phone).toBe('09987654321');
  });

  it('per-key merge and explicit null clear', async () => {
    const res = await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(OWNER)
      .send({
        paymentInfo: {
          kbzpay: null,
          wavepay: { name: 'Moon Wave', phone: '09777777777' },
        },
      })
      .expect(200);
    expect(res.body.shop.payment_info).toEqual({
      kbzpay: null,
      wavepay: { name: 'Moon Wave', phone: '09777777777' },
    });
    // Restore kbzpay for later tests (merge keeps wavepay).
    const again = await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(OWNER)
      .send({ paymentInfo: { kbzpay: { name: 'Moon Glow', phone: '09987654321' } } })
      .expect(200);
    expect(again.body.shop.payment_info.wavepay).not.toBeNull();
  });

  it('duplicate slug is 409, empty body is 400', async () => {
    const dup = await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(OWNER)
      .send({ slug: 'other-glow' })
      .expect(409);
    expect(dup.body.error.code).toBe('DUPLICATE');
    await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(OWNER)
      .send({})
      .expect(400);
  });

  it('slug change moves the public storefront', async () => {
    await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(OWNER)
      .send({ slug: 'moon-glow-shop' })
      .expect(200);
    await request(app).get(`/public/shops/${SLUG}`).expect(404);
    await request(app).get('/public/shops/moon-glow-shop').expect(200);
    await request(app)
      .patch(`/shops/${shopId}/settings`)
      .set(OWNER)
      .send({ slug: SLUG })
      .expect(200);
  });
});

describe('public order placement', () => {
  it('kbzpay + slip: DB prices, aggregated items, stock deducted, customer created', async () => {
    const res = await publicOrder(
      orderBody({
        paymentMethod: 'kbzpay',
        paymentSlip: SLIP,
        customerNote: 'Please call before delivery',
        items: [
          // Client-sent price must be ignored.
          { variantId: serum30, quantity: 2, priceMinor: 1 },
          { variantId: serum30, quantity: 1 },
        ],
      }),
    ).expect(201);
    const order = res.body.order;
    kbzpayOrderId = order.orderId;
    kbzpayOrderNumber = order.orderNumber;
    expect(order).toMatchObject({
      status: 'pending_verification',
      subtotalMinor: 7500000,
      totalMinor: 7500000,
      currencyCode: 'MMK',
      paymentMethod: 'kbzpay',
    });
    expect(order.items).toEqual([
      {
        variantId: serum30,
        productName: 'Glow Serum',
        variantName: '30ml',
        quantity: 3,
        unitPriceMinor: 2500000,
        lineTotalMinor: 7500000,
      },
    ]);
    expect(await quantity(serum30)).toBe(7);

    const { rows: customers } = await db.query(
      'SELECT id FROM customers WHERE shop_id = $1 AND phone = $2',
      [shopId, PHONE],
    );
    expect(customers).toHaveLength(1);

    // NULL actors everywhere for a public order.
    const { rows } = await db.query(
      `SELECT o.created_by_user_id,
              (SELECT changed_by_user_id FROM order_status_history
                WHERE order_id = o.id) AS history_actor,
              (SELECT created_by_user_id FROM inventory_movements
                WHERE reference_type = 'order' AND reference_id = o.id
                LIMIT 1) AS movement_actor,
              (SELECT actor_user_id FROM audit_logs
                WHERE entity_id = o.id AND action = 'order.public_create'
                LIMIT 1) AS audit_actor
         FROM orders o WHERE o.id = $1`,
      [kbzpayOrderId],
    );
    expect(rows[0]).toEqual({
      created_by_user_id: null,
      history_actor: null,
      movement_actor: null,
      audit_actor: null,
    });
  });

  it('owner list + search + detail show the pending order (slip only in detail)', async () => {
    const list = await request(app)
      .get(`/shops/${shopId}/orders?status=pending_verification`)
      .set(OWNER)
      .expect(200);
    const row = list.body.orders.find((o) => o.id === kbzpayOrderId);
    expect(row).toMatchObject({
      order_number: kbzpayOrderNumber,
      customer_name: 'Aye Aye',
      customer_phone: PHONE,
      payment_method: 'kbzpay',
      has_payment_slip: true,
      shipping_address: 'No. 1, Pyay Road, Yangon',
      status: 'pending_verification',
      total_minor: 7500000,
    });
    expect(row).not.toHaveProperty('payment_slip_url');

    for (const term of ['Aye', PHONE.slice(0, 6), kbzpayOrderNumber]) {
      const found = await request(app)
        .get(`/shops/${shopId}/orders?search=${encodeURIComponent(term)}`)
        .set(OWNER)
        .expect(200);
      expect(found.body.orders.map((o) => o.id)).toContain(kbzpayOrderId);
    }

    const detail = await request(app)
      .get(`/shops/${shopId}/orders/${kbzpayOrderId}`)
      .set(OWNER)
      .expect(200);
    expect(detail.body.order).toMatchObject({
      customer_name: 'Aye Aye',
      customer_phone: PHONE,
      shipping_address: 'No. 1, Pyay Road, Yangon',
      customer_note: 'Please call before delivery',
      payment_method: 'kbzpay',
      payment_slip_url: SLIP,
    });
  });

  it('cod without slip works and reuses the customer by phone', async () => {
    const res = await publicOrder(orderBody()).expect(201);
    codOrderId = res.body.order.orderId;
    expect(res.body.order).toMatchObject({
      status: 'confirmed',
      paymentStatus: 'cod_pending',
      totalMinor: 1500000,
      paymentMethod: 'cod',
    });
    expect(await quantity(lipstick)).toBe(4);
    const { rows } = await db.query(
      'SELECT count(*)::int AS n FROM customers WHERE shop_id = $1 AND phone = $2',
      [shopId, PHONE],
    );
    expect(rows[0].n).toBe(1);
  });

  it('slip is required for kbzpay/wavepay', async () => {
    for (const paymentMethod of ['kbzpay', 'wavepay']) {
      const res = await publicOrder(orderBody({ paymentMethod })).expect(400);
      expect(res.body.error.code).toBe('VALIDATION');
      expect(res.body.error.message).toContain('paymentSlip is required');
    }
  });

  it('invalid slip type and oversized slip are rejected', async () => {
    const gif = await publicOrder(
      orderBody({
        paymentMethod: 'kbzpay',
        paymentSlip: 'data:image/gif;base64,R0lGODlhAQABAAAAADs=',
      }),
    ).expect(400);
    expect(gif.body.error.code).toBe('VALIDATION');

    const oversized = await publicOrder(
      orderBody({
        paymentMethod: 'kbzpay',
        paymentSlip: `data:image/png;base64,${'A'.repeat(2_800_000)}`,
      }),
    ).expect(400);
    expect(oversized.body.error.message).toContain('at most 2MB');
  });

  it('out of stock is 409 OUT_OF_STOCK naming the product', async () => {
    const res = await publicOrder(
      orderBody({
        paymentMethod: 'kbzpay',
        paymentSlip: SLIP,
        items: [{ variantId: serum50, quantity: 99 }],
      }),
    ).expect(409);
    expect(res.body.error.code).toBe('OUT_OF_STOCK');
    expect(res.body.error.message).toContain('Glow Serum');
    expect(await quantity(serum50)).toBe(3);
  });

  it('cross-shop and unknown variants are rejected', async () => {
    const cross = await publicOrder(
      orderBody({ items: [{ variantId: otherVariantId, quantity: 1 }] }),
    ).expect(404);
    expect(cross.body.error.code).toBe('NOT_FOUND');
    await publicOrder(
      orderBody({
        items: [{ variantId: '99999999-9999-9999-9999-999999999999', quantity: 1 }],
      }),
    ).expect(404);
  });
});

describe('public assistant', () => {
  it('recommends with variantId for add-to-cart', async () => {
    const res = await request(app)
      .post(`/public/shops/${SLUG}/assistant`)
      .send({ message: 'အဆီပြန် ဝက်ခြံအတွက် စီရမ်' })
      .expect(200);
    expect(res.body.products.length).toBeGreaterThan(0);
    expect(res.body.products[0]).toMatchObject({
      name: 'Glow Serum',
      variantId: serum30,
      priceMinor: 2500000,
    });
    expect(res.body.reply).toContain('Glow Serum');
  });

  it('404 for unknown slug', async () => {
    await request(app)
      .post('/public/shops/no-such-shop/assistant')
      .send({ message: 'serum' })
      .expect(404);
  });
});

describe('owner order transitions', () => {
  it('pending -> confirmed -> delivering -> completed, no re-deduction', async () => {
    const confirmed = await request(app)
      .patch(`/shops/${shopId}/orders/${kbzpayOrderId}/status`)
      .set(OWNER)
      .send({ status: 'confirmed' })
      .expect(200);
    expect(confirmed.body).toMatchObject({
      orderId: kbzpayOrderId,
      status: 'confirmed',
      fromStatus: 'pending_verification',
    });
    expect(await quantity(serum30)).toBe(7);

    await request(app)
      .patch(`/shops/${shopId}/orders/${kbzpayOrderId}/status`)
      .set(OWNER)
      .send({ status: 'delivering' })
      .expect(200);
    const delivering = await request(app)
      .get(`/shops/${shopId}/orders?status=delivering`)
      .set(OWNER)
      .expect(200);
    expect(delivering.body.orders.map((o) => o.id)).toContain(kbzpayOrderId);

    await request(app)
      .patch(`/shops/${shopId}/orders/${kbzpayOrderId}/status`)
      .set(OWNER)
      .send({ status: 'completed' })
      .expect(200);
    expect(await quantity(serum30)).toBe(7);

    const detail = await request(app)
      .get(`/shops/${shopId}/orders/${kbzpayOrderId}`)
      .set(OWNER)
      .expect(200);
    expect(detail.body.order.status).toBe('completed');
    expect(detail.body.order.confirmed_at).not.toBeNull();
    expect(detail.body.order.completed_at).not.toBeNull();

    const invalid = await request(app)
      .patch(`/shops/${shopId}/orders/${kbzpayOrderId}/status`)
      .set(OWNER)
      .send({ status: 'cancelled' })
      .expect(409);
    expect(invalid.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('cancel from pending restores stock exactly once', async () => {
    await request(app)
      .patch(`/shops/${shopId}/orders/${codOrderId}/status`)
      .set(OWNER)
      .send({ status: 'cancelled' })
      .expect(200);
    expect(await quantity(lipstick)).toBe(5);

    const again = await request(app)
      .patch(`/shops/${shopId}/orders/${codOrderId}/status`)
      .set(OWNER)
      .send({ status: 'cancelled' })
      .expect(409);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
    expect(await quantity(lipstick)).toBe(5);
  });

  it('draft via PATCH: delivering invalid, confirmed deducts, cancel restores', async () => {
    const draft = await request(app)
      .post(`/shops/${shopId}/orders`)
      .set(OWNER)
      .send({ items: [{ variantId: serum30, quantity: 1 }] })
      .expect(201);
    const draftId = draft.body.order.orderId;

    await request(app)
      .patch(`/shops/${shopId}/orders/${draftId}/status`)
      .set(OWNER)
      .send({ status: 'delivering' })
      .expect(409);

    await request(app)
      .patch(`/shops/${shopId}/orders/${draftId}/status`)
      .set(OWNER)
      .send({ status: 'confirmed' })
      .expect(200);
    expect(await quantity(serum30)).toBe(6);

    await request(app)
      .patch(`/shops/${shopId}/orders/${draftId}/status`)
      .set(OWNER)
      .send({ status: 'cancelled', reason: 'customer changed mind' })
      .expect(200);
    expect(await quantity(serum30)).toBe(7);
  });
});

describe('inactive shop + rate limit', () => {
  it('suspended shop is 404 publicly', async () => {
    await db.query(`UPDATE shops SET status = 'suspended' WHERE id = $1`, [otherShopId]);
    await request(app).get('/public/shops/other-glow').expect(404);
  });

  it('public order POSTs are rate-limited per IP (20 / 10min)', async () => {
    await resetPublicRateLimits(pglitePool(db));
    for (let i = 0; i < 20; i++) {
      await publicOrder(orderBody(), 'no-such-shop').expect(404);
    }
    const limited = await publicOrder(orderBody(), 'no-such-shop').expect(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    await resetPublicRateLimits(pglitePool(db));
  });
});
