import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AuthError, createFirebaseVerifier } from '../src/auth/verifier.js';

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

/**
 * PGlite is a single connection: adapt it to the pg Pool shape
 * withTenantContext expects, serializing transactions with a mutex
 * and switching to the app role inside each transaction (same
 * pattern as the service tests).
 */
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
  'owner-token': { uid: 'firebase-owner', email: 'owner@example.com', name: 'Owner' },
  'manager-token': { uid: 'firebase-manager', email: 'manager@example.com', name: 'Manager' },
  'outsider-token': { uid: 'firebase-outsider', email: 'out@example.com', name: 'Outsider' },
  'admin-token': { uid: 'firebase-admin', email: 'admin@example.com', name: 'Admin' },
};
const fakeVerifier = {
  async verifyIdToken(token) {
    const identity = TOKENS[token];
    if (!identity) throw new AuthError('UNAUTHORIZED', 'invalid or expired token');
    return identity;
  },
};

let db;
let app;
const auth = (token) => ({ Authorization: `Bearer ${token}` });
const OWNER = auth('owner-token');
const MANAGER = auth('manager-token');
const OUTSIDER = auth('outsider-token');
const ADMIN = auth('admin-token');

let shopId;
let variantId;
let orderId;
let paymentId;

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
  }
  // Trial product limit 2 for the limit test (plan limits are data).
  await db.exec(
    `UPDATE subscription_plans
        SET limits = limits || '{"products": 2}'::jsonb
      WHERE code = 'trial'`,
  );
  app = createApp({ pool: pglitePool(db), verifier: fakeVerifier });
});

describe('auth boundary', () => {
  it('401 without token and with invalid token', async () => {
    await request(app).get('/shops').expect(401);
    const res = await request(app).get('/shops').set(auth('nope')).expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('firebase verifier fails closed without credentials', async () => {
    const verifier = createFirebaseVerifier({});
    await expect(verifier.verifyIdToken('anything')).rejects.toMatchObject({
      code: 'AUTH_NOT_CONFIGURED',
    });
  });

  it('first login provisions internal user + identity once', async () => {
    const res = await request(app).get('/shops').set(OWNER).expect(200);
    expect(res.body.shops).toEqual([]);
    await request(app).get('/shops').set(OWNER).expect(200);
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM user_identities
        WHERE provider = 'firebase' AND provider_uid = 'firebase-owner'`,
    );
    expect(rows[0].n).toBe(1);
  });

  it('validation errors are 400 with envelope', async () => {
    const res = await request(app)
      .post('/shops')
      .set(OWNER)
      .send({ name: 'X', slug: 'Bad Slug!' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION');
  });
});

describe('shop creation + trial', () => {
  it('creates shop, owner membership and trial subscription', async () => {
    const res = await request(app)
      .post('/shops')
      .set(OWNER)
      .send({ name: 'Glow Shop', slug: 'glow-shop', currencyCode: 'MMK' })
      .expect(201);
    shopId = res.body.shop.id;
    expect(res.body.role).toBe('OWNER');

    const sub = await request(app)
      .get(`/shops/${shopId}/subscription`)
      .set(OWNER)
      .expect(200);
    expect(sub.body.subscription.effectiveStatus).toBe('trialing');
    expect(sub.body.subscription.readOnly).toBe(false);

    const mine = await request(app).get('/shops').set(OWNER).expect(200);
    expect(mine.body.shops.map((s) => s.slug)).toContain('glow-shop');
  });

  it('duplicate slug is 409', async () => {
    await request(app)
      .post('/shops')
      .set(OWNER)
      .send({ name: 'Copy', slug: 'glow-shop' })
      .expect(409);
  });

  it('non-member gets 404 (existence not leaked)', async () => {
    await request(app).get(`/shops/${shopId}`).set(OUTSIDER).expect(404);
    await request(app).get(`/shops/${shopId}/products`).set(OUTSIDER).expect(404);
    await request(app)
      .post(`/shops/${shopId}/customers`)
      .set(OUTSIDER)
      .send({ name: 'Nope' })
      .expect(404);
  });
});

describe('platform catalog + shop catalog', () => {
  let centralProductId;
  let centralVariantId;

  it('platform routes reject non-admins', async () => {
    await request(app)
      .post('/platform/brands')
      .set(OWNER)
      .send({ name: 'Brand', slug: 'brand' })
      .expect(403);
  });

  it('platform admin creates category/brand/product', async () => {
    await request(app).get('/shops').set(ADMIN).expect(200); // provision
    const { rows } = await db.query(
      `SELECT user_id FROM user_identities WHERE provider_uid = 'firebase-admin'`,
    );
    await db.query(
      `INSERT INTO platform_admins (user_id, role) VALUES ($1, 'catalog_admin')`,
      [rows[0].user_id],
    );

    const cat = await request(app)
      .post('/platform/categories')
      .set(ADMIN)
      .send({ name: 'Skincare', slug: 'skincare' })
      .expect(201);
    const brand = await request(app)
      .post('/platform/brands')
      .set(ADMIN)
      .send({ name: 'GlowLab', slug: 'glowlab' })
      .expect(201);
    const product = await request(app)
      .post('/platform/products')
      .set(ADMIN)
      .send({
        name: 'Vitamin C Serum',
        categoryId: cat.body.category.id,
        brandId: brand.body.brand.id,
        variants: [{ name: '30ml', sku: 'VC-30' }],
      })
      .expect(201);
    centralProductId = product.body.product.id;
    centralVariantId = product.body.variants[0].id;

    const list = await request(app).get('/products').set(OWNER).expect(200);
    expect(list.body.products.map((p) => p.name)).toContain('Vitamin C Serum');
  });

  it('shop adds central product, sets price and stock', async () => {
    const res = await request(app)
      .post(`/shops/${shopId}/products`)
      .set(OWNER)
      .send({
        centralProductId,
        variants: [{ centralVariantId }],
      })
      .expect(201);
    variantId = res.body.variants[0].id;

    await request(app)
      .put(`/shops/${shopId}/variants/${variantId}/price`)
      .set(OWNER)
      .send({ amountMinor: 2500000 })
      .expect(200);
    const move = await request(app)
      .post(`/shops/${shopId}/variants/${variantId}/movements`)
      .set(OWNER)
      .send({ movementType: 'opening', quantityDelta: 10 })
      .expect(201);
    expect(move.body.quantityOnHand).toBe(10);
  });

  it('cross-shop variant access is blocked', async () => {
    const other = await request(app)
      .post('/shops')
      .set(OUTSIDER)
      .send({ name: 'Other Shop', slug: 'other-shop' })
      .expect(201);
    const otherShopId = other.body.shop.id;
    // Owner is not a member of other shop.
    await request(app).get(`/shops/${otherShopId}/products`).set(OWNER).expect(404);
    // Outsider (owner of other shop) cannot price Glow Shop variant via own shop.
    await request(app)
      .put(`/shops/${otherShopId}/variants/${variantId}/price`)
      .set(OUTSIDER)
      .send({ amountMinor: 1 })
      .expect(404);
  });
});

describe('orders, payments, refunds', () => {
  it('draft -> confirm deducts stock; idempotent replay + conflict', async () => {
    const body = { items: [{ variantId, quantity: 2 }] };
    const first = await request(app)
      .post(`/shops/${shopId}/orders`)
      .set(OWNER)
      .set('Idempotency-Key', 'order-key-1')
      .send(body)
      .expect(201);
    orderId = first.body.order.orderId;
    expect(first.body.order.totalMinor).toBe(5000000);

    const replay = await request(app)
      .post(`/shops/${shopId}/orders`)
      .set(OWNER)
      .set('Idempotency-Key', 'order-key-1')
      .send(body)
      .expect(201);
    expect(replay.body.order.orderId).toBe(orderId);

    await request(app)
      .post(`/shops/${shopId}/orders`)
      .set(OWNER)
      .set('Idempotency-Key', 'order-key-1')
      .send({ items: [{ variantId, quantity: 3 }] })
      .expect(409);

    await request(app)
      .post(`/shops/${shopId}/orders/${orderId}/confirm`)
      .set(OWNER)
      .send({})
      .expect(200);
    const qty = await request(app)
      .get(`/shops/${shopId}/variants/${variantId}/quantity`)
      .set(OWNER)
      .expect(200);
    expect(qty.body.quantityOnHand).toBe(8);
  });

  it('payment allocate with caps + idempotency; refund caps; manager cannot refund', async () => {
    const pay = await request(app)
      .post(`/shops/${shopId}/payments`)
      .set(OWNER)
      .send({ paymentMethod: 'kbzpay', amountMinor: 5000000 })
      .expect(201);
    paymentId = pay.body.payment.id;

    // Over-allocation beyond order total.
    const over = await request(app)
      .post(`/shops/${shopId}/payments/${paymentId}/allocate`)
      .set(OWNER)
      .send({ orderId, amountMinor: 5000001 })
      .expect(409);
    expect(over.body.error.code).toBe('ALLOCATION_CAP');

    const allocBody = { orderId, amountMinor: 3000000 };
    const alloc = await request(app)
      .post(`/shops/${shopId}/payments/${paymentId}/allocate`)
      .set(OWNER)
      .set('Idempotency-Key', 'alloc-key-1')
      .send(allocBody)
      .expect(201);
    expect(alloc.body.payment.status).toBe('partial');

    const replay = await request(app)
      .post(`/shops/${shopId}/payments/${paymentId}/allocate`)
      .set(OWNER)
      .set('Idempotency-Key', 'alloc-key-1')
      .send(allocBody)
      .expect(201);
    expect(replay.body.allocationId).toBe(alloc.body.allocationId);

    // Refund beyond paid amount.
    const overRefund = await request(app)
      .post(`/shops/${shopId}/orders/${orderId}/refunds`)
      .set(OWNER)
      .send({ amountMinor: 3000001, refundMethod: 'kbzpay', reason: 'too much' })
      .expect(409);
    expect(overRefund.body.error.code).toBe('REFUND_CAP');

    // Manager: provision + membership, refund is owner-only.
    await request(app).get('/shops').set(MANAGER).expect(200);
    const { rows } = await db.query(
      `SELECT user_id FROM user_identities WHERE provider_uid = 'firebase-manager'`,
    );
    await db.query(
      `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
       VALUES ($1, $2, 'MANAGER', 'active', now())`,
      [shopId, rows[0].user_id],
    );
    await request(app)
      .post(`/shops/${shopId}/orders/${orderId}/refunds`)
      .set(MANAGER)
      .send({ amountMinor: 1000, refundMethod: 'cash', reason: 'manager try' })
      .expect(403);
    // Manager can do ordinary work.
    await request(app)
      .post(`/shops/${shopId}/customers`)
      .set(MANAGER)
      .send({ name: 'Ma Ma' })
      .expect(201);

    const refund = await request(app)
      .post(`/shops/${shopId}/orders/${orderId}/refunds`)
      .set(OWNER)
      .send({ amountMinor: 1000000, refundMethod: 'kbzpay', reason: 'damaged' })
      .expect(201);
    expect(refund.body.payment.netPaidMinor).toBe(2000000);

    const detail = await request(app)
      .get(`/shops/${shopId}/orders/${orderId}`)
      .set(OWNER)
      .expect(200);
    expect(detail.body.order.status).toBe('confirmed');
    expect(detail.body.items).toHaveLength(1);
    expect(detail.body.payment.status).toBe('partial');
  });

  it('cancel restores stock', async () => {
    const draft = await request(app)
      .post(`/shops/${shopId}/orders`)
      .set(OWNER)
      .send({ items: [{ variantId, quantity: 1 }] })
      .expect(201);
    const id = draft.body.order.orderId;
    await request(app).post(`/shops/${shopId}/orders/${id}/confirm`).set(OWNER).send({}).expect(200);
    await request(app)
      .post(`/shops/${shopId}/orders/${id}/cancel`)
      .set(OWNER)
      .send({ reason: 'customer changed mind' })
      .expect(200);
    const qty = await request(app)
      .get(`/shops/${shopId}/variants/${variantId}/quantity`)
      .set(OWNER)
      .expect(200);
    expect(qty.body.quantityOnHand).toBe(8);
  });
});

describe('finance', () => {
  it('category + transaction + list', async () => {
    const cat = await request(app)
      .post(`/shops/${shopId}/finance/categories`)
      .set(OWNER)
      .send({ name: 'Rent', direction: 'expense' })
      .expect(201);
    await request(app)
      .post(`/shops/${shopId}/finance/transactions`)
      .set(OWNER)
      .send({
        categoryId: cat.body.category.id,
        direction: 'expense',
        amountMinor: 30000000,
        description: 'shop rent',
      })
      .expect(201);
    const list = await request(app)
      .get(`/shops/${shopId}/finance/transactions`)
      .set(OWNER)
      .expect(200);
    expect(list.body.transactions).toHaveLength(1);
    expect(list.body.transactions[0].amount_minor).toBe(30000000);
  });
});

describe('subscription limits + past_due read-only', () => {
  it('product limit blocks creation beyond plan limit', async () => {
    // Glow Shop has 1 product; trial limit is 2 in this test DB.
    await request(app)
      .post(`/shops/${shopId}/products`)
      .set(OWNER)
      .send({ customName: 'House Soap', variants: [{ customVariantName: 'Bar' }] })
      .expect(201);
    const blocked = await request(app)
      .post(`/shops/${shopId}/products`)
      .set(OWNER)
      .send({ customName: 'House Cream', variants: [{ customVariantName: 'Jar' }] })
      .expect(403);
    expect(blocked.body.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('past_due: reads allowed, mutations blocked', async () => {
    await db.query(
      `UPDATE subscriptions SET status = 'past_due' WHERE shop_id = $1`,
      [shopId],
    );
    await request(app).get(`/shops/${shopId}/products`).set(OWNER).expect(200);
    const sub = await request(app)
      .get(`/shops/${shopId}/subscription`)
      .set(OWNER)
      .expect(200);
    expect(sub.body.subscription.readOnly).toBe(true);

    const blocked = await request(app)
      .post(`/shops/${shopId}/customers`)
      .set(OWNER)
      .send({ name: 'Blocked' })
      .expect(403);
    expect(blocked.body.error.code).toBe('SUBSCRIPTION_READ_ONLY');

    await db.query(
      `UPDATE subscriptions SET status = 'trialing' WHERE shop_id = $1`,
      [shopId],
    );
    await request(app)
      .post(`/shops/${shopId}/customers`)
      .set(OWNER)
      .send({ name: 'Allowed Again' })
      .expect(201);
  });

  it('audit log recorded mutations', async () => {
    const { rows } = await db.query(
      `SELECT action FROM audit_logs WHERE shop_id = $1`,
      [shopId],
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toContain('shop.create');
    expect(actions).toContain('order.create');
    expect(actions).toContain('payment.allocate');
    expect(actions).toContain('payment.refund');
  });
});
