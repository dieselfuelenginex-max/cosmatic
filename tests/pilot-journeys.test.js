import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { sha256Hex } from '../src/auth/session.js';
import { totp } from '../src/services/totp.js';
import {
  ALL_MIGRATIONS,
  applyMigrations,
  headersForRawToken,
  pglitePool,
  sessionCookieFromResponse,
} from './helpers/auth.js';
import {
  assertSafeTarget,
  createNeonQuery,
  planSeed,
  seedWithQuery,
  TEST_SLIP_DATA_URL,
} from '../scripts/seed-pilot-test-data.js';

/**
 * Pilot journeys over the TEST data from
 * scripts/seed-pilot-test-data.js, seeded twice via seedWithQuery
 * against PGlite (idempotency) and then exercised through the real
 * createApp: platform admin, shop owners, MANAGER staff, public
 * storefront customers, cross-tenant IDOR, forged roles, unauth,
 * session expiry/revocation, MFA challenge/lockout and payment
 * slip validation / private access. Users log in with the seeded
 * env passwords (real Argon2id hashes), so the whole first-party
 * auth path is covered. No network, no production data.
 */

const execFileAsync = promisify(execFile);
const PASSWORDS = {
  admin: 'pilot-admin-test-pass',
  ownerA: 'pilot-owner-a-test-pass',
  ownerB: 'pilot-owner-b-test-pass',
  staff: 'pilot-staff-test-pass',
};
const PLAN = planSeed();
const ENV_KEYS = [
  'NODE_ENV',
  'MFA_ENCRYPTION_KEY',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_BASE_URL',
  'R2_ENDPOINT',
  'R2_SLIP_BUCKET',
];
const savedEnv = {};

let db;
let app;
let seed;
let seedAgain;
const sessions = {};

const shopA = () => seed.shops.a;
const shopB = () => seed.shops.b;
const as = (key) => sessions[key].headers;

async function login(key) {
  const spec = PLAN.users.find((u) => u.key === key);
  const res = await request(app)
    .post('/auth/login')
    .set('Origin', 'http://localhost:5173')
    .send({ email: spec.email, password: PASSWORDS[spec.passwordKey] })
    .expect(200);
  const cookie = sessionCookieFromResponse(res);
  expect(cookie?.rawToken).toBeTruthy();
  expect(res.body.user).toMatchObject({ id: seed.users[key].id, email: spec.email });
  return {
    userId: res.body.user.id,
    rawToken: cookie.rawToken,
    headers: headersForRawToken(cookie.rawToken),
  };
}

async function quantity(ownerKey, shop, variantId) {
  const res = await request(app)
    .get(`/shops/${shop.id}/variants/${variantId}/quantity`)
    .set(as(ownerKey))
    .expect(200);
  return res.body.quantityOnHand;
}

function publicOrder(slug, body) {
  return request(app)
    .post(`/public/shops/${slug}/orders`)
    .send({
      customerName: 'TEST Journey Customer',
      customerPhone: '09000000901',
      shippingAddress: 'TEST No. 9, Journey Road, Yangon',
      paymentMethod: 'cod',
      items: [{ variantId: shopA().listings.central.shopVariantId, quantity: 1 }],
      ...body,
    });
}

beforeAll(async () => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.NODE_ENV = 'test';
  delete process.env.MFA_ENCRYPTION_KEY;
  for (const key of ENV_KEYS.filter((k) => k.startsWith('R2_'))) {
    delete process.env[key];
  }

  db = new PGlite();
  await applyMigrations(db, [
    ...ALL_MIGRATIONS,
    '0015_hardening.sql',
    '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql',
    '0018_mfa_lockout_recovery.sql',
    '0019_migration_ledger.sql',
  ]);
  const query = async (sql, params = []) => (await db.query(sql, params)).rows;
  seed = await seedWithQuery(query, { passwords: PASSWORDS });
  seedAgain = await seedWithQuery(query, { passwords: PASSWORDS });

  app = createApp({ pool: pglitePool(db), auth: { nodeEnv: 'test' } });
  for (const spec of PLAN.users) {
    sessions[spec.key] = await login(spec.key);
  }
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

// ---------------------------------------------------------------- seed

describe('pilot seed plan and guards', () => {
  it('plan is TEST-marked: 2 shops, distinct owners, MANAGER staff', () => {
    expect(PLAN.shops.map((s) => s.slug)).toEqual(['pilot-a', 'pilot-b']);
    expect(PLAN.shops[0].ownerKey).not.toBe(PLAN.shops[1].ownerKey);
    expect(PLAN.shops[0].staffKey).not.toBe(PLAN.shops[1].staffKey);
    for (const shop of PLAN.shops) {
      expect(shop.name).toMatch(/^TEST /);
      expect(shop.custom.name).toMatch(/^TEST /);
      expect(shop.custom.sku).toMatch(/^TEST-/);
      expect(shop.orders.map((o) => o.paymentMethod)).toContain('cod');
    }
    const staff = PLAN.users.filter((u) => u.shopRole);
    expect(staff.map((u) => u.shopRole)).toEqual(['MANAGER', 'MANAGER']);
    expect(PLAN.users.find((u) => u.key === 'admin').platformRole).toBe(
      'super_admin',
    );
    // Plan carries env names only, never password values.
    expect(JSON.stringify(PLAN)).not.toContain(PASSWORDS.admin);
    expect(Object.values(PLAN.passwordEnv)).toEqual([
      'PILOT_ADMIN_PASSWORD',
      'PILOT_OWNER_A_PASSWORD',
      'PILOT_OWNER_B_PASSWORD',
      'PILOT_STAFF_PASSWORD',
    ]);
  });

  it('assertSafeTarget refuses prod/non-local without both staging acks', () => {
    const pooled =
      'postgresql://user:pass@ep-divine-frost-biyqfylj-pooler.ap-southeast-1.aws.neon.tech/db';
    const direct =
      'postgresql://user:pass@ep-divine-frost-biyqfylj.ap-southeast-1.aws.neon.tech/db';
    const staging =
      'postgresql://user:pass@ep-pilot-staging.ap-southeast-1.aws.neon.tech/db';
    for (const url of [pooled, direct, staging]) {
      expect(() => assertSafeTarget(url, { env: {} })).toThrow(/Refusing/);
      expect(() =>
        assertSafeTarget(url, { env: {}, iUnderstandStaging: true }),
      ).toThrow(/Refusing/);
      expect(() =>
        assertSafeTarget(url, { env: { PILOT_STAGING_BRANCH: 'staging' } }),
      ).toThrow(/Refusing/);
      expect(
        assertSafeTarget(url, {
          env: { PILOT_STAGING_BRANCH: 'staging' },
          iUnderstandStaging: true,
        }).stagingAck,
      ).toBe(true);
    }
    expect(assertSafeTarget(pooled, {
      env: { PILOT_STAGING_BRANCH: 'staging' },
      iUnderstandStaging: true,
    }).isProdEndpoint).toBe(true);
    expect(
      assertSafeTarget('postgresql://user:pass@localhost:5432/db', { env: {} })
        .isLocal,
    ).toBe(true);
    expect(() => assertSafeTarget(null, { env: {} })).toThrow(
      /DATABASE_MIGRATION_URL is required/,
    );
    for (const slug of ['moon', 'moonb', 'cosmic', 'Moon']) {
      expect(() =>
        assertSafeTarget('postgresql://user:pass@localhost/db', {
          env: {},
          slugs: [slug],
        }),
      ).toThrow(/forbidden shop slug/);
    }
  });

  it('seedWithQuery refuses missing/short passwords before any query', async () => {
    let calls = 0;
    const query = async () => {
      calls += 1;
      return [];
    };
    await expect(
      seedWithQuery(query, { passwords: { ...PASSWORDS, staff: undefined } }),
    ).rejects.toThrow(/PILOT_STAFF_PASSWORD is missing/);
    await expect(
      seedWithQuery(query, { passwords: { ...PASSWORDS, admin: 'short' } }),
    ).rejects.toThrow(/PILOT_ADMIN_PASSWORD must be 12-128 characters/);
    await expect(seedWithQuery(query, { passwords: {} })).rejects.toThrow(
      /PILOT_ADMIN_PASSWORD is missing/,
    );
    expect(calls).toBe(0);
  });

  it('Neon transport batches platform RLS context with each statement', async () => {
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [{ rows: [{ set_config: 'true' }] }, { rows: [{ id: 1 }] }],
        }),
      };
    };
    const url =
      'postgresql://user:pass@ep-pilot-staging.ap-southeast-1.aws.neon.tech/db';
    const query = createNeonQuery(
      url,
      'ep-pilot-staging.ap-southeast-1.aws.neon.tech',
      fetchImpl,
    );
    await expect(query('SELECT id FROM shops WHERE slug = $1', ['pilot-a']))
      .resolves.toEqual([{ id: 1 }]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      'https://ep-pilot-staging.ap-southeast-1.aws.neon.tech/sql',
    );
    expect(calls[0].options.headers['Neon-Connection-String']).toBe(url);
    const body = JSON.parse(calls[0].options.body);
    expect(body.queries).toHaveLength(2);
    expect(body.queries[0].query).toContain(
      "set_config('app.is_platform_admin', 'true', true)",
    );
    expect(body.queries[1]).toEqual({
      query: 'SELECT id FROM shops WHERE slug = $1',
      params: ['pilot-a'],
    });
  });

  it('CLI defaults to dry-run and refuses unsafe/incomplete apply', async () => {
    const script = new URL(
      '../scripts/seed-pilot-test-data.js',
      import.meta.url,
    ).pathname;
    const cwd = new URL('../', import.meta.url).pathname;
    const cleanEnv = { PATH: process.env.PATH, HOME: process.env.HOME };
    const run = async (args, env = {}) => {
      try {
        const { stdout, stderr } = await execFileAsync(
          process.execPath,
          [script, ...args],
          { cwd, env: { ...cleanEnv, ...env } },
        );
        return { code: 0, stdout, stderr };
      } catch (err) {
        return { code: err.code, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
      }
    };

    const dry = await run([]);
    expect(dry.code).toBe(0);
    const dryJson = JSON.parse(dry.stdout);
    expect(dryJson).toMatchObject({ mode: 'dry-run', writes: false });
    expect(dryJson.plan.shops.map((s) => s.slug)).toEqual(['pilot-a', 'pilot-b']);

    const prod = await run(['--apply'], {
      DATABASE_MIGRATION_URL:
        'postgresql://user:pass@ep-divine-frost-biyqfylj-pooler.ap-southeast-1.aws.neon.tech/db',
    });
    expect(prod.code).not.toBe(0);
    expect(prod.stderr).toMatch(/production Neon endpoint/);

    const noPasswords = await run(['--apply', '--i-understand-staging'], {
      DATABASE_MIGRATION_URL:
        'postgresql://user:pass@ep-pilot-staging.ap-southeast-1.aws.neon.tech/db',
      PILOT_STAGING_BRANCH: 'staging',
    });
    expect(noPasswords.code).not.toBe(0);
    expect(noPasswords.stderr).toMatch(/PILOT_ADMIN_PASSWORD is missing/);
    expect(noPasswords.stderr).toMatch(/PILOT_STAFF_PASSWORD is missing/);
  });
});

describe('pilot seed state and idempotency', () => {
  it('second seed creates nothing and returns the same ids', () => {
    expect(seed.counts.created).toMatchObject({
      users: 5,
      shops: 2,
      shopMembers: 4,
      shopProducts: 4,
      customers: 4,
      orders: 6,
      payments: 2,
      subscriptions: 2,
    });
    const createdAgain = Object.values(seedAgain.counts.created).reduce(
      (a, b) => a + b,
      0,
    );
    expect(createdAgain).toBe(0);
    expect(seedAgain.users).toEqual(seed.users);
    expect(seedAgain.shops).toEqual(seed.shops);
    expect(seedAgain.central).toEqual(seed.central);
  });

  it('seeded rows are TEST-marked with hashed passwords and COD orders', async () => {
    const { rows: users } = await db.query(
      `SELECT email, display_name, password_hash, email_verified_at
         FROM users ORDER BY email`,
    );
    expect(users).toHaveLength(5);
    for (const user of users) {
      expect(user.display_name).toMatch(/^TEST /);
      expect(user.email_verified_at).toBeTruthy();
      expect(user.password_hash).toMatch(/^\$(argon2id|scrypt)\$/);
      for (const password of Object.values(PASSWORDS)) {
        expect(user.password_hash).not.toContain(password);
      }
    }
    const { rows: members } = await db.query(
      `SELECT s.slug, u.email, m.role FROM shop_members m
         JOIN shops s ON s.id = m.shop_id
         JOIN users u ON u.id = m.user_id
        WHERE m.status = 'active'
        ORDER BY s.slug, m.role DESC`,
    );
    expect(members).toEqual([
      { slug: 'pilot-a', email: 'pilot-owner-a@test.example.com', role: 'OWNER' },
      { slug: 'pilot-a', email: 'pilot-staff-a@test.example.com', role: 'MANAGER' },
      { slug: 'pilot-b', email: 'pilot-owner-b@test.example.com', role: 'OWNER' },
      { slug: 'pilot-b', email: 'pilot-staff-b@test.example.com', role: 'MANAGER' },
    ]);
    const { rows: orders } = await db.query(
      `SELECT order_number, status, payment_status, payment_method,
              total_minor::int AS total_minor
         FROM orders ORDER BY order_number`,
    );
    expect(orders).toContainEqual({
      order_number: 'TEST-PILOT-A-COD-001',
      status: 'confirmed',
      payment_status: 'cod_pending',
      payment_method: 'cod',
      total_minor: 5000000,
    });
    expect(orders).toContainEqual({
      order_number: 'TEST-PILOT-B-COD-002',
      status: 'completed',
      payment_status: 'paid',
      payment_method: 'cod',
      total_minor: 1900000,
    });
    const { rows: subs } = await db.query(
      `SELECT s.slug, p.code, sub.status FROM subscriptions sub
         JOIN shops s ON s.id = sub.shop_id
         JOIN subscription_plans p ON p.id = sub.plan_id
        ORDER BY s.slug`,
    );
    expect(subs).toEqual([
      { slug: 'pilot-a', code: 'pro', status: 'active' },
      { slug: 'pilot-b', code: 'basic', status: 'active' },
    ]);
    const { rows: allocations } = await db.query(
      `SELECT count(*)::int AS n, sum(amount_minor)::int AS total
         FROM payment_allocations`,
    );
    expect(allocations[0]).toEqual({ n: 2, total: 3700000 });
  });
});

// ---------------------------------------------------------------- auth

describe('login, unauthenticated and forged roles', () => {
  it('each pilot user sees only their own shop memberships', async () => {
    const expectations = {
      admin: [],
      ownerA: [{ slug: 'pilot-a', role: 'OWNER' }],
      staffA: [{ slug: 'pilot-a', role: 'MANAGER' }],
      ownerB: [{ slug: 'pilot-b', role: 'OWNER' }],
      staffB: [{ slug: 'pilot-b', role: 'MANAGER' }],
    };
    for (const [key, shops] of Object.entries(expectations)) {
      const me = await request(app).get('/auth/me').set(as(key)).expect(200);
      expect(me.body.user.email).toBe(seed.users[key].email);
      const res = await request(app).get('/shops').set(as(key)).expect(200);
      expect(
        res.body.shops.map((s) => ({ slug: s.slug, role: s.role })),
      ).toEqual(shops);
    }
  });

  it('unauthenticated requests are 401', async () => {
    await request(app).get('/auth/me').expect(401);
    await request(app).get('/shops').expect(401);
    await request(app).get(`/shops/${shopA().id}/products`).expect(401);
    await request(app).get(`/shops/${shopA().id}/members`).expect(401);
    await request(app).get('/platform/overview').expect(401);
    await request(app).get('/platform/shops').expect(401);
  });

  it('wrong password and unknown email share the generic 401', async () => {
    const wrong = await request(app)
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: seed.users.ownerA.email, password: 'wrong-password-123' })
      .expect(401);
    const unknown = await request(app)
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'pilot-ghost@test.example.com', password: PASSWORDS.ownerA })
      .expect(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
  });

  it('forged role headers/body never grant platform or owner rights', async () => {
    const forged = {
      'x-platform-role': 'super_admin',
      'x-admin-role': 'super_admin',
      'x-shop-role': 'OWNER',
    };
    await request(app)
      .get('/platform/overview')
      .set(as('staffA'))
      .set(forged)
      .expect(403);
    await request(app)
      .patch(`/platform/shops/${shopB().id}/status`)
      .set(as('ownerA'))
      .set(forged)
      .send({ status: 'suspended', reason: 'forged', role: 'super_admin' })
      .expect(403);
    await request(app)
      .patch(`/shops/${shopA().id}/settings`)
      .set(as('staffA'))
      .set(forged)
      .send({
        role: 'OWNER',
        paymentInfo: { kbzpay: { name: 'TEST Forged', phone: '09000000009' } },
      })
      .expect(403);
    await request(app)
      .post(`/shops/${shopA().id}/members/invite`)
      .set(as('staffA'))
      .set(forged)
      .send({ email: 'pilot-forged@test.example.com', role: 'OWNER' })
      .expect(403);
  });
});

// ---------------------------------------------------------------- admin

describe('platform admin journey', () => {
  it('overview and shop search show both pilot shops', async () => {
    const overview = await request(app)
      .get('/platform/overview')
      .set(as('admin'))
      .expect(200);
    expect(overview.body.shops.total).toBe(2);
    expect(overview.body.users.total).toBe(5);
    expect(overview.body.orders.total).toBe(6);
    expect(overview.body.subscriptions.byStatus.active).toBe(2);
    expect(overview.body.platformAdmins).toBe(1);

    const shops = await request(app)
      .get('/platform/shops?search=pilot')
      .set(as('admin'))
      .expect(200);
    expect(shops.body.total).toBe(2);
    expect(shops.body.shops.map((s) => s.slug).sort()).toEqual([
      'pilot-a',
      'pilot-b',
    ]);
    const onlyA = await request(app)
      .get('/platform/shops?search=pilot-a')
      .set(as('admin'))
      .expect(200);
    expect(onlyA.body.shops).toHaveLength(1);
    expect(onlyA.body.shops[0]).toMatchObject({
      slug: 'pilot-a',
      plan_code: 'pro',
      subscription_status: 'active',
      owner_user_id: seed.users.ownerA.id,
    });
    // Shop owners are not platform admins.
    await request(app).get('/platform/shops').set(as('ownerA')).expect(403);
    // Platform admin is not a shop member: tenant routes stay 404.
    await request(app)
      .get(`/shops/${shopA().id}/products`)
      .set(as('admin'))
      .expect(404);
  });

  it('central catalog read + write; shop users cannot write it', async () => {
    const detail = await request(app)
      .get(`/platform/products/${seed.central.productId}`)
      .set(as('admin'))
      .expect(200);
    expect(detail.body.product.name).toBe('TEST Pilot Central Serum');
    expect(detail.body.variants.map((v) => v.sku)).toEqual([
      'TEST-PILOT-CENTRAL-30',
    ]);
    expect(detail.body.ingredients.map((i) => i.name)).toEqual([
      'TEST Pilot Niacinamide',
    ]);

    const search = await request(app)
      .get('/platform/products?search=TEST%20Pilot')
      .set(as('admin'))
      .expect(200);
    expect(search.body.products.map((p) => p.id)).toContain(
      seed.central.productId,
    );
    const brands = await request(app)
      .get('/platform/brands?search=TEST%20Pilot')
      .set(as('admin'))
      .expect(200);
    expect(brands.body.brands.map((b) => b.slug)).toEqual(['test-pilot-brand']);

    const created = await request(app)
      .post('/platform/products')
      .set(as('admin'))
      .send({
        name: 'TEST Pilot Admin Created',
        description: 'TEST product created by the pilot admin journey.',
        categoryId: seed.central.categoryId,
        brandId: seed.central.brandId,
        variants: [{ name: 'TEST 10ml', sku: 'TEST-PILOT-ADMIN-10' }],
      })
      .expect(201);
    const createdId = created.body.product.id;
    await request(app)
      .patch(`/platform/products/${createdId}`)
      .set(as('admin'))
      .send({ description: 'TEST product updated by pilot admin.' })
      .expect(200);
    await request(app)
      .post(`/platform/products/${createdId}/variants`)
      .set(as('admin'))
      .send({ name: 'TEST 20ml', sku: 'TEST-PILOT-ADMIN-20' })
      .expect(201);
    const after = await request(app)
      .get(`/platform/products/${createdId}`)
      .set(as('admin'))
      .expect(200);
    expect(after.body.variants).toHaveLength(2);

    await request(app)
      .post('/platform/products')
      .set(as('ownerA'))
      .send({
        name: 'TEST Owner Should Not Create',
        variants: [{ name: 'TEST 1ml', sku: 'TEST-PILOT-FORBIDDEN-1' }],
      })
      .expect(403);
    await request(app)
      .patch(`/platform/products/${seed.central.productId}`)
      .set(as('staffA'))
      .send({ name: 'TEST Staff Rename' })
      .expect(403);

    // Super-admin shop write (no-op status) works before MFA enroll.
    await request(app)
      .patch(`/platform/shops/${shopB().id}/status`)
      .set(as('admin'))
      .send({ status: 'active', reason: 'TEST pilot admin check' })
      .expect(200);
  });
});

// ---------------------------------------------------------------- owner

describe('shop owner journey', () => {
  it('owner reads products, inventory, members, customers, orders, billing', async () => {
    const detail = await request(app)
      .get(`/shops/${shopA().id}`)
      .set(as('ownerA'))
      .expect(200);
    expect(detail.body.role).toBe('OWNER');
    expect(detail.body.shop).toMatchObject({ slug: 'pilot-a', name: 'TEST Pilot A' });
    expect(detail.body.shop.payment_info.kbzpay.phone).toBe('09000000001');

    const products = await request(app)
      .get(`/shops/${shopA().id}/products`)
      .set(as('ownerA'))
      .expect(200);
    expect(products.body.products).toHaveLength(2);
    const central = products.body.products.find((p) => p.source === 'platform');
    const custom = products.body.products.find((p) => p.source === 'custom');
    expect(central.central_name).toBe('TEST Pilot Central Serum');
    expect(central.variants[0]).toMatchObject({
      id: shopA().listings.central.shopVariantId,
      priceMinor: 2500000,
      quantityOnHand: 20,
    });
    expect(custom.custom_name).toBe('TEST Pilot A Custom Cleanser');
    expect(custom.variants[0]).toMatchObject({
      sku: 'TEST-PILOT-A-CLEANSER-100',
      priceMinor: 1800000,
      quantityOnHand: 15,
    });

    const members = await request(app)
      .get(`/shops/${shopA().id}/members`)
      .set(as('ownerA'))
      .expect(200);
    expect(members.body.members.map((m) => [m.email, m.role])).toEqual([
      ['pilot-owner-a@test.example.com', 'OWNER'],
      ['pilot-staff-a@test.example.com', 'MANAGER'],
    ]);
    expect(members.body.invites).toEqual([]);

    const customers = await request(app)
      .get(`/shops/${shopA().id}/customers`)
      .set(as('ownerA'))
      .expect(200);
    expect(customers.body.customers.map((c) => c.phone).sort()).toEqual([
      '09000000101',
      '09000000102',
    ]);
    const addresses = await request(app)
      .get(`/shops/${shopA().id}/customers/${shopA().customers.primary}/addresses`)
      .set(as('ownerA'))
      .expect(200);
    expect(addresses.body.addresses).toHaveLength(1);
    expect(addresses.body.addresses[0].is_default).toBe(true);

    const orders = await request(app)
      .get(`/shops/${shopA().id}/orders`)
      .set(as('ownerA'))
      .expect(200);
    expect(orders.body.total).toBe(3);
    const cod = orders.body.orders.find(
      (o) => o.order_number === 'TEST-PILOT-A-COD-001',
    );
    expect(cod).toMatchObject({
      status: 'confirmed',
      payment_status: 'cod_pending',
      payment_method: 'cod',
      total_minor: 5000000,
      has_payment_slip: false,
    });
    const codDetail = await request(app)
      .get(`/shops/${shopA().id}/orders/${shopA().orders.codPending}`)
      .set(as('ownerA'))
      .expect(200);
    expect(codDetail.body.items).toHaveLength(1);
    expect(codDetail.body.items[0]).toMatchObject({
      product_name_snapshot: 'TEST Pilot Central Serum',
      quantity: 2,
      unit_price_minor: 2500000,
      line_total_minor: 5000000,
    });

    const subscription = await request(app)
      .get(`/shops/${shopA().id}/subscription`)
      .set(as('ownerA'))
      .expect(200);
    expect(subscription.body.subscription).toMatchObject({
      effectiveStatus: 'active',
      readOnly: false,
    });
    expect(subscription.body.subscription.subscription.planCode).toBe('pro');
    const invoices = await request(app)
      .get(`/shops/${shopA().id}/subscription/invoices`)
      .set(as('ownerA'))
      .expect(200);
    expect(invoices.body.invoices[0]).toMatchObject({
      invoice_number: 'TEST-PILOT-A-SUB-001',
      status: 'paid',
      amount_minor: 3000000,
      paid_minor: 3000000,
    });
    const invoicesB = await request(app)
      .get(`/shops/${shopB().id}/subscription/invoices`)
      .set(as('ownerB'))
      .expect(200);
    expect(invoicesB.body.invoices[0]).toMatchObject({
      invoice_number: 'TEST-PILOT-B-SUB-001',
      status: 'issued',
      paid_minor: 0,
    });
  });

  it('owner creates a product, moves stock, sets price, invites, adds customer', async () => {
    const created = await request(app)
      .post(`/shops/${shopA().id}/products`)
      .set(as('ownerA'))
      .send({
        customName: 'TEST Pilot A Owner Created',
        customDescription: 'TEST unpublished product from the owner journey.',
        category: 'other',
        isPublished: false,
        variants: [
          {
            customVariantName: 'TEST Jar',
            sku: 'TEST-PILOT-A-OWNER-1',
            priceMinor: 900000,
            stockQuantity: 4,
          },
        ],
      })
      .expect(201);
    const variantId = created.body.variants[0].id;
    expect(await quantity('ownerA', shopA(), variantId)).toBe(4);

    const movement = await request(app)
      .post(`/shops/${shopA().id}/variants/${variantId}/movements`)
      .set(as('ownerA'))
      .send({
        movementType: 'purchase',
        quantityDelta: 3,
        reason: 'TEST pilot owner restock',
      })
      .expect(201);
    expect(movement.body.quantityOnHand).toBe(7);

    const price = await request(app)
      .put(`/shops/${shopA().id}/variants/${variantId}/price`)
      .set(as('ownerA'))
      .send({ amountMinor: 950000, reason: 'TEST pilot price check' })
      .expect(200);
    expect(price.body).toMatchObject({
      oldAmountMinor: 900000,
      newAmountMinor: 950000,
    });

    const invite = await request(app)
      .post(`/shops/${shopA().id}/members/invite`)
      .set(as('ownerA'))
      .send({ email: 'pilot-invitee@test.example.com', role: 'MANAGER' })
      .expect(201);
    expect(invite.body.token).toBeTruthy();
    const members = await request(app)
      .get(`/shops/${shopA().id}/members`)
      .set(as('ownerA'))
      .expect(200);
    expect(members.body.invites.map((i) => i.email)).toEqual([
      'pilot-invitee@test.example.com',
    ]);

    const customer = await request(app)
      .post(`/shops/${shopA().id}/customers`)
      .set(as('ownerA'))
      .send({
        name: 'TEST Pilot A Walk-in Customer',
        phone: '09000000199',
        notes: 'TEST customer created by owner journey.',
      })
      .expect(201);
    expect(customer.body.customer.phone).toBe('09000000199');

    await request(app)
      .patch(`/shops/${shopA().id}/settings`)
      .set(as('ownerA'))
      .send({
        paymentInfo: {
          kbzpay: { name: 'TEST Pilot A', phone: '09000000001' },
        },
      })
      .expect(200);
  });
});

// ---------------------------------------------------------------- staff

describe('staff (MANAGER) permitted and denied actions', () => {
  it('manager can read shop data and do catalog/order/payment work', async () => {
    await request(app).get(`/shops/${shopA().id}`).set(as('staffA')).expect(200);
    const products = await request(app)
      .get(`/shops/${shopA().id}/products`)
      .set(as('staffA'))
      .expect(200);
    // 2 seeded + 1 unpublished owner-created product.
    expect(products.body.products).toHaveLength(3);
    const members = await request(app)
      .get(`/shops/${shopA().id}/members`)
      .set(as('staffA'))
      .expect(200);
    expect(members.body.members).toHaveLength(2);
    expect(members.body.invites).toEqual([]); // invite emails are owner-only
    await request(app)
      .get(`/shops/${shopA().id}/customers`)
      .set(as('staffA'))
      .expect(200);
    await request(app).get(`/shops/${shopA().id}/orders`).set(as('staffA')).expect(200);
    await request(app)
      .get(`/shops/${shopA().id}/subscription`)
      .set(as('staffA'))
      .expect(200);
    await request(app)
      .get(`/shops/${shopA().id}/finance/report`)
      .set(as('staffA'))
      .expect(200);

    const draft = await request(app)
      .post(`/shops/${shopA().id}/orders`)
      .set(as('staffA'))
      .send({
        customerId: shopA().customers.primary,
        items: [
          { variantId: shopA().listings.custom.shopVariantId, quantity: 1 },
        ],
        notes: 'TEST staff draft order',
      })
      .expect(201);
    expect(draft.body.order).toMatchObject({
      status: 'draft',
      totalMinor: 1800000,
    });
    await request(app)
      .post(`/shops/${shopA().id}/orders/${draft.body.order.orderId}/cancel`)
      .set(as('staffA'))
      .send({ reason: 'TEST staff draft cleanup' })
      .expect(200);

    const payment = await request(app)
      .post(`/shops/${shopA().id}/payments`)
      .set(as('staffA'))
      .send({
        paymentMethod: 'cash',
        amountMinor: 100000,
        externalReference: 'TEST-PILOT-A-STAFF-PAY',
        notes: 'TEST staff payment record',
      })
      .expect(201);
    expect(payment.body.payment.amount_minor).toBe(100000);
  });

  it('manager is denied owner-only and platform actions', async () => {
    await request(app)
      .patch(`/shops/${shopA().id}/settings`)
      .set(as('staffA'))
      .send({ paymentInfo: { kbzpay: null } })
      .expect(403);
    await request(app)
      .post(`/shops/${shopA().id}/members/invite`)
      .set(as('staffA'))
      .send({ email: 'pilot-staff-invite@test.example.com' })
      .expect(403);
    await request(app)
      .patch(`/shops/${shopA().id}/members/${seed.users.staffA.id}`)
      .set(as('staffA'))
      .send({ role: 'OWNER' })
      .expect(403);
    await request(app)
      .delete(`/shops/${shopA().id}/members/${seed.users.staffA.id}`)
      .set(as('staffA'))
      .expect(403);
    await request(app)
      .post(`/shops/${shopA().id}/orders/${shopA().orders.codPaid}/refunds`)
      .set(as('staffA'))
      .send({
        amountMinor: 1000,
        refundMethod: 'cash',
        reason: 'TEST manager refund attempt',
      })
      .expect(403);
    await request(app)
      .patch(`/shops/${shopA().id}/ai-settings`)
      .set(as('staffA'))
      .send({ provider: 'test-provider' })
      .expect(403);
    await request(app)
      .post(`/shops/${shopA().id}/orders/release-expired`)
      .set(as('staffA'))
      .send({})
      .expect(403);
    await request(app).get('/platform/overview').set(as('staffA')).expect(403);
  });
});

// ------------------------------------------------------------- storefront

describe('customer storefront journey', () => {
  it('browse, search and product detail without auth', async () => {
    const browse = await request(app).get('/public/shops/pilot-a').expect(200);
    expect(browse.body.shop).toMatchObject({
      slug: 'pilot-a',
      name: 'TEST Pilot A',
      currencyCode: 'MMK',
    });
    expect(browse.body.shop.paymentInfo.kbzpay.phone).toBe('09000000001');
    // Owner-created unpublished product stays hidden.
    expect(browse.body.total).toBe(2);
    expect(browse.body.products.map((p) => p.name).sort()).toEqual([
      'TEST Pilot A Custom Cleanser',
      'TEST Pilot Central Serum',
    ]);

    const bySku = await request(app)
      .get('/public/shops/pilot-a?search=TEST-PILOT-CENTRAL-30')
      .expect(200);
    expect(bySku.body.total).toBe(1);
    expect(bySku.body.products[0]).toMatchObject({
      variantId: shopA().listings.central.shopVariantId,
      priceMinor: 2500000,
      stock: 20,
      availability: 'in_stock',
    });
    const byCategory = await request(app)
      .get('/public/shops/pilot-a?category=cleanser')
      .expect(200);
    expect(byCategory.body.total).toBe(1);
    expect(byCategory.body.products[0].name).toBe(
      'TEST Pilot A Custom Cleanser',
    );
    const otherShopProduct = await request(app)
      .get('/public/shops/pilot-a?search=Pilot%20B%20Custom')
      .expect(200);
    expect(otherShopProduct.body.total).toBe(0);
    await request(app).get('/public/shops/no-such-pilot').expect(404);

    const detail = await request(app)
      .get(
        `/public/shops/pilot-a/products/${shopA().listings.central.shopProductId}`,
      )
      .expect(200);
    expect(detail.body.product.name).toBe('TEST Pilot Central Serum');
    expect(detail.body.product.variants[0]).toMatchObject({
      variantId: shopA().listings.central.shopVariantId,
      priceMinor: 2500000,
    });
    // Shop B's listing is not visible under shop A's storefront.
    await request(app)
      .get(
        `/public/shops/pilot-a/products/${shopB().listings.custom.shopProductId}`,
      )
      .expect(404);
  });

  it('COD order uses DB prices, deducts stock and lands in the right shop', async () => {
    const res = await publicOrder('pilot-a', {
      // Client-sent price must be ignored.
      items: [
        {
          variantId: shopA().listings.central.shopVariantId,
          quantity: 1,
          priceMinor: 1,
        },
      ],
    }).expect(201);
    expect(res.body.order).toMatchObject({
      status: 'confirmed',
      paymentStatus: 'cod_pending',
      paymentMethod: 'cod',
      totalMinor: 2500000,
    });
    expect(
      await quantity(
        'ownerA',
        shopA(),
        shopA().listings.central.shopVariantId,
      ),
    ).toBe(19);

    const found = await request(app)
      .get(`/shops/${shopA().id}/orders?search=09000000901`)
      .set(as('ownerA'))
      .expect(200);
    expect(found.body.orders.map((o) => o.id)).toContain(
      res.body.order.orderId,
    );
    const { rows } = await db.query(
      `SELECT shop_id FROM customers WHERE phone = '09000000901'`,
    );
    expect(rows).toEqual([{ shop_id: shopA().id }]);

    // A shop B variant cannot be ordered through shop A.
    await publicOrder('pilot-a', {
      customerPhone: '09000000902',
      items: [{ variantId: shopB().listings.custom.shopVariantId, quantity: 1 }],
    }).expect(404);
    expect(
      await quantity('ownerB', shopB(), shopB().listings.custom.shopVariantId),
    ).toBe(12);
  });
});

// ------------------------------------------------------------------ IDOR

describe('cross-tenant IDOR', () => {
  it('shop A actors cannot reach shop B tenant routes', async () => {
    for (const path of [
      `/shops/${shopB().id}`,
      `/shops/${shopB().id}/products`,
      `/shops/${shopB().id}/members`,
      `/shops/${shopB().id}/customers`,
      `/shops/${shopB().id}/orders`,
      `/shops/${shopB().id}/subscription`,
    ]) {
      await request(app).get(path).set(as('ownerA')).expect(404);
      await request(app).get(path).set(as('staffA')).expect(404);
    }
    await request(app)
      .get(`/shops/${shopA().id}/orders`)
      .set(as('ownerB'))
      .expect(404);
  });

  it('shop B product/customer/order ids are invisible inside shop A', async () => {
    const bProduct = shopB().listings.custom.shopProductId;
    const bVariant = shopB().listings.custom.shopVariantId;
    const bCustomer = shopB().customers.primary;
    const bOrder = shopB().orders.codPending;

    await request(app)
      .patch(`/shops/${shopA().id}/products/${bProduct}`)
      .set(as('ownerA'))
      .send({ customName: 'TEST IDOR Rename' })
      .expect(404);
    await request(app)
      .delete(`/shops/${shopA().id}/products/${bProduct}`)
      .set(as('ownerA'))
      .expect(404);
    await request(app)
      .get(`/shops/${shopA().id}/products/${bProduct}/images`)
      .set(as('ownerA'))
      .expect(404);
    await request(app)
      .post(`/shops/${shopA().id}/products/${bProduct}/images`)
      .set(as('ownerA'))
      .send({ url: 'https://example.com/test-idor.png' })
      .expect(404);
    await request(app)
      .post(`/shops/${shopA().id}/variants/${bVariant}/movements`)
      .set(as('ownerA'))
      .send({ movementType: 'adjustment', quantityDelta: 1, reason: 'TEST IDOR' })
      .expect(404);
    await request(app)
      .put(`/shops/${shopA().id}/variants/${bVariant}/price`)
      .set(as('ownerA'))
      .send({ amountMinor: 1 })
      .expect(404);
    // Quantity lookup leaks nothing: 0, never shop B's stock.
    const qty = await request(app)
      .get(`/shops/${shopA().id}/variants/${bVariant}/quantity`)
      .set(as('ownerA'))
      .expect(200);
    expect(qty.body.quantityOnHand).toBe(0);

    await request(app)
      .get(`/shops/${shopA().id}/customers/${bCustomer}/addresses`)
      .set(as('ownerA'))
      .expect(404);
    await request(app)
      .post(`/shops/${shopA().id}/customers/${bCustomer}/addresses`)
      .set(as('ownerA'))
      .send({ label: 'TEST IDOR', addressText: 'TEST IDOR address' })
      .expect(404);

    await request(app)
      .get(`/shops/${shopA().id}/orders/${bOrder}`)
      .set(as('ownerA'))
      .expect(404);
    await request(app)
      .patch(`/shops/${shopA().id}/orders/${bOrder}/status`)
      .set(as('ownerA'))
      .send({ status: 'delivering' })
      .expect(404);
    await request(app)
      .post(`/shops/${shopA().id}/orders/${bOrder}/refunds`)
      .set(as('ownerA'))
      .send({
        amountMinor: 1000,
        refundMethod: 'cash',
        reason: 'TEST IDOR refund',
      })
      .expect(404);

    // Central discovery: already-added is scoped to the caller's shop.
    const central = await request(app)
      .get(`/products/${seed.central.productId}?shopId=${shopA().id}`)
      .set(as('ownerA'))
      .expect(200);
    expect(central.body.product.alreadyAdded).toBe(true);
    expect(central.body.product.shopProductId).toBe(
      shopA().listings.central.shopProductId,
    );
    await request(app)
      .get(`/products/${seed.central.productId}?shopId=${shopB().id}`)
      .set(as('ownerA'))
      .expect(404);
  });
});

// ------------------------------------------------------------------ slip

describe('payment slip validation and private access', () => {
  it('invalid slip type, magic mismatch and missing slip are rejected', async () => {
    const { rows: before } = await db.query(
      `SELECT count(*)::int AS n FROM orders WHERE shop_id = $1`,
      [shopB().id],
    );
    const base = {
      customerPhone: '09000000903',
      paymentMethod: 'kbzpay',
      items: [{ variantId: shopB().listings.custom.shopVariantId, quantity: 1 }],
    };
    const gif = await publicOrder('pilot-b', {
      ...base,
      paymentSlip: 'data:image/gif;base64,R0lGODlhAQABAAAAADs=',
    }).expect(400);
    expect(gif.body.error.code).toBe('VALIDATION');
    // PNG bytes declared as JPEG: magic-byte mismatch.
    await publicOrder('pilot-b', {
      ...base,
      paymentSlip: 'data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUg==',
    }).expect(400);
    const missing = await publicOrder('pilot-b', base).expect(400);
    expect(missing.body.error.message).toContain('paymentSlip is required');

    const { rows: after } = await db.query(
      `SELECT count(*)::int AS n FROM orders WHERE shop_id = $1`,
      [shopB().id],
    );
    expect(after[0].n).toBe(before[0].n);
    expect(
      await quantity('ownerB', shopB(), shopB().listings.custom.shopVariantId),
    ).toBe(12);
  });

  it('valid slip is private to the owning shop members', async () => {
    const placed = await publicOrder('pilot-b', {
      customerPhone: '09000000299',
      paymentMethod: 'kbzpay',
      paymentSlip: TEST_SLIP_DATA_URL,
      items: [{ variantId: shopB().listings.custom.shopVariantId, quantity: 1 }],
    }).expect(201);
    expect(placed.body.order).toMatchObject({
      status: 'pending_verification',
      paymentStatus: 'pending_verification',
      totalMinor: 1900000,
    });
    const orderId = placed.body.order.orderId;

    const detail = await request(app)
      .get(`/shops/${shopB().id}/orders/${orderId}`)
      .set(as('ownerB'))
      .expect(200);
    expect(detail.body.order.has_payment_slip).toBe(true);
    expect(detail.body.order.payment_slip_url).toBe(TEST_SLIP_DATA_URL);
    // Staff of the same shop may verify slips; the list never
    // carries the slip body.
    await request(app)
      .get(`/shops/${shopB().id}/orders/${orderId}`)
      .set(as('staffB'))
      .expect(200);
    const list = await request(app)
      .get(`/shops/${shopB().id}/orders?status=pending_verification`)
      .set(as('ownerB'))
      .expect(200);
    const row = list.body.orders.find((o) => o.id === orderId);
    expect(row.has_payment_slip).toBe(true);
    expect(row).not.toHaveProperty('payment_slip_url');

    // Cross-shop and unauthenticated access are denied, for both
    // the freshly placed slip and the seeded one.
    for (const id of [orderId, shopB().orders.transferSlip]) {
      await request(app)
        .get(`/shops/${shopA().id}/orders/${id}`)
        .set(as('ownerA'))
        .expect(404);
      await request(app)
        .get(`/shops/${shopB().id}/orders/${id}`)
        .set(as('ownerA'))
        .expect(404);
      await request(app).get(`/shops/${shopB().id}/orders/${id}`).expect(401);
    }
    const seeded = await request(app)
      .get(`/shops/${shopB().id}/orders/${shopB().orders.transferSlip}`)
      .set(as('ownerB'))
      .expect(200);
    expect(seeded.body.order.payment_slip_url).toBe(TEST_SLIP_DATA_URL);
  });
});

// --------------------------------------------------------------- sessions

describe('session expiry and revocation', () => {
  it('expired and revoked pilot sessions are 401, live session unaffected', async () => {
    const expired = await login('staffB');
    await db.query(
      `UPDATE user_sessions
          SET created_at = now() - interval '31 days',
              last_seen_at = now() - interval '31 days',
              expires_at = now() - interval '1 minute'
        WHERE token_hash = $1`,
      [sha256Hex(expired.rawToken)],
    );
    await request(app).get('/auth/me').set(expired.headers).expect(401);
    await request(app).get('/shops').set(expired.headers).expect(401);

    const revoked = await login('staffB');
    await db.query(
      `UPDATE user_sessions SET revoked_at = now() WHERE token_hash = $1`,
      [sha256Hex(revoked.rawToken)],
    );
    await request(app).get('/auth/me').set(revoked.headers).expect(401);

    await request(app).get('/auth/me').set(as('staffB')).expect(200);
  });
});

// ------------------------------------------------------------------- MFA

describe('platform MFA challenge and lockout', () => {
  it('enroll, challenge cookie, then 5 failures lock MFA', async () => {
    const before = await request(app)
      .get('/platform/mfa')
      .set(as('admin'))
      .expect(200);
    expect(before.body.mfaEnabled).toBe(false);

    const enrolled = await request(app)
      .post('/platform/mfa/enroll')
      .set(as('admin'))
      .send({})
      .expect(200);
    const secret = enrolled.body.secret;
    expect(enrolled.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    await request(app)
      .post('/platform/mfa/verify')
      .set(as('admin'))
      .send({ code: totp(secret) })
      .expect(200);
    const status = await request(app)
      .get('/platform/mfa')
      .set(as('admin'))
      .expect(200);
    expect(status.body.mfaEnabled).toBe(true);

    // Destructive action now needs MFA proof...
    await request(app)
      .patch(`/platform/shops/${shopB().id}/status`)
      .set(as('admin'))
      .send({ status: 'active', reason: 'TEST MFA proof check' })
      .expect(403);
    // ...a successful challenge sets the cookie and unlocks it.
    const challenge = await request(app)
      .post('/platform/mfa/challenge')
      .set(as('admin'))
      .send({ code: totp(secret, { time: Date.now() + 30_000 }) })
      .expect(200);
    expect(challenge.body.verified).toBe(true);
    const mfaCookie = challenge.headers['set-cookie']?.[0]?.split(';')[0];
    expect(mfaCookie).toMatch(/^cosmatic_mfa=/);
    await request(app)
      .patch(`/platform/shops/${shopB().id}/status`)
      .set({ ...as('admin'), Cookie: `${as('admin').Cookie}; ${mfaCookie}` })
      .send({ status: 'active', reason: 'TEST MFA cookie check' })
      .expect(200);

    const valid = new Set([
      totp(secret, { time: Date.now() - 30_000 }),
      totp(secret),
      totp(secret, { time: Date.now() + 30_000 }),
      totp(secret, { time: Date.now() + 60_000 }),
    ]);
    const wrong = ['000000', '111111', '222222', '333333'].find(
      (code) => !valid.has(code),
    );
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/platform/mfa/challenge')
        .set(as('admin'))
        .send({ code: wrong })
        .expect(403);
    }
    const { rows } = await db.query(
      `SELECT mfa_failed_attempts, mfa_locked_until FROM platform_admins
        WHERE user_id = $1`,
      [seed.users.admin.id],
    );
    expect(Number(rows[0].mfa_failed_attempts)).toBe(5);
    expect(new Date(rows[0].mfa_locked_until).getTime()).toBeGreaterThan(
      Date.now(),
    );
    const locked = await request(app)
      .post('/platform/mfa/challenge')
      .set(as('admin'))
      .send({ code: totp(secret, { time: Date.now() + 30_000 }) })
      .expect(429);
    expect(locked.body.error.message).toMatch(/temporarily locked/);
  });
});
