import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  ALL_MIGRATIONS,
  applyMigrations,
  pglitePool,
  seedUserSession,
} from './helpers/auth.js';
import { getSlipStorage } from '../src/storage/slip-storage.js';
import { totp } from '../src/services/totp.js';
import {
  deriveCsrfToken,
  generateToken,
  sha256Hex,
  SESSION_ABSOLUTE_MS,
} from '../src/auth/session.js';

/**
 * P0 backend remediation (audit BE-01 / BE-02 / BE-04):
 *  - private R2 payment slips (mocked fetch, no real network):
 *    image-R2 env no longer breaks transfer checkout, COD works
 *    with/without R2 and with/without a slip, upload failure is a
 *    503 with no order, transaction failure compensating-deletes,
 *    duplicate checkout replays without a second upload/order,
 *    cross-tenant slip access is denied;
 *  - platform permission matrix enforced per route for
 *    anon/owner/manager/support/catalog_admin/super_admin/
 *    inactive/forged-role actors;
 *  - MFA rate limit + persisted lockout (survives session
 *    recreation, expires), recovery codes (hashed, single-use,
 *    regenerate), super-admin reset, CORS X-MFA-Code, production
 *    MFA cookie attributes.
 */

const R2_ENV = {
  R2_ACCOUNT_ID: 'test-account',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
  R2_BUCKET: 'cosmatic-images',
  R2_SLIP_BUCKET: 'cosmatic-slips',
  R2_PUBLIC_BASE_URL: 'https://images.example.com',
};
const ENV_KEYS = [
  ...Object.keys(R2_ENV),
  'R2_ENDPOINT',
  'R2_SLIP_BUCKET',
  'MFA_ENCRYPTION_KEY',
  'NODE_ENV',
];
const savedEnv = {};
let slipSeq = 0;
const SLIP = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const uniqueSlip = () => `data:image/png;base64,${Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,++slipSeq]).toString('base64')}`;
// PNG bytes declared as jpeg: magic-byte mismatch.
const BAD_SLIP = 'data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUg==';

let db;
let app;
let pool;
const users = {};
let shopId;
let otherShopId;
let variantId;
let categoryId;
let productId;
let planId;

const fetchCalls = [];
let fetchMode = 'ok';
const originalFetch = globalThis.fetch;

function setR2(on) {
  for (const [key, value] of Object.entries(R2_ENV)) {
    if (on) process.env[key] = value;
    else delete process.env[key];
  }
  delete process.env.R2_ENDPOINT;
}

const as = (key) => users[key].headers;

async function insertUser(key, email, adminRole = null, adminStatus = 'active') {
  const session = await seedUserSession(db, { email, displayName: key });
  users[key] = { id: session.userId, headers: session.headers };
  if (adminRole) {
    await db.query(
      'INSERT INTO platform_admins (user_id, role, status) VALUES ($1, $2, $3)',
      [session.userId, adminRole, adminStatus],
    );
  }
  return users[key];
}

function publicOrder(body, headers = {}) {
  return request(app)
    .post('/public/shops/p0-shop/orders')
    .set(headers)
    .send({
      customerName: 'Aye Aye',
      customerPhone: '09123456789',
      shippingAddress: 'No. 1, Pyay Road, Yangon',
      items: [{ variantId, quantity: 1 }],
      ...body,
    });
}

async function orderCount() {
  const { rows } = await db.query(
    'SELECT count(*)::int AS n FROM orders WHERE shop_id = $1',
    [shopId],
  );
  return rows[0].n;
}

async function orderRow(orderId) {
  const { rows } = await db.query(
    `SELECT payment_slip_url, payment_slip_storage_key, payment_method
       FROM orders WHERE id = $1`,
    [orderId],
  );
  return rows[0];
}

function wrongCode(secret) {
  const valid = new Set([
    totp(secret, { time: Date.now() - 30_000 }),
    totp(secret),
    totp(secret, { time: Date.now() + 30_000 }),
    totp(secret, { time: Date.now() + 60_000 }),
  ]);
  return ['000000', '111111', '222222', '333333'].find((c) => !valid.has(c));
}

async function enrollAndVerify(key) {
  const enrolled = await request(app)
    .post('/platform/mfa/enroll')
    .set(as(key))
    .send({})
    .expect(200);
  const secret = enrolled.body.secret;
  const verified = await request(app)
    .post('/platform/mfa/verify')
    .set(as(key))
    .send({ code: totp(secret) })
    .expect(200);
  expect(verified.body.mfaEnabled).toBe(true);
  expect(verified.body.recoveryCodes).toHaveLength(8);
  return { secret, recoveryCodes: verified.body.recoveryCodes };
}

beforeAll(async () => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
  setR2(false);
  globalThis.fetch = async (url, options = {}) => {
    fetchCalls.push({ method: options.method ?? 'GET', url: String(url) });
    if (fetchMode === 'fail-put' && options.method === 'PUT') {
      return { ok: false, status: 500 };
    }
    return { ok: true, status: 200 };
  };

  db = new PGlite();
  await applyMigrations(db, [
    ...ALL_MIGRATIONS.filter((f) => f !== '0023_full_payment_cod.sql'),
    '0015_hardening.sql',
    '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql',
    '0018_mfa_lockout_recovery.sql',
    '0023_full_payment_cod.sql',
  ]);

  await insertUser('owner', 'owner@p0.example.com');
  await insertUser('manager', 'manager@p0.example.com');
  await insertUser('otherOwner', 'other@p0.example.com');
  await insertUser('plain', 'plain@p0.example.com');
  await insertUser('provisionTarget', 'target@p0.example.com');
  await insertUser('superAdmin', 'super@p0.example.com', 'super_admin');
  await insertUser('catalogAdmin', 'catalog@p0.example.com', 'catalog_admin');
  await insertUser('supportAdmin', 'support@p0.example.com', 'support');
  await insertUser('inactiveAdmin', 'inactive@p0.example.com', 'super_admin', 'revoked');
  await insertUser('mfaAdmin', 'mfa@p0.example.com', 'super_admin');
  await insertUser('lockAdmin', 'lock@p0.example.com', 'support');
  await insertUser('rateAdmin', 'rate@p0.example.com', 'support');

  pool = pglitePool(db);
  app = createApp({ pool });

  const shop = await request(app)
    .post('/shops')
    .set(as('owner'))
    .send({ name: 'P0 Shop', slug: 'p0-shop', currencyCode: 'MMK' })
    .expect(201);
  shopId = shop.body.shop.id;
  await request(app).put(`/shops/${shopId}/payment-methods`).set(as('owner'))
    .send({ paymentMethods: [{ method: 'cod', enabled: true },
      { method: 'kbzpay', enabled: true, accountHolderName: 'Test', accountNumber: '09123456789' },
      { method: 'wavepay', enabled: true, accountHolderName: 'Test', accountNumber: '09123456789' }] }).expect(200);
  const other = await request(app)
    .post('/shops')
    .set(as('otherOwner'))
    .send({ name: 'Other Shop', slug: 'p0-other', currencyCode: 'MMK' })
    .expect(201);
  otherShopId = other.body.shop.id;

  const product = await request(app)
    .post(`/shops/${shopId}/products`)
    .set(as('owner'))
    .send({
      customName: 'P0 Serum',
      variants: [
        { customVariantName: '30ml', priceMinor: 1000000, stockQuantity: 50 },
      ],
    })
    .expect(201);
  variantId = product.body.variants[0].id;

  await db.query(
    `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
     VALUES ($1, $2, 'MANAGER', 'active', now())`,
    [shopId, users.manager.id],
  );
  // Basic active subscription so platform invoice/payment flows
  // have a non-zero plan price; public checkout accepts 'active'.
  await db.query(
    `UPDATE subscriptions
        SET plan_id = (SELECT id FROM subscription_plans WHERE code = 'basic'),
            status = 'active'
      WHERE shop_id = $1`,
    [shopId],
  );
  const cat = await db.query(
    `INSERT INTO categories (name, slug) VALUES ('Serum', 'p0-serum') RETURNING id`,
  );
  categoryId = cat.rows[0].id;
  const prod = await db.query(
    `INSERT INTO products (category_id, name) VALUES ($1, 'Central P0') RETURNING id`,
    [categoryId],
  );
  productId = prod.rows[0].id;
  const plan = await db.query(
    `SELECT id FROM subscription_plans WHERE code = 'basic'`,
  );
  planId = plan.rows[0].id;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

// ------------------------------------------------------------------ P0-1

describe('P0-1 slip storage adapter', () => {
  it('R2 adapter stores under private prefix and signs only slip keys', async () => {
    const storage = getSlipStorage(R2_ENV, async (url, options) => {
      fetchCalls.push({ method: options.method, url: String(url) });
      return { ok: true, status: 200 };
    });
    expect(storage.name).toBe('r2-private');
    const stored = await storage.store({ shopId, dataUrl: SLIP });
    expect(stored.inlineDataUrl).toBeNull();
    expect(stored.storageKey).toMatch(
      new RegExp(`^private/payment-slips/${shopId}/[0-9a-f-]{36}\\.png$`),
    );
    const signed = storage.signedGetUrl(stored.storageKey);
    expect(signed).toContain('X-Amz-Signature=');
    expect(signed).toContain('X-Amz-Expires=300');
    expect(signed).not.toContain('images.example.com');
    expect(storage.signedGetUrl('shops/x/products/y.png')).toBeNull();
    expect(storage.signedGetUrl('private/payment-slips/../secret')).toBeNull();
  });

  it('invalid slip is rejected before any upload', async () => {
    const before = fetchCalls.length;
    const storage = getSlipStorage(R2_ENV, globalThis.fetch);
    await expect(storage.store({ shopId, dataUrl: BAD_SLIP })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchCalls.length).toBe(before);
  });
});

describe('P0-1 checkout with/without R2', () => {
  it('COD without slip works without R2; prepaid stores inline base64', async () => {
    setR2(false);
    const cod = await publicOrder({ paymentMethod: 'cod' }).expect(201);
    const codDetail = await request(app)
      .get(`/shops/${shopId}/orders/${cod.body.order.orderId}`)
      .set(as('owner'))
      .expect(200);
    expect(codDetail.body.order.has_payment_slip).toBe(false);
    expect(codDetail.body.order.payment_slip_url).toBeNull();

    const prepaidSlip = uniqueSlip();
    const prepaid = await publicOrder({
      paymentMethod: 'kbzpay',
      paymentSlip: prepaidSlip,
    }).expect(201);
    const row = await orderRow(prepaid.body.order.orderId);
    expect(row.payment_slip_url).toBe(prepaidSlip);
    expect(row.payment_slip_storage_key).toBeNull();
    const detail = await request(app)
      .get(`/shops/${shopId}/orders/${prepaid.body.order.orderId}`)
      .set(as('owner'))
      .expect(200);
    expect(detail.body.order.payment_slip_url).toBe(prepaidSlip);
    expect(detail.body.order).not.toHaveProperty('payment_slip_storage_key');
  });

  it('COD without slip works with image R2 env set (no upload)', async () => {
    setR2(true);
    const before = fetchCalls.length;
    await publicOrder({ paymentMethod: 'cod' }).expect(201);
    expect(fetchCalls.length).toBe(before);
  });

  it('KBZPay with valid slip succeeds with image R2 env set (BE-01)', async () => {
    setR2(true);
    const res = await publicOrder({
      paymentMethod: 'kbzpay',
      paymentSlip: uniqueSlip(),
    }).expect(201);
    const orderId = res.body.order.orderId;
    const row = await orderRow(orderId);
    expect(row.payment_slip_url).toBeNull();
    expect(row.payment_slip_storage_key).toMatch(
      new RegExp(`^private/payment-slips/${shopId}/`),
    );
    const put = fetchCalls.find((c) => c.method === 'PUT');
    expect(put.url).toContain('/cosmatic-slips/private/payment-slips/');

    // Owner and manager get a short-lived signed URL, never the key.
    for (const actor of ['owner', 'manager']) {
      const detail = await request(app)
        .get(`/shops/${shopId}/orders/${orderId}`)
        .set(as(actor))
        .expect(200);
      expect(detail.body.order.has_payment_slip).toBe(true);
      expect(detail.body.order.payment_slip_url).toContain(
        'private/payment-slips/',
      );
      expect(detail.body.order.payment_slip_url).toContain('X-Amz-Signature=');
      expect(detail.body.order.payment_slip_url).not.toContain(
        'images.example.com',
      );
      expect(detail.body.order.payment_slip_url_expires_at).toBeTruthy();
      expect(detail.body.order).not.toHaveProperty('payment_slip_storage_key');
    }

    // Cross-tenant: other shop owner gets 404 either way, anon 401.
    await request(app)
      .get(`/shops/${shopId}/orders/${orderId}`)
      .set(as('otherOwner'))
      .expect(404);
    await request(app)
      .get(`/shops/${otherShopId}/orders/${orderId}`)
      .set(as('otherOwner'))
      .expect(404);
    await request(app).get(`/shops/${shopId}/orders/${orderId}`).expect(401);
  });

  it('COD with optional slip validates and stores it privately', async () => {
    setR2(true);
    const res = await publicOrder({
      paymentMethod: 'cod',
      paymentSlip: uniqueSlip(),
    }).expect(201);
    const row = await orderRow(res.body.order.orderId);
    expect(row.payment_slip_storage_key).toMatch(/^private\/payment-slips\//);
    expect(row.payment_slip_url).toBeNull();
    await publicOrder({ paymentMethod: 'cod', paymentSlip: BAD_SLIP }).expect(400);
  });

  it('prepaid invalid/missing slip is 400 with no order and no upload', async () => {
    setR2(true);
    const ordersBefore = await orderCount();
    const callsBefore = fetchCalls.length;
    await publicOrder({ paymentMethod: 'wavepay', paymentSlip: BAD_SLIP }).expect(400);
    await publicOrder({ paymentMethod: 'wavepay' }).expect(400);
    expect(await orderCount()).toBe(ordersBefore);
    expect(fetchCalls.length).toBe(callsBefore);
  });

  it('R2 upload failure is a clear 503 and creates no order', async () => {
    setR2(true);
    fetchMode = 'fail-put';
    const ordersBefore = await orderCount();
    try {
      const res = await publicOrder({
        paymentMethod: 'kbzpay',
        paymentSlip: uniqueSlip(),
      }).expect(503);
      expect(res.body.error.code).toBe('STORAGE_NOT_CONFIGURED');
    } finally {
      fetchMode = 'ok';
    }
    expect(await orderCount()).toBe(ordersBefore);
  });

  it('order transaction failure compensating-deletes the uploaded slip', async () => {
    setR2(true);
    const callsBefore = fetchCalls.length;
    const ordersBefore = await orderCount();
    await publicOrder({
      paymentMethod: 'kbzpay',
      paymentSlip: uniqueSlip(),
      items: [{ variantId, quantity: 999 }],
    }).expect(409);
    const calls = fetchCalls.slice(callsBefore);
    expect(calls.map((c) => c.method)).toEqual(['PUT', 'DELETE']);
    expect(calls[1].url).toBe(calls[0].url);
    expect(await orderCount()).toBe(ordersBefore);
  });

  it('duplicate checkout replays: one order, one upload; conflict is 409', async () => {
    setR2(true);
    const headers = { 'Idempotency-Key': 'p0-duplicate-1' };
    const body = { paymentMethod: 'kbzpay', paymentSlip: uniqueSlip() };
    const callsBefore = fetchCalls.length;
    const ordersBefore = await orderCount();
    const first = await publicOrder(body, headers).expect(201);
    const second = await publicOrder(body, headers).expect(201);
    expect(second.body.order.orderId).toBe(first.body.order.orderId);
    expect(await orderCount()).toBe(ordersBefore + 1);
    expect(
      fetchCalls.slice(callsBefore).filter((c) => c.method === 'PUT'),
    ).toHaveLength(1);
    await publicOrder(
      { ...body, customerName: 'Different Person' },
      headers,
    ).expect(409);
    expect(
      fetchCalls.slice(callsBefore).filter((c) => c.method === 'PUT'),
    ).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ P0-2

describe('P0-2 platform permission matrix', () => {
  const call = (actor, method, path, body, extraHeaders = {}) => {
    let req = request(app)[method](path);
    if (actor) req = req.set(as(actor));
    req = req.set(extraHeaders);
    return body === undefined ? req : req.send(body);
  };

  it('anonymous 401, shop owner/manager 403, inactive admin 403', async () => {
    await call(null, 'get', '/platform/overview').expect(401);
    await call('owner', 'get', '/platform/overview').expect(403);
    await call('manager', 'get', '/platform/overview').expect(403);
    await call('plain', 'get', '/platform/overview').expect(403);
    await call('inactiveAdmin', 'get', '/platform/overview').expect(403);
    await call('inactiveAdmin', 'patch', `/platform/shops/${shopId}/status`, {
      status: 'active',
      reason: 'inactive probe',
    }).expect(403);
  });

  it('reads follow the matrix', async () => {
    for (const actor of ['supportAdmin', 'catalogAdmin', 'superAdmin']) {
      await call(actor, 'get', '/platform/overview').expect(200);
      await call(actor, 'get', '/platform/shops').expect(200);
      await call(actor, 'get', '/platform/categories').expect(200);
      await call(actor, 'get', '/platform/audit-logs').expect(200);
      await call(actor, 'get', '/platform/system-events').expect(200);
      await call(actor, 'get', '/platform/mfa').expect(200);
    }
    // subscriptions.read: support + super only.
    await call('supportAdmin', 'get', '/platform/subscriptions').expect(200);
    await call('catalogAdmin', 'get', '/platform/subscriptions').expect(403);
    await call('superAdmin', 'get', '/platform/subscriptions').expect(200);
    // billing.read / admins.read: super only.
    for (const path of ['/platform/plans', '/platform/invoices', '/platform/admins']) {
      await call('supportAdmin', 'get', path).expect(403);
      await call('catalogAdmin', 'get', path).expect(403);
      await call('superAdmin', 'get', path).expect(200);
    }
    // catalog image read: both read roles.
    await call('supportAdmin', 'get', `/platform/products/${productId}/images`).expect(200);
    await call('catalogAdmin', 'get', `/platform/products/${productId}/images`).expect(200);
  });

  it('shops.write / billing.write / subscriptions.write are super-only; forged role ignored', async () => {
    for (const actor of ['supportAdmin', 'catalogAdmin']) {
      await call(actor, 'patch', `/platform/shops/${shopId}/status`, {
        status: 'suspended',
        reason: 'matrix probe',
      }).expect(403);
      await call(actor, 'patch', `/platform/plans/${planId}`, {
        name: 'Basic',
      }).expect(403);
      await call(actor, 'post', `/platform/shops/${shopId}/subscription`, {
        action: 'extend',
        extendDays: 1,
        reason: 'matrix probe',
      }).expect(403);
      await call(actor, 'post', '/platform/invoices', { shopId }).expect(403);
      await call(actor, 'post', '/platform/admins', {
        userId: users.provisionTarget.id,
        role: 'support',
      }).expect(403);
    }
    // Forged role claims (headers + body) change nothing.
    await call(
      'supportAdmin',
      'patch',
      `/platform/shops/${shopId}/status`,
      { status: 'suspended', reason: 'forged', role: 'super_admin' },
      { 'x-platform-role': 'super_admin', 'x-admin-role': 'super_admin' },
    ).expect(403);

    // Super admin succeeds at each, and sensitive ops are audited.
    await call('superAdmin', 'patch', `/platform/shops/${shopId}/status`, {
      status: 'active',
      reason: 'matrix check',
    }).expect(200);
    await call('superAdmin', 'patch', `/platform/plans/${planId}`, {
      name: 'Basic',
    }).expect(200);
    await call('superAdmin', 'post', `/platform/shops/${shopId}/subscription`, {
      action: 'extend',
      extendDays: 1,
      reason: 'matrix check',
    }).expect(200);
    const invoice = await call('superAdmin', 'post', '/platform/invoices', {
      shopId,
    }).expect(201);
    const invoiceId = invoice.body.invoice.id;
    await call('supportAdmin', 'post', `/platform/invoices/${invoiceId}/payments`, {
      amountMinor: 1000,
      paymentMethod: 'cash',
    }).expect(403);
    await call('catalogAdmin', 'post', `/platform/invoices/${invoiceId}/payments`, {
      amountMinor: 1000,
      paymentMethod: 'cash',
    }).expect(403);
    await call('superAdmin', 'post', `/platform/invoices/${invoiceId}/payments`, {
      amountMinor: 1000,
      paymentMethod: 'cash',
    }).expect(201);

    const provisioned = await call('superAdmin', 'post', '/platform/admins', {
      userId: users.provisionTarget.id,
      role: 'support',
    }).expect(201);
    expect(provisioned.body.admin.role).toBe('support');
    await call('supportAdmin', 'delete', `/platform/admins/${users.provisionTarget.id}`).expect(403);
    await call('catalogAdmin', 'delete', `/platform/admins/${users.provisionTarget.id}`).expect(403);
    await call('superAdmin', 'delete', `/platform/admins/${users.provisionTarget.id}`).expect(200);

    const { rows } = await db.query(
      `SELECT DISTINCT action FROM audit_logs
        WHERE action IN ('platform.shop_status', 'platform.plan.update',
                         'platform.invoice.create', 'platform.invoice.payment',
                         'platform.admin.provision', 'platform.admin.revoke')`,
    );
    expect(rows.map((r) => r.action).sort()).toEqual([
      'platform.admin.provision',
      'platform.admin.revoke',
      'platform.invoice.create',
      'platform.invoice.payment',
      'platform.plan.update',
      'platform.shop_status',
    ]);
  });

  it('catalog.write is catalog_admin + super, never support', async () => {
    await call('supportAdmin', 'patch', `/platform/categories/${categoryId}`, {
      name: 'Serum',
    }).expect(403);
    await call('catalogAdmin', 'patch', `/platform/categories/${categoryId}`, {
      name: 'Serum',
    }).expect(200);
    await call('supportAdmin', 'post', '/platform/categories', {
      name: 'Nope',
      slug: 'p0-nope',
    }).expect(403);
    await call('catalogAdmin', 'post', '/platform/categories', {
      name: 'Toners',
      slug: 'p0-toners',
    }).expect(201);
    await call('supportAdmin', 'post', '/platform/ingredients', {
      name: 'Niacinamide',
    }).expect(403);
    const ingredient = await call('catalogAdmin', 'post', '/platform/ingredients', {
      name: 'Niacinamide',
    }).expect(201);
    await call('supportAdmin', 'delete', `/platform/ingredients/${ingredient.body.ingredient.id}`).expect(403);
    await call('catalogAdmin', 'delete', `/platform/ingredients/${ingredient.body.ingredient.id}`).expect(200);
    await call('supportAdmin', 'post', `/platform/products/${productId}/images`, {
      url: 'https://cdn.example.com/p0.jpg',
    }).expect(403);
    await call('catalogAdmin', 'post', `/platform/products/${productId}/images`, {
      url: 'https://cdn.example.com/p0.jpg',
    }).expect(201);
  });
});

// ------------------------------------------------------------------ P0-5

describe('P0-5 MFA backend', () => {
  it('CORS preflight allows X-MFA-Code', async () => {
    const res = await request(app)
      .options('/platform/shops')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'PATCH')
      .set('Access-Control-Request-Headers', 'x-mfa-code, x-csrf-token')
      .expect(204);
    expect(res.headers['access-control-allow-headers']).toContain('X-MFA-Code');
  });

  it('enroll/verify issues hashed recovery codes; challenge + replay + recovery flow', async () => {
    const { secret, recoveryCodes } = await enrollAndVerify('mfaAdmin');

    // Only hashes are stored.
    const { rows: stored } = await db.query(
      `SELECT rc.code_hash FROM platform_admin_mfa_recovery_codes rc
         JOIN platform_admins pa ON pa.id = rc.platform_admin_id
        WHERE pa.user_id = $1`,
      [users.mfaAdmin.id],
    );
    expect(stored).toHaveLength(8);
    for (const row of stored) {
      expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(recoveryCodes.join(' ')).not.toContain(row.code_hash);
    }
    const status = await request(app)
      .get('/platform/mfa')
      .set(as('mfaAdmin'))
      .expect(200);
    expect(status.body).toMatchObject({
      mfaEnabled: true,
      enrolled: true,
      recoveryCodesRemaining: 8,
      lockedUntil: null,
    });
    expect(JSON.stringify(status.body)).not.toContain(secret);

    // Incorrect code 403; correct next-window code sets the cookie.
    await request(app)
      .post('/platform/mfa/challenge')
      .set(as('mfaAdmin'))
      .send({ code: wrongCode(secret) })
      .expect(403);
    const nextCode = totp(secret, { time: Date.now() + 30_000 });
    const challenge = await request(app)
      .post('/platform/mfa/challenge')
      .set(as('mfaAdmin'))
      .send({ code: nextCode })
      .expect(200);
    expect(challenge.body.method).toBe('totp');
    const cookie = challenge.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/^cosmatic_mfa=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');

    // Destructive action works with the challenge cookie...
    const withCookie = {
      ...as('mfaAdmin'),
      Cookie: `${as('mfaAdmin').Cookie}; ${cookie.split(';')[0]}`,
    };
    await request(app)
      .patch(`/platform/shops/${otherShopId}/status`)
      .set(withCookie)
      .send({ status: 'suspended', reason: 'mfa cookie check' })
      .expect(200);
    await request(app)
      .patch(`/platform/shops/${otherShopId}/status`)
      .set(withCookie)
      .send({ status: 'active', reason: 'mfa cookie check done' })
      .expect(200);
    // ...but not without MFA proof, and the used code cannot replay.
    await request(app)
      .patch(`/platform/shops/${otherShopId}/status`)
      .set(as('mfaAdmin'))
      .send({ status: 'suspended', reason: 'no proof' })
      .expect(403);
    await request(app)
      .post('/platform/mfa/challenge')
      .set(as('mfaAdmin'))
      .send({ code: nextCode })
      .expect(403);

    // Recovery code: works once, then is dead.
    const recovery = await request(app)
      .post('/platform/mfa/challenge')
      .set(as('mfaAdmin'))
      .send({ code: recoveryCodes[0] })
      .expect(200);
    expect(recovery.body.method).toBe('recovery_code');
    await request(app)
      .post('/platform/mfa/challenge')
      .set(as('mfaAdmin'))
      .send({ code: recoveryCodes[0] })
      .expect(403);

    // Regenerate (proof = another recovery code) kills the old set.
    const regenerated = await request(app)
      .post('/platform/mfa/recovery-codes')
      .set(as('mfaAdmin'))
      .send({ code: recoveryCodes[1] })
      .expect(200);
    const newCodes = regenerated.body.recoveryCodes;
    expect(newCodes).toHaveLength(8);
    await request(app)
      .post('/platform/mfa/challenge')
      .set(as('mfaAdmin'))
      .send({ code: recoveryCodes[2] })
      .expect(403);

    // Production cookie attributes match the session cookie.
    process.env.NODE_ENV = 'production';
    try {
      const prod = await request(app)
        .post('/platform/mfa/challenge')
        .set(as('mfaAdmin'))
        .send({ code: newCodes[0] })
        .expect(200);
      const prodCookie = prod.headers['set-cookie']?.[0] ?? '';
      expect(prodCookie).toContain('SameSite=None');
      expect(prodCookie).toContain('Secure');
    } finally {
      delete process.env.NODE_ENV;
    }

    const after = await request(app)
      .get('/platform/mfa')
      .set(as('mfaAdmin'))
      .expect(200);
    expect(after.body.recoveryCodesRemaining).toBe(7);

    const { rows: audits } = await db.query(
      `SELECT DISTINCT action FROM audit_logs
        WHERE actor_user_id = $1 AND action LIKE 'platform.mfa%'`,
      [users.mfaAdmin.id],
    );
    expect(audits.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'platform.mfa_enroll',
        'platform.mfa_enable',
        'platform.mfa_failure',
        'platform.mfa_challenge',
        'platform.mfa_recovery_used',
        'platform.mfa_recovery_regenerate',
      ]),
    );
  });

  it('5 failures lock MFA in the DB; new session still locked; expiry unlocks', async () => {
    const { secret } = await enrollAndVerify('lockAdmin');
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/platform/mfa/challenge')
        .set(as('lockAdmin'))
        .send({ code: wrongCode(secret) })
        .expect(403);
    }
    const { rows } = await db.query(
      `SELECT mfa_failed_attempts, mfa_locked_until FROM platform_admins
        WHERE user_id = $1`,
      [users.lockAdmin.id],
    );
    expect(Number(rows[0].mfa_failed_attempts)).toBe(5);
    expect(new Date(rows[0].mfa_locked_until).getTime()).toBeGreaterThan(Date.now());

    // Correct code is refused while locked (429, lockout message).
    const locked = await request(app)
      .post('/platform/mfa/challenge')
      .set(as('lockAdmin'))
      .send({ code: totp(secret, { time: Date.now() + 30_000 }) })
      .expect(429);
    expect(locked.body.error.message).toMatch(/temporarily locked/);

    // Session recreation does not reset the lock (DB state).
    const rawToken = generateToken();
    const now = new Date();
    await db.query(
      `INSERT INTO user_sessions
         (user_id, token_hash, csrf_token_hash, created_at, last_seen_at, expires_at, user_agent)
       VALUES ($1, $2, $3, $4, $4, $5, 'vitest-recreated')`,
      [
        users.lockAdmin.id,
        sha256Hex(rawToken),
        sha256Hex(deriveCsrfToken(rawToken)),
        now.toISOString(),
        new Date(now.getTime() + SESSION_ABSOLUTE_MS).toISOString(),
      ],
    );
    await request(app)
      .post('/platform/mfa/challenge')
      .set({
        Cookie: `cosmatic_session=${rawToken}`,
        'x-csrf-token': deriveCsrfToken(rawToken),
        Origin: 'http://localhost:5173',
      })
      .send({ code: totp(secret, { time: Date.now() + 30_000 }) })
      .expect(429);

    // After lock expiry the correct code works and resets state.
    await db.query(
      `UPDATE platform_admins SET mfa_locked_until = now() - interval '1 minute'
        WHERE user_id = $1`,
      [users.lockAdmin.id],
    );
    await request(app)
      .post('/platform/mfa/challenge')
      .set(as('lockAdmin'))
      .send({ code: totp(secret, { time: Date.now() + 30_000 }) })
      .expect(200);
    const { rows: after } = await db.query(
      `SELECT mfa_failed_attempts, mfa_locked_until FROM platform_admins
        WHERE user_id = $1`,
      [users.lockAdmin.id],
    );
    expect(Number(after[0].mfa_failed_attempts)).toBe(0);
    expect(after[0].mfa_locked_until).toBeNull();
  });

  it('MFA attempts are rate-limited per user+IP (10/15min)', async () => {
    const { secret } = await enrollAndVerify('rateAdmin');
    // Attempts so far: enroll + verify = 2. Five failures lock (7),
    // three locked attempts reach the limit (10)...
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/platform/mfa/challenge')
        .set(as('rateAdmin'))
        .send({ code: wrongCode(secret) })
        .expect(403);
    }
    for (let i = 0; i < 3; i += 1) {
      const res = await request(app)
        .post('/platform/mfa/challenge')
        .set(as('rateAdmin'))
        .send({ code: wrongCode(secret) })
        .expect(429);
      expect(res.body.error.message).toMatch(/temporarily locked/);
    }
    // ...and the next attempt is stopped by the rate limiter itself.
    const limited = await request(app)
      .post('/platform/mfa/challenge')
      .set(as('rateAdmin'))
      .send({ code: wrongCode(secret) })
      .expect(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.body.error.message).toMatch(/too many MFA attempts/);
  });

  it('super_admin can reset another admin MFA; self/support cannot', async () => {
    await request(app)
      .post(`/platform/admins/${users.mfaAdmin.id}/mfa/reset`)
      .set(as('supportAdmin'))
      .send({})
      .expect(403);
    await request(app)
      .post(`/platform/admins/${users.superAdmin.id}/mfa/reset`)
      .set(as('superAdmin'))
      .send({})
      .expect(403);
    await request(app)
      .post(`/platform/admins/${users.mfaAdmin.id}/mfa/reset`)
      .set(as('superAdmin'))
      .send({})
      .expect(200);
    const status = await request(app)
      .get('/platform/mfa')
      .set(as('mfaAdmin'))
      .expect(200);
    expect(status.body).toMatchObject({
      mfaEnabled: false,
      enrolled: false,
      recoveryCodesRemaining: 0,
      lockedUntil: null,
    });
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM audit_logs
        WHERE action = 'platform.mfa_reset_by_admin' AND actor_user_id = $1`,
      [users.superAdmin.id],
    );
    expect(rows[0].n).toBe(1);
  });
});
