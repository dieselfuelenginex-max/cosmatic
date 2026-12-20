import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { createContext } from '../src/api/context.js';
import { registerMembersRoutes } from '../src/api/members-routes.js';
import { registerPlatformRoutes } from '../src/api/platform-routes.js';
import { registerShopExtrasRoutes } from '../src/api/shop-extras-routes.js';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  totp,
} from '../src/services/totp.js';
import { can, PERMISSION_MATRIX } from '../src/services/members.js';
import {
  ALL_MIGRATIONS,
  applyMigrations,
  pglitePool,
  seedUserSession,
} from './helpers/auth.js';

/**
 * Workstream C tests. The three route registrars are mounted
 * directly on a test app with the real createContext({pool})
 * (first-party session-cookie auth, migration 0014) and real
 * seeded sessions via tests/helpers/auth.js, so cookie auth,
 * CSRF, membership/platform guards and RLS tenant isolation are
 * all genuinely exercised. Migrations applied: 0001-0018.
 */

let db;
let app;
const users = {};
let shopA;
let shopB;
let customerA;
let customerB;
let productId;
let categoryId;

const as = (key) => users[key].headers;

async function insertUser(key, displayName, email) {
  const session = await seedUserSession(db, { email, displayName });
  users[key] = {
    id: session.userId,
    displayName,
    email,
    headers: session.headers,
  };
  return users[key];
}

async function insertShop(name, slug, ownerKey) {
  const { rows } = await db.query(
    `INSERT INTO shops (name, slug, currency_code, created_by_user_id)
     VALUES ($1, $2, 'MMK', $3) RETURNING id`,
    [name, slug, users[ownerKey].id],
  );
  const shopId = rows[0].id;
  await db.query(
    `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
     VALUES ($1, $2, 'OWNER', 'active', now())`,
    [shopId, users[ownerKey].id],
  );
  await db.query(
    `INSERT INTO shop_settings (shop_id, updated_by_user_id) VALUES ($1, $2)`,
    [shopId, users[ownerKey].id],
  );
  await db.query(
    `INSERT INTO subscriptions
       (shop_id, plan_id, status, started_at, current_period_start, current_period_end)
     SELECT $1, id, 'trialing', now(), now(), now() + interval '14 days'
       FROM subscription_plans WHERE code = 'trial'`,
    [shopId],
  );
  return shopId;
}

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db, [
    ...ALL_MIGRATIONS,
    '0015_hardening.sql',
    '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql',
    '0018_mfa_lockout_recovery.sql',
  ]);

  await insertUser('owner', 'Owner', 'owner@example.com');
  await insertUser('manager', 'Manager', 'manager@example.com');
  await insertUser('second', 'Second', 'second@example.com');
  await insertUser('outsider', 'Outsider', 'outsider@example.com');
  await insertUser('admin', 'Admin', 'admin@example.com');
  await insertUser('adminTarget', 'Target', 'target@example.com');

  shopA = await insertShop('Moon Glow', 'moon-glow', 'owner');
  shopB = await insertShop('Other Glow', 'other-glow', 'outsider');

  await db.query(
    `INSERT INTO platform_admins (user_id, role, status)
     VALUES ($1, 'super_admin', 'active')`,
    [users.admin.id],
  );

  const custA = await db.query(
    `INSERT INTO customers (shop_id, name, phone) VALUES ($1, 'Aye Aye', '09111')
     RETURNING id`,
    [shopA],
  );
  customerA = custA.rows[0].id;
  const custB = await db.query(
    `INSERT INTO customers (shop_id, name, phone) VALUES ($1, 'Bo Bo', '09222')
     RETURNING id`,
    [shopB],
  );
  customerB = custB.rows[0].id;

  const cat = await db.query(
    `INSERT INTO categories (name, slug) VALUES ('Serum', 'serum') RETURNING id`,
  );
  categoryId = cat.rows[0].id;
  const prod = await db.query(
    `INSERT INTO products (category_id, name) VALUES ($1, 'Central Serum')
     RETURNING id`,
    [categoryId],
  );
  productId = prod.rows[0].id;
  // Existing shop listing of the central product (OD-02 archive test).
  await db.query(
    `INSERT INTO shop_products (shop_id, central_product_id, created_by_user_id)
     VALUES ($1, $2, $3)`,
    [shopA, productId, users.owner.id],
  );
  await db.query(
    `INSERT INTO system_events (event_type, severity, source, payload)
     VALUES ('test.event', 'warning', 'tests', '{"ok":true}'::jsonb)`,
  );

  app = express();
  app.use(express.json());
  const ctx = createContext({
    pool: pglitePool(db),
    allowedOrigins: ['http://localhost:5173'],
  });
  registerMembersRoutes(app, ctx);
  registerPlatformRoutes(app, ctx);
  registerShopExtrasRoutes(app, ctx);
  app.use((req, res) =>
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'route not found' } }),
  );
});

describe('TOTP (RFC 6238)', () => {
  // RFC 6238 Appendix B SHA-1 vectors, secret ASCII
  // "12345678901234567890" = base32 below, 8 digits.
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const vectors = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];
  it.each(vectors)('time %i -> %s', (seconds, expected) => {
    expect(totp(secret, { time: seconds * 1000, digits: 8 })).toBe(expected);
  });

  it('encrypts with AES-GCM when a key is set, refuses plain in prod', () => {
    const key = Buffer.alloc(32, 7).toString('base64');
    const stored = encryptTotpSecret(secret, {
      NODE_ENV: 'production',
      MFA_ENCRYPTION_KEY: key,
    });
    expect(stored.startsWith('enc:v1:')).toBe(true);
    expect(stored).not.toContain(secret);
    expect(
      decryptTotpSecret(stored, { NODE_ENV: 'production', MFA_ENCRYPTION_KEY: key }),
    ).toBe(secret);
    expect(() => encryptTotpSecret(secret, { NODE_ENV: 'production' })).toThrow(
      /MFA_ENCRYPTION_KEY/,
    );
  });

  it('permission matrix: owner-only actions are not manager actions', () => {
    expect(can('OWNER', 'members.invite')).toBe(true);
    expect(can('MANAGER', 'members.invite')).toBe(false);
    expect(can('MANAGER', 'payments.refund')).toBe(false);
    expect(PERMISSION_MATRIX.MANAGER).toContain('orders.write');
  });
});

describe('members invite / accept / limits', () => {
  let inviteToken;

  it('non-member cannot list members (404, no existence leak)', async () => {
    await request(app).get(`/shops/${shopA}/members`).set(as('manager')).expect(404);
    await request(app).get(`/shops/${shopB}/members`).set(as('owner')).expect(404);
    await request(app).get(`/shops/${shopA}/members`).expect(401);
  });

  it('owner invites a manager; token returned only outside production', async () => {
    const res = await request(app)
      .post(`/shops/${shopA}/members/invite`)
      .set(as('owner'))
      .send({ email: 'Manager@Example.com', role: 'MANAGER' })
      .expect(201);
    expect(res.body.inviteId).toBeTruthy();
    expect(res.body.expiresAt).toBeTruthy();
    expect(res.body.token).toBeTruthy();
    inviteToken = res.body.token;
    const { rows } = await db.query(
      `SELECT token_hash, email FROM shop_invites WHERE id = $1`,
      [res.body.inviteId],
    );
    expect(rows[0].email).toBe('manager@example.com');
    expect(rows[0].token_hash).not.toBe(inviteToken);
    expect(rows[0].token_hash).toHaveLength(64);
  });

  it('pending invite counts against the trial manager limit (1)', async () => {
    const res = await request(app)
      .post(`/shops/${shopA}/members/invite`)
      .set(as('owner'))
      .send({ email: 'second@example.com' })
      .expect(403);
    expect(res.body.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('accept requires the matching verified email', async () => {
    await request(app)
      .post(`/shops/${shopA}/members/accept`)
      .set(as('second'))
      .send({ token: inviteToken })
      .expect(404);
    const res = await request(app)
      .post(`/shops/${shopA}/members/accept`)
      .set(as('manager'))
      .send({ token: inviteToken })
      .expect(201);
    expect(res.body.member.role).toBe('MANAGER');
    // Token is single-use.
    await request(app)
      .post(`/shops/${shopA}/members/accept`)
      .set(as('manager'))
      .send({ token: inviteToken })
      .expect(409);
  });

  it('members list shows owner + manager; manager cannot invite', async () => {
    const res = await request(app)
      .get(`/shops/${shopA}/members`)
      .set(as('manager'))
      .expect(200);
    expect(res.body.members).toHaveLength(2);
    expect(res.body.invites).toEqual([]); // invite emails are owner-only
    await request(app)
      .post(`/shops/${shopA}/members/invite`)
      .set(as('manager'))
      .send({ email: 'second@example.com' })
      .expect(403);
    // Active manager also fills the trial limit.
    await request(app)
      .post(`/shops/${shopA}/members/invite`)
      .set(as('owner'))
      .send({ email: 'second@example.com' })
      .expect(403);
  });

  it('one-owner invariant: no demote / promote / remove owner', async () => {
    await request(app)
      .patch(`/shops/${shopA}/members/${users.owner.id}`)
      .set(as('owner'))
      .send({ role: 'MANAGER' })
      .expect(403);
    await request(app)
      .patch(`/shops/${shopA}/members/${users.manager.id}`)
      .set(as('owner'))
      .send({ role: 'OWNER' })
      .expect(403);
    await request(app)
      .delete(`/shops/${shopA}/members/${users.owner.id}`)
      .set(as('owner'))
      .expect(403);
    await request(app)
      .delete(`/shops/${shopA}/members/${users.manager.id}`)
      .set(as('manager'))
      .expect(403);
  });
});

describe('shop extras: addresses, finance report, AI settings', () => {
  let addressId;

  it('address CRUD with default switching, tenant-isolated', async () => {
    const created = await request(app)
      .post(`/shops/${shopA}/customers/${customerA}/addresses`)
      .set(as('owner'))
      .send({ label: 'Home', addressText: 'No. 1, Pyay Road', isDefault: true })
      .expect(201);
    addressId = created.body.address.id;

    const second = await request(app)
      .post(`/shops/${shopA}/customers/${customerA}/addresses`)
      .set(as('manager'))
      .send({ label: 'Work', addressText: 'No. 2, Strand Road', isDefault: true })
      .expect(201);

    const list = await request(app)
      .get(`/shops/${shopA}/customers/${customerA}/addresses`)
      .set(as('owner'))
      .expect(200);
    expect(list.body.addresses).toHaveLength(2);
    expect(list.body.addresses[0].id).toBe(second.body.address.id);
    expect(list.body.addresses.filter((a) => a.is_default)).toHaveLength(1);

    // Another shop's customer is invisible here.
    await request(app)
      .get(`/shops/${shopA}/customers/${customerB}/addresses`)
      .set(as('owner'))
      .expect(404);
    await request(app)
      .get(`/shops/${shopA}/customers/${customerA}/addresses`)
      .set(as('outsider'))
      .expect(404);

    await request(app)
      .patch(`/shops/${shopA}/customers/${customerA}/addresses/${addressId}`)
      .set(as('owner'))
      .send({ label: 'Home (updated)' })
      .expect(200);
    await request(app)
      .delete(`/shops/${shopA}/customers/${customerA}/addresses/${addressId}`)
      .set(as('owner'))
      .expect(200);
  });

  it('finance report totals by category and range', async () => {
    const cat = await db.query(
      `INSERT INTO financial_categories (shop_id, name, direction)
       VALUES ($1, 'Sales', 'income'), ($1, 'Rent', 'expense')
       RETURNING id, direction`,
      [shopA],
    );
    const incomeCat = cat.rows.find((r) => r.direction === 'income').id;
    const expenseCat = cat.rows.find((r) => r.direction === 'expense').id;
    await db.query(
      `INSERT INTO financial_transactions
         (shop_id, category_id, direction, amount_minor, currency_code,
          occurred_at, created_by_user_id)
       VALUES
         ($1, $2, 'income', 100000, 'MMK', '2026-12-01T00:00:00Z', $4),
         ($1, $2, 'income', 50000, 'MMK', '2026-12-02T00:00:00Z', $4),
         ($1, $3, 'expense', 30000, 'MMK', '2026-12-02T00:00:00Z', $4),
         ($1, NULL, 'expense', 5000, 'MMK', '2025-01-01T00:00:00Z', $4)`,
      [shopA, incomeCat, expenseCat, users.owner.id],
    );

    const res = await request(app)
      .get(`/shops/${shopA}/finance/report?from=2026-12-01&to=2027-01-01`)
      .set(as('manager'))
      .expect(200);
    expect(res.body.incomeMinor).toBe(150000);
    expect(res.body.expenseMinor).toBe(30000);
    expect(res.body.netMinor).toBe(120000);
    expect(res.body.byCategory).toHaveLength(2);

    const all = await request(app)
      .get(`/shops/${shopA}/finance/report`)
      .set(as('owner'))
      .expect(200);
    expect(all.body.expenseMinor).toBe(35000);
    expect(
      all.body.byCategory.some((r) => r.categoryName === 'Uncategorized'),
    ).toBe(true);
  });

  it('AI settings default disabled; enabling needs a provider', async () => {
    const res = await request(app)
      .get(`/shops/${shopA}/ai-settings`)
      .set(as('manager'))
      .expect(200);
    expect(res.body.settings.enabled).toBe(false);
    expect(res.body.settings.provider).toBeNull();
    expect(res.body.runtime.configured).toBe(false);
    expect(res.body.usage.messages).toBe(0);
    expect(res.body.usage.source).toMatch(/not metered/);

    await request(app)
      .patch(`/shops/${shopA}/ai-settings`)
      .set(as('owner'))
      .send({ enabled: true })
      .expect(400);
    await request(app)
      .patch(`/shops/${shopA}/ai-settings`)
      .set(as('manager'))
      .send({ provider: 'example-provider' })
      .expect(403);

    const updated = await request(app)
      .patch(`/shops/${shopA}/ai-settings`)
      .set(as('owner'))
      .send({ provider: 'example-provider', model: 'm1', enabled: true })
      .expect(200);
    expect(updated.body.settings.enabled).toBe(true);
    // Still unavailable: no runtime provider configured server-side.
    expect(updated.body.runtime.available).toBe(false);
  });
});

describe('platform admin', () => {
  it('non-admin is forbidden; overview + shop search work', async () => {
    await request(app).get('/platform/overview').set(as('owner')).expect(403);
    const res = await request(app)
      .get('/platform/overview')
      .set(as('admin'))
      .expect(200);
    expect(res.body.shops.total).toBe(2);
    expect(res.body.users.total).toBe(6);
    expect(res.body.subscriptions.byStatus.trialing).toBe(2);

    const shops = await request(app)
      .get('/platform/shops?search=moon')
      .set(as('admin'))
      .expect(200);
    expect(shops.body.shops).toHaveLength(1);
    expect(shops.body.shops[0].slug).toBe('moon-glow');
    expect(shops.body.shops[0].plan_code).toBe('trial');
  });

  it('catalog CRUD: ingredient, variant, link, patch, archive', async () => {
    const ingredient = await request(app)
      .post('/platform/ingredients')
      .set(as('admin'))
      .send({ name: 'Niacinamide' })
      .expect(201);
    const ingredientId = ingredient.body.ingredient.id;

    const variant = await request(app)
      .post(`/platform/products/${productId}/variants`)
      .set(as('admin'))
      .send({ name: '30ml', sku: 'CS-30', attributes: { volume: '30ml' } })
      .expect(201);
    const variantId = variant.body.variant.id;

    await request(app)
      .patch(`/platform/products/${productId}/variants/${variantId}`)
      .set(as('admin'))
      .send({ name: '30 ml' })
      .expect(200);

    await request(app)
      .post(`/platform/products/${productId}/ingredients`)
      .set(as('admin'))
      .send({ ingredientId, displayOrder: 1 })
      .expect(201);

    const detail = await request(app)
      .get(`/platform/products/${productId}`)
      .set(as('admin'))
      .expect(200);
    expect(detail.body.variants).toHaveLength(1);
    expect(detail.body.ingredients[0].name).toBe('Niacinamide');

    await request(app)
      .patch(`/platform/categories/${categoryId}`)
      .set(as('admin'))
      .send({ name: 'Serums' })
      .expect(200);

    await request(app)
      .delete(`/platform/products/${productId}/ingredients/${ingredientId}`)
      .set(as('admin'))
      .expect(200);
    await request(app)
      .delete(`/platform/ingredients/${ingredientId}`)
      .set(as('admin'))
      .expect(200);

    // Archiving the central product inactivates shop listings (OD-02).
    const archived = await request(app)
      .delete(`/platform/products/${productId}`)
      .set(as('admin'))
      .expect(200);
    expect(archived.body.product.status).toBe('archived');
    const { rows } = await db.query(
      `SELECT status FROM shop_products WHERE shop_id = $1 AND central_product_id = $2`,
      [shopA, productId],
    );
    expect(rows[0].status).toBe('inactive');
  });

  it('plans are editable existing rows only, with audit', async () => {
    const plans = await request(app).get('/platform/plans').set(as('admin')).expect(200);
    const basic = plans.body.plans.find((p) => p.code === 'basic');
    expect(basic.price_minor).toBe(1500000);

    const patched = await request(app)
      .patch(`/platform/plans/${basic.id}`)
      .set(as('admin'))
      .send({ limits: { managers: 2 } })
      .expect(200);
    expect(patched.body.plan.limits.managers).toBe(2);
    expect(patched.body.plan.limits.products).toBe(200); // merged, not replaced
    expect(patched.body.plan.price_minor).toBe(1500000);
  });

  it('subscription change + invoice + manual payment + audit', async () => {
    const changed = await request(app)
      .post(`/platform/shops/${shopA}/subscription`)
      .set(as('admin'))
      .send({ action: 'change', planCode: 'basic', reason: 'owner paid by KBZPay' })
      .expect(200);
    expect(changed.body.subscription.plan_code).toBe('basic');
    expect(changed.body.subscription.status).toBe('active');

    const invoice = await request(app)
      .post('/platform/invoices')
      .set(as('admin'))
      .send({ shopId: shopA })
      .expect(201);
    expect(invoice.body.invoice.amount_minor).toBe(1500000);
    const invoiceId = invoice.body.invoice.id;

    const partial = await request(app)
      .post(`/platform/invoices/${invoiceId}/payments`)
      .set(as('admin'))
      .send({ amountMinor: 500000, paymentMethod: 'kbzpay' })
      .expect(201);
    expect(partial.body.invoicePaid).toBe(false);

    const full = await request(app)
      .post(`/platform/invoices/${invoiceId}/payments`)
      .set(as('admin'))
      .send({ amountMinor: 1000000, paymentMethod: 'kbzpay', externalReference: 'TXN-1' })
      .expect(201);
    expect(full.body.invoicePaid).toBe(true);
    expect(full.body.paidMinor).toBe(1500000);

    // Shop sees its invoice history.
    const shopInvoices = await request(app)
      .get(`/shops/${shopA}/subscription/invoices`)
      .set(as('owner'))
      .expect(200);
    expect(shopInvoices.body.invoices[0].status).toBe('paid');
    expect(shopInvoices.body.invoices[0].paid_minor).toBe(1500000);

    const audit = await request(app)
      .get('/platform/audit-logs?action=platform.subscription.change')
      .set(as('admin'))
      .expect(200);
    expect(audit.body.auditLogs).toHaveLength(1);
    expect(audit.body.auditLogs[0].after_data.reason).toMatch(/KBZPay/);

    const subs = await request(app)
      .get(`/platform/subscriptions?shopId=${shopA}&status=active`)
      .set(as('admin'))
      .expect(200);
    expect(subs.body.subscriptions[0].plan_code).toBe('basic');

    // Suspend maps to past_due (read-only), then extend reactivates.
    const suspended = await request(app)
      .post(`/platform/shops/${shopA}/subscription`)
      .set(as('admin'))
      .send({ action: 'suspend', reason: 'payment dispute' })
      .expect(200);
    expect(suspended.body.subscription.status).toBe('past_due');
    const extended = await request(app)
      .post(`/platform/shops/${shopA}/subscription`)
      .set(as('admin'))
      .send({ action: 'extend', extendDays: 30, reason: 'goodwill' })
      .expect(200);
    expect(extended.body.subscription.status).toBe('past_due');
    const activated = await request(app)
      .post(`/platform/shops/${shopA}/subscription`)
      .set(as('admin'))
      .send({ action: 'activate', reason: 'resolved' })
      .expect(200);
    expect(activated.body.subscription.status).toBe('active');
  });

  it('system events, admin provisioning and revocation', async () => {
    const events = await request(app)
      .get('/platform/system-events?severity=warning')
      .set(as('admin'))
      .expect(200);
    expect(events.body.systemEvents).toHaveLength(1);

    const provisioned = await request(app)
      .post('/platform/admins')
      .set(as('admin'))
      .send({ userId: users.adminTarget.id, role: 'catalog_admin' })
      .expect(201);
    expect(provisioned.body.admin.role).toBe('catalog_admin');
    await request(app)
      .post('/platform/admins')
      .set(as('admin'))
      .send({ userId: users.adminTarget.id, role: 'support' })
      .expect(409);
    // A shop owner still cannot provision admins.
    await request(app)
      .post('/platform/admins')
      .set(as('owner'))
      .send({ userId: users.second.id, role: 'support' })
      .expect(403);

    await request(app)
      .delete(`/platform/admins/${users.admin.id}`)
      .set(as('admin'))
      .expect(403); // self-revoke
    await request(app)
      .delete(`/platform/admins/${users.adminTarget.id}`)
      .set(as('admin'))
      .expect(200);
    await request(app).get('/platform/overview').set(as('adminTarget')).expect(403);
  });

  it('shop status change requires reason and is audited', async () => {
    await request(app)
      .patch(`/platform/shops/${shopB}/status`)
      .set(as('admin'))
      .send({ status: 'suspended' })
      .expect(400);
    const res = await request(app)
      .patch(`/platform/shops/${shopB}/status`)
      .set(as('admin'))
      .send({ status: 'suspended', reason: 'policy review' })
      .expect(200);
    expect(res.body.shop.status).toBe('suspended');
    await request(app)
      .patch(`/platform/shops/${shopB}/status`)
      .set(as('admin'))
      .send({ status: 'active', reason: 'review passed' })
      .expect(200);
  });
});

describe('platform MFA enforcement', () => {
  let secret;

  it('enroll + verify enables MFA; destructive actions then require a code', async () => {
    const enrolled = await request(app)
      .post('/platform/mfa/enroll')
      .set(as('admin'))
      .send({})
      .expect(200);
    secret = enrolled.body.secret;
    expect(enrolled.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);

    const code = totp(secret);
    await request(app)
      .post('/platform/mfa/verify')
      .set(as('admin'))
      .send({ code: '000000' === code ? '111111' : '000000' })
      .expect(403);
    await request(app)
      .post('/platform/mfa/verify')
      .set(as('admin'))
      .send({ code })
      .expect(200);

    const status = await request(app).get('/platform/mfa').set(as('admin')).expect(200);
    expect(status.body.mfaEnabled).toBe(true);

    // Destructive action without MFA proof is blocked...
    await request(app)
      .patch(`/platform/shops/${shopB}/status`)
      .set(as('admin'))
      .send({ status: 'suspended', reason: 'mfa test' })
      .expect(403);
    // ...and the just-used code cannot be replayed.
    await request(app)
      .patch(`/platform/shops/${shopB}/status`)
      .set(as('admin'))
      .set('x-mfa-code', code)
      .send({ status: 'suspended', reason: 'mfa test' })
      .expect(403);

    // Challenge with the next window's code sets the signed cookie.
    const nextCode = totp(secret, { time: Date.now() + 30_000 });
    const challenge = await request(app)
      .post('/platform/mfa/challenge')
      .set(as('admin'))
      .send({ code: nextCode })
      .expect(200);
    expect(challenge.body.verified).toBe(true);
    const cookie = challenge.headers['set-cookie']?.[0]?.split(';')[0];
    expect(cookie).toMatch(/^cosmatic_mfa=/);

    const adminHeaders = as('admin');
    const withMfaCookie = {
      ...adminHeaders,
      Cookie: `${adminHeaders.Cookie}; ${cookie}`,
    };
    await request(app)
      .patch(`/platform/shops/${shopB}/status`)
      .set(withMfaCookie)
      .send({ status: 'suspended', reason: 'mfa test' })
      .expect(200);
    await request(app)
      .patch(`/platform/shops/${shopB}/status`)
      .set(withMfaCookie)
      .send({ status: 'active', reason: 'mfa test done' })
      .expect(200);
  });
});

describe('member removal frees a manager slot', () => {
  it('owner removes manager, then a new invite can be accepted', async () => {
    // Basic plan now allows 2 managers (patched above), so removal
    // is not strictly needed for the slot — assert removal itself.
    await request(app)
      .delete(`/shops/${shopA}/members/${users.manager.id}`)
      .set(as('owner'))
      .expect(200);
    await request(app).get(`/shops/${shopA}/members`).set(as('manager')).expect(404);

    const invite = await request(app)
      .post(`/shops/${shopA}/members/invite`)
      .set(as('owner'))
      .send({ email: 'second@example.com' })
      .expect(201);
    const accepted = await request(app)
      .post(`/shops/${shopA}/members/accept`)
      .set(as('second'))
      .send({ token: invite.body.token })
      .expect(201);
    expect(accepted.body.member.role).toBe('MANAGER');

    const audit = await request(app)
      .get('/platform/audit-logs?search=member.remove')
      .set(as('admin'))
      .expect(200);
    expect(audit.body.auditLogs.length).toBeGreaterThanOrEqual(1);
  });
});
