import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { migrationManifest } from '../scripts/migration-manifest.mjs';

/**
 * DB-09 local verification. What this can prove locally (PGlite):
 * clean install, upgrade path, RLS policy presence + isolation
 * sweep, index usability. What it cannot: Neon pooled-connection
 * RLS, real concurrency, backup restore, production performance —
 * see docs/SLICE-3-REPORT.md. Those are NOT claimed as passed.
 */

const ALL_MIGRATIONS = [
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
  '0014_first_party_auth.sql',
  '0015_hardening.sql',
  '0016_members_platform.sql',
  '0017_catalog_images_visibility.sql',
  '0018_mfa_lockout_recovery.sql',
  '0019_migration_ledger.sql',
  '0020_user_phone.sql', '0021_shop_branding.sql',
  '0022_competitor_features.sql',
  '0023_full_payment_cod.sql',
  '0024_communication_core.sql',
];
const SLICE12 = ALL_MIGRATIONS.slice(0, 8);
const SLICE3 = ALL_MIGRATIONS.slice(8);

const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';
const SHOP_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SHOP_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

async function applyMigrations(db, files) {
  for (const file of files) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
  }
}

async function tableNames(db) {
  const { rows } = await db.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`,
  );
  return rows.map((r) => r.table_name);
}

async function asApp(db, context, fn) {
  const { shopId = '', userId = '', isPlatformAdmin = false } = context ?? {};
  await db.exec('BEGIN');
  try {
    await db.exec('SET LOCAL ROLE cosmatic_app');
    await db.query(
      `SELECT set_config('app.shop_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.is_platform_admin', $3, true)`,
      [shopId, userId, isPlatformAdmin ? 'true' : 'false'],
    );
    const result = await fn((sql, params) => db.query(sql, params));
    await db.exec('COMMIT');
    return result;
  } catch (err) {
    await db.exec('ROLLBACK').catch(() => {});
    throw err;
  }
}

describe('DB-09 clean install', () => {
  it('fresh database + all migrations = exactly 55 tables (54 app + migration ledger), RLS forced on all', async () => {
    const db = new PGlite();
    await applyMigrations(db, ALL_MIGRATIONS);
    const tables = await tableNames(db);
    expect(tables).toHaveLength(55);
    const { rows } = await db.query(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'`,
    );
    expect(rows).toHaveLength(55);
    for (const row of rows) {
      expect(row.relrowsecurity, row.relname).toBe(true);
      expect(row.relforcerowsecurity, row.relname).toBe(true);
    }
    const { rows: policies } = await db.query(
      `SELECT DISTINCT tablename FROM pg_policies WHERE schemaname = 'public'`,
    );
    expect(policies.map((r) => r.tablename).sort()).toEqual(tables);
    await db.close();
  }, 60000);
});

describe('DB-09 upgrade path', () => {
  it('Slice 1+2 data survives Slice 3 migrations', async () => {
    const db = new PGlite();
    await applyMigrations(db, SLICE12);
    expect(await tableNames(db)).toHaveLength(28);
    await db.exec(`
      INSERT INTO users (id, display_name) VALUES ('${USER_A}', 'Owner A');
      INSERT INTO shops (id, name, slug, currency_code, created_by_user_id)
        VALUES ('${SHOP_A}', 'Shop A', 'shop-a', 'MMK', '${USER_A}');
      INSERT INTO products (name) VALUES ('Legacy Serum');
      INSERT INTO orders
        (shop_id, order_number, status, currency_code, subtotal_minor,
         discount_minor, total_minor, created_by_user_id)
        VALUES ('${SHOP_A}', 'ORD-LEGACY-1', 'confirmed', 'MMK',
                100000, 0, 100000, '${USER_A}');
    `);
    await applyMigrations(db, SLICE3);
    expect(await tableNames(db)).toHaveLength(55);
    const { rows } = await db.query(
      `SELECT (SELECT count(*)::int FROM shops) AS shops,
              (SELECT count(*)::int FROM products) AS products,
              (SELECT count(*)::int FROM orders) AS orders,
              (SELECT count(*)::int FROM subscription_plans) AS plans`,
    );
    expect(rows[0]).toEqual({ shops: 1, products: 1, orders: 1, plans: 3 });
    await db.close();
  }, 60000);
});

describe('DB-09 tenant isolation sweep', () => {
  it('every shop_id table: no-context 0 rows, cross-shop invisible', async () => {
    const db = new PGlite();
    await applyMigrations(db, ALL_MIGRATIONS);
    // Seed one shop-A row in every tenant table (superuser insert).
    await db.exec(`
      INSERT INTO users (id, display_name) VALUES
        ('${USER_A}', 'Owner A'), ('${USER_B}', 'Owner B');
      INSERT INTO shops (id, name, slug, currency_code, created_by_user_id) VALUES
        ('${SHOP_A}', 'Shop A', 'shop-a', 'MMK', '${USER_A}'),
        ('${SHOP_B}', 'Shop B', 'shop-b', 'MMK', '${USER_B}');
      INSERT INTO shop_members (shop_id, user_id, role, status)
        VALUES ('${SHOP_A}', '${USER_A}', 'OWNER', 'active');
      INSERT INTO shop_settings (shop_id) VALUES ('${SHOP_A}');
      INSERT INTO products (id, name)
        VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Serum');
      INSERT INTO product_variants (id, product_id, name)
        VALUES ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
                'cccccccc-cccc-cccc-cccc-cccccccccccc', '50ml');
      INSERT INTO shop_products (id, shop_id, central_product_id, created_by_user_id)
        VALUES ('dddddddd-dddd-dddd-dddd-dddddddddddd', '${SHOP_A}',
                'cccccccc-cccc-cccc-cccc-cccccccccccc', '${USER_A}');
      INSERT INTO shop_product_variants
        (id, shop_id, shop_product_id, central_variant_id)
        VALUES ('ffffffff-ffff-ffff-ffff-ffffffffffff', '${SHOP_A}',
                'dddddddd-dddd-dddd-dddd-dddddddddddd',
                'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee');
      INSERT INTO product_prices
        (shop_id, shop_product_variant_id, amount_minor, currency_code, created_by_user_id)
        VALUES ('${SHOP_A}', 'ffffffff-ffff-ffff-ffff-ffffffffffff',
                100000, 'MMK', '${USER_A}');
      INSERT INTO price_history
        (shop_id, shop_product_variant_id, new_amount_minor, currency_code, changed_by_user_id)
        VALUES ('${SHOP_A}', 'ffffffff-ffff-ffff-ffff-ffffffffffff',
                100000, 'MMK', '${USER_A}');
      INSERT INTO inventory_balances
        (shop_id, shop_product_variant_id, quantity_on_hand)
        VALUES ('${SHOP_A}', 'ffffffff-ffff-ffff-ffff-ffffffffffff', 5);
      INSERT INTO inventory_movements
        (shop_id, shop_product_variant_id, movement_type, quantity_delta, created_by_user_id)
        VALUES ('${SHOP_A}', 'ffffffff-ffff-ffff-ffff-ffffffffffff',
                'opening', 5, '${USER_A}');
      INSERT INTO customers (id, shop_id, name)
        VALUES ('99999999-9999-9999-9999-999999999999', '${SHOP_A}', 'Cust');
      INSERT INTO customer_addresses (shop_id, customer_id, address_text)
        VALUES ('${SHOP_A}', '99999999-9999-9999-9999-999999999999', 'Yangon');
      INSERT INTO orders
        (id, shop_id, order_number, status, currency_code, subtotal_minor,
         discount_minor, total_minor, created_by_user_id)
        VALUES ('88888888-8888-8888-8888-888888888888', '${SHOP_A}',
                'ORD-SWEEP-1', 'confirmed', 'MMK', 100000, 0, 100000, '${USER_A}');
      INSERT INTO order_items
        (shop_id, order_id, shop_product_variant_id, product_name_snapshot,
         quantity, unit_price_minor, line_total_minor)
        VALUES ('${SHOP_A}', '88888888-8888-8888-8888-888888888888',
                'ffffffff-ffff-ffff-ffff-ffffffffffff', 'Serum', 1, 100000, 100000);
      INSERT INTO order_status_history
        (shop_id, order_id, to_status, changed_by_user_id)
        VALUES ('${SHOP_A}', '88888888-8888-8888-8888-888888888888',
                'confirmed', '${USER_A}');
      INSERT INTO payments
        (id, shop_id, payment_method, amount_minor, currency_code, recorded_by_user_id)
        VALUES ('77777777-7777-7777-7777-777777777777', '${SHOP_A}',
                'cash', 100000, 'MMK', '${USER_A}');
      INSERT INTO payment_allocations (shop_id, payment_id, order_id, amount_minor)
        VALUES ('${SHOP_A}', '77777777-7777-7777-7777-777777777777',
                '88888888-8888-8888-8888-888888888888', 100000);
      INSERT INTO refunds
        (shop_id, order_id, amount_minor, currency_code, refund_method,
         reason, recorded_by_user_id)
        VALUES ('${SHOP_A}', '88888888-8888-8888-8888-888888888888',
                10000, 'MMK', 'cash', 'damaged', '${USER_A}');
      INSERT INTO financial_categories (id, shop_id, name, direction)
        VALUES ('66666666-6666-6666-6666-666666666666', '${SHOP_A}',
                'Sales', 'income');
      INSERT INTO financial_transactions
        (shop_id, category_id, direction, amount_minor, currency_code, created_by_user_id)
        VALUES ('${SHOP_A}', '66666666-6666-6666-6666-666666666666',
                'income', 100000, 'MMK', '${USER_A}');
      INSERT INTO subscriptions
        (id, shop_id, plan_id, status, current_period_start, current_period_end)
        SELECT '55555555-5555-5555-5555-555555555555', '${SHOP_A}', id,
               'active', now(), now() + interval '1 month'
          FROM subscription_plans WHERE code = 'basic';
      INSERT INTO subscription_invoices
        (id, shop_id, subscription_id, invoice_number, amount_minor, currency_code)
        VALUES ('44444444-4444-4444-4444-444444444444', '${SHOP_A}',
                '55555555-5555-5555-5555-555555555555', 'INV-SWEEP-1',
                1500000, 'MMK');
      INSERT INTO subscription_payments
        (shop_id, subscription_invoice_id, amount_minor, currency_code,
         payment_method, recorded_by_user_id)
        VALUES ('${SHOP_A}', '44444444-4444-4444-4444-444444444444',
                1500000, 'MMK', 'kbzpay', '${USER_A}');
      INSERT INTO audit_logs (shop_id, actor_user_id, action, entity_type)
        VALUES ('${SHOP_A}', '${USER_A}', 'sweep.test', 'order');
      INSERT INTO shop_invites
        (shop_id, email, token_hash, invited_by_user_id, expires_at)
        VALUES ('${SHOP_A}', 'invitee@example.com', 'sweep-invite-hash',
                '${USER_A}', now() + interval '7 days');
      INSERT INTO shop_ai_settings (shop_id) VALUES ('${SHOP_A}');
      INSERT INTO promo_codes (shop_id, code, kind, percent)
        VALUES ('${SHOP_A}', 'SWEEP10', 'percent', 10);
      INSERT INTO loyalty_ledger (shop_id, customer_id, kind, delta)
        SELECT '${SHOP_A}', id, 'adjust', 5 FROM customers WHERE shop_id='${SHOP_A}' LIMIT 1;
      INSERT INTO shop_payment_methods (shop_id, method, is_enabled)
        VALUES ('${SHOP_A}', 'cod', true);
      INSERT INTO order_payment_claims (shop_id, order_id, method, status, currency_code)
        VALUES ('${SHOP_A}', '88888888-8888-8888-8888-888888888888', 'cod', 'pending_collection', 'MMK');
      INSERT INTO shop_product_images (shop_id, shop_product_id, url)
        VALUES ('${SHOP_A}', 'dddddddd-dddd-dddd-dddd-dddddddddddd',
                'https://example.com/sweep.jpg');
      INSERT INTO shop_channels (shop_id, channel, status)
        VALUES ('${SHOP_A}', 'telegram', 'enabled');
      INSERT INTO channel_identities (id, shop_id, channel, external_user_id)
        VALUES ('22222222-2222-4222-8222-222222222222', '${SHOP_A}', 'telegram', 'ext-sweep');
      INSERT INTO conversations (id, shop_id, channel, identity_id)
        VALUES ('33333333-3333-4333-8333-333333333333', '${SHOP_A}', 'telegram',
                '22222222-2222-4222-8222-222222222222');
      INSERT INTO messages (shop_id, conversation_id, channel, direction, sender_type, body)
        VALUES ('${SHOP_A}', '33333333-3333-4333-8333-333333333333',
                'telegram', 'inbound', 'customer', 'sweep');
      INSERT INTO communication_delivery_logs (shop_id, channel, kind)
        VALUES ('${SHOP_A}', 'telegram', 'generic');
    `);

    const { rows: tenantTables } = await db.query(
      `SELECT table_name FROM information_schema.columns
        WHERE table_schema = 'public' AND column_name = 'shop_id'
        ORDER BY table_name`,
    );
    // webhook_events carries a nullable shop_id but is
    // platform-scoped (platform-admin-only RLS, 0024): tenant
    // contexts must read 0 rows even for their own shop, so it is
    // excluded from the own-shop-seeded sweep and covered by
    // tests/communication-phase1.test.js instead.
    const tables = tenantTables.map((r) => r.table_name)
      .filter((t) => t !== 'webhook_events');
    // 22 tenant tables carry shop_id (shops itself uses id).
    expect(tables.length).toBeGreaterThanOrEqual(20);

    for (const table of tables) {
      const none = await asApp(db, {}, async (q) =>
        (await q(`SELECT count(*)::int AS n FROM ${table}`)).rows);
      expect(none[0].n, `${table} no-context`).toBe(0);
      const cross = await asApp(db, { shopId: SHOP_B, userId: USER_B }, async (q) =>
        (await q(`SELECT count(*)::int AS n FROM ${table} WHERE shop_id = $1`, [SHOP_A])).rows);
      expect(cross[0].n, `${table} cross-shop`).toBe(0);
      const own = await asApp(db, { shopId: SHOP_A, userId: USER_A }, async (q) =>
        (await q(`SELECT count(*)::int AS n FROM ${table} WHERE shop_id = $1`, [SHOP_A])).rows);
      expect(own[0].n, `${table} own-shop seeded`).toBeGreaterThanOrEqual(1);
    }
    await db.close();
  }, 60000);
});

describe('DB-09 index usability (EXPLAIN)', () => {
  it('key queries can use their indexes', async () => {
    const db = new PGlite();
    await applyMigrations(db, ALL_MIGRATIONS);
    await db.exec(`
      INSERT INTO users (id, display_name) VALUES ('${USER_A}', 'Owner A');
      INSERT INTO shops (id, name, slug, currency_code, created_by_user_id)
        VALUES ('${SHOP_A}', 'Shop A', 'shop-a', 'MMK', '${USER_A}');
      INSERT INTO categories (id, name, slug)
        VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Skincare', 'skincare');
      INSERT INTO products (category_id, name, status)
        SELECT 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'P' || g, 'active'
          FROM generate_series(1, 1000) g;
      INSERT INTO orders
        (shop_id, order_number, status, currency_code, subtotal_minor,
         discount_minor, total_minor, created_by_user_id, created_at)
        SELECT '${SHOP_A}', 'ORD-' || g, 'confirmed', 'MMK', 1000, 0, 1000,
               '${USER_A}', now() - (g || ' minutes')::interval
          FROM generate_series(1, 2000) g;
      INSERT INTO shop_products (id, shop_id, custom_name, created_by_user_id)
        VALUES ('dddddddd-dddd-dddd-dddd-dddddddddddd', '${SHOP_A}',
                'Balm', '${USER_A}');
      INSERT INTO shop_product_variants
        (id, shop_id, shop_product_id, custom_variant_name)
        VALUES ('ffffffff-ffff-ffff-ffff-ffffffffffff', '${SHOP_A}',
                'dddddddd-dddd-dddd-dddd-dddddddddddd', 'Small');
      INSERT INTO inventory_movements
        (shop_id, shop_product_variant_id, movement_type, quantity_delta,
         created_by_user_id, created_at)
        SELECT '${SHOP_A}', 'ffffffff-ffff-ffff-ffff-ffffffffffff',
               'purchase', 1, '${USER_A}', now() - (g || ' minutes')::interval
          FROM generate_series(1, 2000) g;
      ANALYZE orders;
      ANALYZE inventory_movements;
      ANALYZE products;
    `);
    // enable_seqscan=off proves the index is usable for the query
    // shape; on tiny local data the planner may still prefer seq
    // scan in production-sized tables this must be re-checked.
    await db.exec('SET enable_seqscan = off');
    const queries = [
      `SELECT * FROM orders WHERE shop_id = '${SHOP_A}'
         AND status = 'confirmed' ORDER BY created_at DESC LIMIT 20`,
      `SELECT * FROM inventory_movements
        WHERE shop_id = '${SHOP_A}'
          AND shop_product_variant_id = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
        ORDER BY created_at DESC LIMIT 20`,
      `SELECT * FROM products
        WHERE category_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
          AND status = 'active' LIMIT 20`,
    ];
    for (const sql of queries) {
      const { rows } = await db.query(`EXPLAIN ${sql}`);
      const plan = rows.map((r) => r['QUERY PLAN']).join('\n');
      expect(plan, sql).toMatch(/Index (Only )?Scan/);
    }
    await db.close();
  }, 60000);
});

describe('DB-09 migration manifest', () => {
  it('manifest doc matches current migration files and checksums', async () => {
    const entries = await migrationManifest();
    expect(entries.map((e) => e.file)).toEqual(ALL_MIGRATIONS);
    const doc = await readFile(
      new URL('../docs/MIGRATION-MANIFEST.md', import.meta.url),
      'utf8',
    );
    for (const entry of entries) {
      expect(doc).toContain(entry.file);
      expect(doc).toContain(entry.sha256);
    }
  });
});
