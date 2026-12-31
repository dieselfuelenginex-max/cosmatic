import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import {
  createFinancialCategory,
  recordFinancialTransaction,
} from '../src/services/finance.js';
import {
  assertWithinLimit,
  createSubscriptionInvoice,
  generateInvoiceNumber,
  getSubscriptionStatus,
  recordSubscriptionPayment,
  startPaidSubscription,
  startTrialSubscription,
} from '../src/services/subscriptions.js';
import { writeAuditLog } from '../src/services/audit.js';
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
} from '../src/services/idempotency.js';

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
const USER_C = '33333333-3333-3333-3333-333333333333';
const SHOP_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SHOP_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

let db;
const client = { query: (sql, params) => db.query(sql, params) };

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
const asPlatform = (fn) => asApp({ isPlatformAdmin: true }, fn);
const asNoContext = (fn) => asApp({}, fn);

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
  }
  await db.exec(`
    INSERT INTO users (id, display_name) VALUES
      ('${USER_A}', 'Owner A'), ('${USER_B}', 'Owner B'),
      ('${USER_C}', 'Manager C');
    INSERT INTO shops (id, name, slug, currency_code, created_by_user_id) VALUES
      ('${SHOP_A}', 'Shop A', 'shop-a', 'MMK', '${USER_A}'),
      ('${SHOP_B}', 'Shop B', 'shop-b', 'MMK', '${USER_B}');
    INSERT INTO shop_members (shop_id, user_id, role, status, joined_at) VALUES
      ('${SHOP_A}', '${USER_A}', 'OWNER', 'active', now()),
      ('${SHOP_B}', '${USER_B}', 'OWNER', 'active', now());
  `);
});

describe('DB-07 finance', () => {
  let incomeCat;
  it('creates category and records a transaction', async () => {
    await asShopA(async (c) => {
      incomeCat = await createFinancialCategory(c, {
        shopId: SHOP_A, name: 'Sales', direction: 'income',
      });
      const tx = await recordFinancialTransaction(c, {
        shopId: SHOP_A, categoryId: incomeCat.id, direction: 'income',
        amountMinor: 500000, currencyCode: 'MMK',
        description: 'counter sales', createdByUserId: USER_A,
      });
      expect(tx.amount_minor).toBe(500000);
    });
  });

  it('category name unique per shop+direction', async () => {
    await expect(
      asShopA((c) => createFinancialCategory(c, {
        shopId: SHOP_A, name: 'Sales', direction: 'income',
      })),
    ).rejects.toThrow(/duplicate key|unique/i);
    // Same name, other direction is allowed.
    await asShopA((c) => createFinancialCategory(c, {
      shopId: SHOP_A, name: 'Sales', direction: 'expense',
    }));
  });

  it('direction mismatch rejected by service and by trigger', async () => {
    await expect(
      asShopA((c) => recordFinancialTransaction(c, {
        shopId: SHOP_A, categoryId: incomeCat.id, direction: 'expense',
        amountMinor: 100, currencyCode: 'MMK', createdByUserId: USER_A,
      })),
    ).rejects.toThrow(/does not match category direction/);
    await expect(
      db.query(
        `INSERT INTO financial_transactions
           (shop_id, category_id, direction, amount_minor, currency_code,
            created_by_user_id)
         VALUES ($1, $2, 'expense', 100, 'MMK', $3)`,
        [SHOP_A, incomeCat.id, USER_A],
      ),
    ).rejects.toThrow(/does not match category direction/);
  });

  it('currency mismatch and non-positive amount rejected', async () => {
    await expect(
      asShopA((c) => recordFinancialTransaction(c, {
        shopId: SHOP_A, direction: 'income', amountMinor: 100,
        currencyCode: 'USD', createdByUserId: USER_A,
      })),
    ).rejects.toThrow(/shop currency/);
    await expect(
      asShopA((c) => recordFinancialTransaction(c, {
        shopId: SHOP_A, direction: 'income', amountMinor: 0,
        currencyCode: 'MMK', createdByUserId: USER_A,
      })),
    ).rejects.toThrow(/positive integer/);
  });
});

describe('DB-07 subscription plans seed (OD-06)', () => {
  it('seeds Trial/Basic/Pro with approved values, idempotently', async () => {
    const { rows } = await db.query(
      `SELECT code, price_minor::bigint AS price_minor, currency_code, limits
         FROM subscription_plans ORDER BY price_minor`,
    );
    expect(rows.map((r) => [r.code, Number(r.price_minor), r.currency_code])).toEqual([
      ['trial', 0, 'MMK'],
      ['basic', 1500000, 'MMK'],
      ['pro', 3000000, 'MMK'],
    ]);
    expect(rows[0].limits).toMatchObject({
      managers: 1, products: 50, orders_per_month: 100, trial_days: 14,
    });
    expect(rows[1].limits).toMatchObject({
      managers: 1, products: 200, orders_per_month: 300, grace_days: 7,
    });
    expect(rows[2].limits).toMatchObject({
      managers: 5, products: null, orders_per_month: null, grace_days: 7,
    });
    await db.exec(
      `INSERT INTO subscription_plans
         (code, name, price_minor, currency_code, billing_period, limits)
       VALUES ('basic', 'Basic', 1500000, 'MMK', 'monthly', '{}'::jsonb)
       ON CONFLICT (code) DO NOTHING`,
    );
    const { rows: count } = await db.query(
      'SELECT count(*)::int AS n FROM subscription_plans',
    );
    expect(count[0].n).toBe(3);
  });

  it('plans are global-read but shop context cannot write them', async () => {
    await asShopA(async (c) => {
      const { rows } = await c.query('SELECT code FROM subscription_plans');
      expect(rows).toHaveLength(3);
    });
    await expect(
      asShopA((c) => c.query(
        `INSERT INTO subscription_plans
           (code, name, price_minor, currency_code, billing_period)
         VALUES ('hack', 'Hack', 0, 'MMK', 'monthly')`,
      )),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe('DB-07 subscription lifecycle', () => {
  let basicSub;
  let invoice;

  it('starts a 14-day trial and rejects a second active subscription', async () => {
    const now = new Date('2026-12-12T00:00:00Z');
    const trial = await asShopA((c) =>
      startTrialSubscription(c, { shopId: SHOP_A, now }));
    expect(trial.status).toBe('trialing');
    const days =
      (new Date(trial.current_period_end) - new Date(trial.current_period_start)) /
      86400000;
    expect(days).toBe(14);
    await expect(
      asShopA((c) => startTrialSubscription(c, { shopId: SHOP_A, now })),
    ).rejects.toThrow(/already has an active subscription/);
    // Direct second active row also rejected by partial unique.
    const { rows: plans } = await db.query(
      "SELECT id FROM subscription_plans WHERE code = 'pro'",
    );
    await expect(
      db.query(
        `INSERT INTO subscriptions
           (shop_id, plan_id, status, current_period_start, current_period_end)
         VALUES ($1, $2, 'active', now(), now() + interval '1 month')`,
        [SHOP_A, plans[0].id],
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('limit checks count managers against plan limit', async () => {
    await db.exec(
      `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
       VALUES ('${SHOP_A}', '${USER_C}', 'MANAGER', 'active', now())`,
    );
    const status = await asShopA((c) =>
      getSubscriptionStatus(c, {
        shopId: SHOP_A, now: new Date('2026-12-13T00:00:00Z'),
      }));
    expect(status.effectiveStatus).toBe('trialing');
    expect(status.readOnly).toBe(false);
    expect(status.checks.managers).toEqual({ used: 1, limit: 1, exceeded: true });
    expect(status.checks.products.limit).toBe(50);
    expect(() => assertWithinLimit(status, 'managers')).toThrow(/limit reached/);
    expect(() => assertWithinLimit(status, 'products')).not.toThrow();
  });

  it('expired trial is effectively expired and read-only', async () => {
    const status = await asShopA((c) =>
      getSubscriptionStatus(c, {
        shopId: SHOP_A, now: new Date('2027-01-15T00:00:00Z'),
      }));
    expect(status.effectiveStatus).toBe('expired');
    expect(status.readOnly).toBe(true);
  });

  it('paid plan starts past_due (read-only grace), invoice issued', async () => {
    const now = new Date('2026-12-20T00:00:00Z');
    basicSub = await asShopA((c) =>
      startPaidSubscription(c, { shopId: SHOP_A, planCode: 'basic', now }));
    expect(basicSub.status).toBe('past_due');
    const status = await asShopA((c) =>
      getSubscriptionStatus(c, { shopId: SHOP_A, now }));
    expect(status.effectiveStatus).toBe('past_due');
    expect(status.readOnly).toBe(true);
    expect(status.subscription.planCode).toBe('basic');

    invoice = await asShopA((c) =>
      createSubscriptionInvoice(c, {
        shopId: SHOP_A, subscriptionId: basicSub.id, now,
      }));
    expect(invoice.invoice_number).toMatch(/^INV-20261220-[A-Z2-7]{6}$/);
    expect(invoice.amount_minor).toBe(1500000);
    expect(invoice.status).toBe('issued');
    expect(generateInvoiceNumber(now)).toMatch(/^INV-20261220-[A-Z2-7]{6}$/);
  });

  it('invoice number unique per shop, reusable across shops', async () => {
    await expect(
      db.query(
        `INSERT INTO subscription_invoices
           (shop_id, subscription_id, invoice_number, amount_minor, currency_code)
         VALUES ($1, $2, $3, 100, 'MMK')`,
        [SHOP_A, basicSub.id, invoice.invoice_number],
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
    const trialB = await asShopB((c) =>
      startTrialSubscription(c, { shopId: SHOP_B }));
    await db.query(
      `INSERT INTO subscription_invoices
         (shop_id, subscription_id, invoice_number, amount_minor, currency_code)
       VALUES ($1, $2, $3, 0, 'MMK')`,
      [SHOP_B, trialB.id, invoice.invoice_number],
    );
  });

  it('partial payment does not mark paid; covering payment does and reactivates', async () => {
    const partial = await asShopA((c) =>
      recordSubscriptionPayment(c, {
        shopId: SHOP_A, invoiceId: invoice.id, amountMinor: 1000000,
        paymentMethod: 'kbzpay', recordedByUserId: USER_A,
      }));
    expect(partial.invoicePaid).toBe(false);
    const rest = await asShopA((c) =>
      recordSubscriptionPayment(c, {
        shopId: SHOP_A, invoiceId: invoice.id, amountMinor: 500000,
        paymentMethod: 'wavepay', recordedByUserId: USER_A,
      }));
    expect(rest.invoicePaid).toBe(true);
    expect(rest.paidMinor).toBe(1500000);
    const { rows } = await db.query(
      `SELECT i.status AS invoice_status, i.paid_at, s.status AS sub_status
         FROM subscription_invoices i
         JOIN subscriptions s ON s.id = i.subscription_id
        WHERE i.id = $1`,
      [invoice.id],
    );
    expect(rows[0].invoice_status).toBe('paid');
    expect(rows[0].paid_at).not.toBeNull();
    expect(rows[0].sub_status).toBe('active');
    await expect(
      asShopA((c) => recordSubscriptionPayment(c, {
        shopId: SHOP_A, invoiceId: invoice.id, amountMinor: 1,
        paymentMethod: 'cash', recordedByUserId: USER_A,
      })),
    ).rejects.toThrow(/already paid/);
  });
});

describe('DB-08 audit logs', () => {
  it('shop audit visible to own shop only; platform rows platform-only', async () => {
    await asShopA((c) => writeAuditLog(c, {
      shopId: SHOP_A, actorUserId: USER_A, action: 'order.confirmed',
      entityType: 'order', afterData: { status: 'confirmed' },
    }));
    await asPlatform((c) => writeAuditLog(c, {
      shopId: null, action: 'platform.catalog_import',
      entityType: 'product',
    }));
    const aRows = await asShopA(async (c) =>
      (await c.query('SELECT action FROM audit_logs')).rows);
    expect(aRows.map((r) => r.action)).toEqual(['order.confirmed']);
    const bRows = await asShopB(async (c) =>
      (await c.query('SELECT action FROM audit_logs')).rows);
    expect(bRows).toHaveLength(0);
    const pRows = await asPlatform(async (c) =>
      (await c.query('SELECT action FROM audit_logs ORDER BY created_at')).rows);
    expect(pRows).toHaveLength(2);
  });

  it('audit is append-only for app role', async () => {
    await expect(
      asShopA((c) => c.query("UPDATE audit_logs SET action = 'x'")),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      asShopA((c) => c.query('DELETE FROM audit_logs')),
    ).rejects.toThrow(/permission denied/i);
  });

  it('secret-bearing payload keys are rejected recursively', async () => {
    await expect(
      asShopA((c) => writeAuditLog(c, {
        shopId: SHOP_A, action: 'x', entityType: 'y',
        afterData: { nested: { api_key: 'nope' } },
      })),
    ).rejects.toThrow(/secret key/);
    await expect(
      asShopA((c) => writeAuditLog(c, {
        shopId: SHOP_A, action: 'x', entityType: 'y',
        beforeData: { access_token: 'nope' },
      })),
    ).rejects.toThrow(/secret key/);
  });

  it('shop context cannot insert platform audit row', async () => {
    await expect(
      asShopA((c) => writeAuditLog(c, {
        shopId: null, action: 'platform.fake', entityType: 'x',
      })),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe('DB-08 idempotency + system events (PLATFORM)', () => {
  const scope = `shop:${SHOP_A}:user:${USER_A}:order.create`;
  it('claim -> in_progress -> complete -> replay', async () => {
    const first = await asPlatform((c) => claimIdempotencyKey(c, {
      scope, key: 'k1', requestHash: 'hash-1',
    }));
    expect(first.state).toBe('claimed');
    const second = await asPlatform((c) => claimIdempotencyKey(c, {
      scope, key: 'k1', requestHash: 'hash-1',
    }));
    expect(second.state).toBe('in_progress');
    await asPlatform((c) => completeIdempotencyKey(c, {
      scope, key: 'k1', responseStatus: 201, responseBody: { id: 'o1' },
    }));
    const replay = await asPlatform((c) => claimIdempotencyKey(c, {
      scope, key: 'k1', requestHash: 'hash-1',
    }));
    expect(replay).toEqual({
      state: 'replay', responseStatus: 201, responseBody: { id: 'o1' },
    });
  });

  it('hash mismatch is a conflict', async () => {
    await expect(
      asPlatform((c) => claimIdempotencyKey(c, {
        scope, key: 'k1', requestHash: 'different',
      })),
    ).rejects.toThrow(/different request/);
  });

  it('expired key can be reclaimed', async () => {
    await db.exec(
      `INSERT INTO idempotency_keys
         (scope, idempotency_key, request_hash, response_status, expires_at)
       VALUES ('${scope}', 'old', 'hash-old', 200, now() - interval '1 hour')`,
    );
    const reclaimed = await asPlatform((c) => claimIdempotencyKey(c, {
      scope, key: 'old', requestHash: 'hash-new',
    }));
    expect(reclaimed.state).toBe('claimed');
    expect(reclaimed.reclaimedExpired).toBe(true);
  });

  it('shop context cannot touch platform tables', async () => {
    const rows = await asShopA(async (c) =>
      (await c.query('SELECT * FROM idempotency_keys')).rows);
    expect(rows).toHaveLength(0);
    await asPlatform((c) => c.query(
      `INSERT INTO system_events (event_type, severity, source, payload)
       VALUES ('deploy.check', 'info', 'test', '{}'::jsonb)`,
    ));
    const ev = await asShopA(async (c) =>
      (await c.query('SELECT * FROM system_events')).rows);
    expect(ev).toHaveLength(0);
    await expect(
      asShopA((c) => c.query(
        `INSERT INTO system_events (event_type, severity, source)
         VALUES ('x', 'info', 'shop')`,
      )),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe('tenant isolation on Slice 3 tables', () => {
  it('shop B sees 0 of shop A rows; no context sees 0', async () => {
    for (const table of [
      'financial_categories', 'financial_transactions', 'subscriptions',
      'subscription_invoices', 'subscription_payments',
    ]) {
      const b = await asShopB(async (c) =>
        (await c.query(
          `SELECT count(*)::int AS n FROM ${table} WHERE shop_id = $1`,
          [SHOP_A],
        )).rows);
      expect(b[0].n, table).toBe(0);
      const none = await asNoContext(async (c) =>
        (await c.query(`SELECT count(*)::int AS n FROM ${table}`)).rows);
      expect(none[0].n, table).toBe(0);
    }
  });

  it('cross-shop insert rejected by RLS', async () => {
    await expect(
      asShopB((c) => c.query(
        `INSERT INTO financial_categories (shop_id, name, direction)
         VALUES ($1, 'Injected', 'income')`,
        [SHOP_A],
      )),
    ).rejects.toThrow(/row-level security/i);
  });
});
