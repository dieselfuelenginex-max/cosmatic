import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AuthError } from '../src/auth/verifier.js';
import { parseCorsOrigins } from '../src/api/cors.js';
import { loadEnv } from '../src/config/env.js';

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
];

/** Same PGlite pool adapter pattern as tests/slice4-api.test.js. */
function pglitePool(db) {
  let chain = Promise.resolve();
  return {
    connect() {
      let release;
      const acquired = new Promise((resolve) => {
        release = resolve;
      });
      const wait = chain;
      chain = chain.then(() => acquired);
      return wait.then(() => ({
        async query(sql, params) {
          const result = await db.query(sql, params);
          if (/^\s*BEGIN/i.test(sql)) {
            await db.exec('SET LOCAL ROLE cosmatic_app');
          }
          return result;
        },
        release: () => release(),
      }));
    },
  };
}

const TOKENS = {
  'owner-token': { uid: 's6-owner', email: 'owner@example.com', name: 'Owner' },
  'outsider-token': { uid: 's6-outsider', email: 'out@example.com', name: 'Out' },
};
const fakeVerifier = {
  async verifyIdToken(token) {
    const identity = TOKENS[token];
    if (!identity) throw new AuthError('UNAUTHORIZED', 'invalid or expired token');
    return identity;
  },
};
const auth = (token) => ({ Authorization: `Bearer ${token}` });
const OWNER = auth('owner-token');
const OUTSIDER = auth('outsider-token');

let db;
let app;
let shopId;
let otherShopId;
let variantId;
let customerId;
const orderIds = {};

async function createOrder(quantity = 1, withCustomer = false) {
  const res = await request(app)
    .post(`/shops/${shopId}/orders`)
    .set(OWNER)
    .send({
      ...(withCustomer ? { customerId } : {}),
      items: [{ variantId, quantity }],
    })
    .expect(201);
  return res.body.order.orderId;
}

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = await readFile(
      new URL(`../migrations/${file}`, import.meta.url),
      'utf8',
    );
    await db.exec(sql);
  }
  app = createApp({
    pool: pglitePool(db),
    verifier: fakeVerifier,
    corsAllowedOrigins: 'http://localhost:5173, https://shop.example.com',
  });

  const shop = await request(app)
    .post('/shops')
    .set(OWNER)
    .send({ name: 'Slice6 Shop', slug: 'slice6-shop', currencyCode: 'MMK' })
    .expect(201);
  shopId = shop.body.shop.id;

  const other = await request(app)
    .post('/shops')
    .set(OUTSIDER)
    .send({ name: 'Other Shop', slug: 'slice6-other', currencyCode: 'MMK' })
    .expect(201);
  otherShopId = other.body.shop.id;

  const product = await request(app)
    .post(`/shops/${shopId}/products`)
    .set(OWNER)
    .send({
      customName: 'Lipstick',
      variants: [{ customVariantName: 'Red', sku: 'LIP-RED' }],
    })
    .expect(201);
  variantId = product.body.variants[0].id;
  await request(app)
    .put(`/shops/${shopId}/variants/${variantId}/price`)
    .set(OWNER)
    .send({ amountMinor: 100000 })
    .expect(200);
  await request(app)
    .post(`/shops/${shopId}/variants/${variantId}/movements`)
    .set(OWNER)
    .send({ movementType: 'opening', quantityDelta: 50 })
    .expect(201);

  const customer = await request(app)
    .post(`/shops/${shopId}/customers`)
    .set(OWNER)
    .send({ name: 'Ma Aye' })
    .expect(201);
  customerId = customer.body.customer.id;
});

describe('CORS (Slice 6)', () => {
  it('reflects an allowlisted origin on a normal request', async () => {
    const res = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );
    expect(res.headers.vary).toContain('Origin');
  });

  it('does not reflect a disallowed origin', async () => {
    const res = await request(app)
      .get('/health')
      .set('Origin', 'https://evil.example.com')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers preflight without auth for an allowlisted origin', async () => {
    const res = await request(app)
      .options(`/shops/${shopId}/orders`)
      .set('Origin', 'https://shop.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set(
        'Access-Control-Request-Headers',
        'authorization, content-type, idempotency-key',
      )
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe(
      'https://shop.example.com',
    );
    expect(res.headers['access-control-allow-methods']).toContain('POST');
    expect(res.headers['access-control-allow-headers']).toContain(
      'Idempotency-Key',
    );
    expect(res.headers['access-control-allow-headers']).toContain(
      'Authorization',
    );
  });

  it('preflight from a disallowed origin gets no CORS headers', async () => {
    const res = await request(app)
      .options(`/shops/${shopId}/orders`)
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-methods']).toBeUndefined();
  });

  it('parseCorsOrigins defaults, trims paths, rejects * and junk', () => {
    expect(parseCorsOrigins(undefined)).toEqual(['http://localhost:5173']);
    expect(parseCorsOrigins('')).toEqual(['http://localhost:5173']);
    expect(parseCorsOrigins('https://a.example.com/some/path, http://b.example.com:8080')).toEqual([
      'https://a.example.com',
      'http://b.example.com:8080',
    ]);
    expect(() => parseCorsOrigins('*')).toThrow(/exact origins/);
    expect(() => parseCorsOrigins('not a url')).toThrow(/not a URL/);
    expect(() => loadEnv({ CORS_ALLOWED_ORIGINS: '*' })).toThrow(
      /CORS_ALLOWED_ORIGINS/,
    );
  });
});

describe('order list (Slice 6)', () => {
  it('empty list for a shop with no orders', async () => {
    const res = await request(app)
      .get(`/shops/${otherShopId}/orders`)
      .set(OUTSIDER)
      .expect(200);
    expect(res.body.orders).toEqual([]);
    expect(res.body.total).toBe(0);
  });

  it('lists newest first with customer, total and payment status', async () => {
    orderIds.first = await createOrder(1, true);
    orderIds.second = await createOrder(2);
    orderIds.third = await createOrder(3);

    // Confirm + partially pay the second order.
    await request(app)
      .post(`/shops/${shopId}/orders/${orderIds.second}/confirm`)
      .set(OWNER)
      .send({})
      .expect(200);
    const pay = await request(app)
      .post(`/shops/${shopId}/payments`)
      .set(OWNER)
      .send({ paymentMethod: 'cash', amountMinor: 50000 })
      .expect(201);
    await request(app)
      .post(`/shops/${shopId}/payments/${pay.body.payment.id}/allocate`)
      .set(OWNER)
      .send({ orderId: orderIds.second, amountMinor: 50000 })
      .expect(201);

    const res = await request(app)
      .get(`/shops/${shopId}/orders`)
      .set(OWNER)
      .expect(200);
    expect(res.body.total).toBe(3);
    expect(res.body.orders.map((o) => o.id)).toEqual([
      orderIds.third,
      orderIds.second,
      orderIds.first,
    ]);
    const [third, second, first] = res.body.orders;
    expect(first.customer_name).toBe('Ma Aye');
    expect(first.total_minor).toBe(100000);
    expect(first.currency_code).toBe('MMK');
    expect(first.payment_status).toBe('unpaid');
    expect(first.order_number).toMatch(/^ORD-/);
    expect(second.status).toBe('confirmed');
    expect(second.payment_status).toBe('partial');
    expect(second.net_paid_minor).toBe(50000);
    expect(third.customer_name).toBeNull();
  });

  it('status filter + pagination', async () => {
    await request(app)
      .post(`/shops/${shopId}/orders/${orderIds.third}/cancel`)
      .set(OWNER)
      .send({ reason: 'changed mind' })
      .expect(200);

    const drafts = await request(app)
      .get(`/shops/${shopId}/orders?status=draft`)
      .set(OWNER)
      .expect(200);
    expect(drafts.body.orders.map((o) => o.id)).toEqual([orderIds.first]);
    expect(drafts.body.total).toBe(1);

    const cancelled = await request(app)
      .get(`/shops/${shopId}/orders?status=cancelled`)
      .set(OWNER)
      .expect(200);
    expect(cancelled.body.orders.map((o) => o.id)).toEqual([orderIds.third]);

    const page1 = await request(app)
      .get(`/shops/${shopId}/orders?limit=2&offset=0`)
      .set(OWNER)
      .expect(200);
    expect(page1.body.orders).toHaveLength(2);
    expect(page1.body.total).toBe(3);
    const page2 = await request(app)
      .get(`/shops/${shopId}/orders?limit=2&offset=2`)
      .set(OWNER)
      .expect(200);
    expect(page2.body.orders).toHaveLength(1);
    expect(page2.body.orders[0].id).toBe(orderIds.first);
  });

  it('invalid status and bad pagination are 400', async () => {
    const res = await request(app)
      .get(`/shops/${shopId}/orders?status=shipped`)
      .set(OWNER)
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION');
    await request(app)
      .get(`/shops/${shopId}/orders?limit=0`)
      .set(OWNER)
      .expect(400);
    await request(app)
      .get(`/shops/${shopId}/orders?limit=101`)
      .set(OWNER)
      .expect(400);
  });

  it('cross-shop isolation + non-member 404', async () => {
    // Outsider owns otherShop but is not a member of shopId.
    await request(app).get(`/shops/${shopId}/orders`).set(OUTSIDER).expect(404);
    // Owner is not a member of otherShop; its (empty) list stays hidden.
    await request(app)
      .get(`/shops/${otherShopId}/orders`)
      .set(OWNER)
      .expect(404);
    // No token at all.
    await request(app).get(`/shops/${shopId}/orders`).expect(401);
  });
});
