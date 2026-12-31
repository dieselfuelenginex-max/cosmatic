import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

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
  '0018_mfa_lockout_recovery.sql',
  '0024_communication_core.sql',
];

// Fixed fixture IDs
const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';
const USER_C = '33333333-3333-3333-3333-333333333333';
const SHOP_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SHOP_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const PRODUCT_1 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

let db;

/**
 * Run fn as cosmatic_app inside a transaction with transaction-local
 * RLS context, then roll back. Mirrors src/db/tenant-context.js.
 */
async function asApp(context, fn) {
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
    return await fn((sql, params) => db.query(sql, params));
  } finally {
    await db.exec('ROLLBACK');
  }
}

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql);
  }

  // Fixtures inserted as the migration/superuser role (bypasses RLS).
  await db.exec(`
    INSERT INTO users (id, display_name) VALUES
      ('${USER_A}', 'Owner A'), ('${USER_B}', 'Owner B'), ('${USER_C}', 'Manager C');
    INSERT INTO user_identities (user_id, provider, provider_uid) VALUES
      ('${USER_A}', 'firebase', 'uid-a');
    INSERT INTO shops (id, name, slug, currency_code, created_by_user_id) VALUES
      ('${SHOP_A}', 'Shop A', 'shop-a', 'MMK', '${USER_A}'),
      ('${SHOP_B}', 'Shop B', 'shop-b', 'MMK', '${USER_B}');
    INSERT INTO shop_members (shop_id, user_id, role, status, joined_at) VALUES
      ('${SHOP_A}', '${USER_A}', 'OWNER', 'active', now()),
      ('${SHOP_A}', '${USER_C}', 'MANAGER', 'active', now()),
      ('${SHOP_B}', '${USER_B}', 'OWNER', 'active', now());
    INSERT INTO shop_settings (shop_id, settings) VALUES
      ('${SHOP_A}', '{"theme":"a"}'::jsonb),
      ('${SHOP_B}', '{"theme":"b"}'::jsonb);
    INSERT INTO products (id, name, name_my) VALUES
      ('${PRODUCT_1}', 'Test Serum', 'စမ်းသပ်');
  `);
});

describe('DB-01 foundation', () => {
  it('migrations apply cleanly and create exactly the tables incl. 0024 communication core', async () => {
    const { rows } = await db.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'audit_logs',
      'auth_tokens',
      'brands',
      'categories',
      'channel_identities',
      'communication_delivery_logs',
      'conversations',
      'currencies',
      'customer_addresses',
      'customers',
      'financial_categories',
      'financial_transactions',
      'idempotency_keys',
      'ingredients',
      'inventory_balances',
      'inventory_movements',
      'loyalty_ledger',
      'messages',
      'order_items',
      'order_payment_claims',
      'order_status_history',
      'orders',
      'payment_allocations',
      'payments',
      'platform_admin_mfa_recovery_codes',
      'platform_admins',
      'price_history',
      'product_images',
      'product_ingredients',
      'product_prices',
      'product_variants',
      'products',
      'promo_codes',
      'rate_limit_buckets',
      'refunds',
      'shop_ai_settings',
      'shop_channels',
      'shop_invites',
      'shop_members',
      'shop_payment_methods',
      'shop_product_images',
      'shop_product_variants',
      'shop_products',
      'shop_settings',
      'shops',
      'subscription_invoices',
      'subscription_payments',
      'subscription_plans',
      'subscriptions',
      'system_events',
      'user_identities',
      'user_sessions',
      'users',
      'webhook_events',
    ]);
  });

  it('seed currencies exist, MMK exponent is 2, JPY exponent is 0', async () => {
    const { rows } = await db.query(
      'SELECT code, minor_unit_exponent FROM currencies ORDER BY code',
    );
    expect(rows).toEqual([
      { code: 'JPY', minor_unit_exponent: 0 },
      { code: 'MMK', minor_unit_exponent: 2 },
      { code: 'SGD', minor_unit_exponent: 2 },
      { code: 'THB', minor_unit_exponent: 2 },
      { code: 'USD', minor_unit_exponent: 2 },
    ]);
  });

  it('currency seed is idempotent', async () => {
    await db.exec(
      `INSERT INTO currencies (code, name, minor_unit_exponent)
       VALUES ('MMK', 'Myanmar Kyat', 2) ON CONFLICT (code) DO NOTHING`,
    );
    const { rows } = await db.query(
      "SELECT count(*)::int AS n FROM currencies WHERE code = 'MMK'",
    );
    expect(rows[0].n).toBe(1);
  });

  it('roles exist without BYPASSRLS', async () => {
    const { rows } = await db.query(
      `SELECT rolname, rolbypassrls FROM pg_roles
       WHERE rolname LIKE 'cosmatic_%' ORDER BY rolname`,
    );
    expect(rows).toEqual([
      { rolname: 'cosmatic_app', rolbypassrls: false },
      { rolname: 'cosmatic_migrator', rolbypassrls: false },
      { rolname: 'cosmatic_readonly', rolbypassrls: false },
    ]);
  });
});

describe('DB-02 tenant isolation (RLS as cosmatic_app)', () => {
  it('shop A context reads only shop A members and settings', async () => {
    await asApp({ shopId: SHOP_A, userId: USER_A }, async (q) => {
      const members = await q('SELECT shop_id FROM shop_members');
      expect(members.rows).toHaveLength(2);
      expect(members.rows.every((r) => r.shop_id === SHOP_A)).toBe(true);

      const settings = await q('SELECT shop_id FROM shop_settings');
      expect(settings.rows).toEqual([{ shop_id: SHOP_A }]);

      const shops = await q('SELECT id FROM shops');
      expect(shops.rows).toEqual([{ id: SHOP_A }]);
    });
  });

  it('shop A context cannot read shop B rows even when filtering for them', async () => {
    await asApp({ shopId: SHOP_A, userId: USER_A }, async (q) => {
      const members = await q('SELECT * FROM shop_members WHERE shop_id = $1', [SHOP_B]);
      expect(members.rows).toHaveLength(0);
      const settings = await q('SELECT * FROM shop_settings WHERE shop_id = $1', [SHOP_B]);
      expect(settings.rows).toHaveLength(0);
    });
  });

  it('no context reads 0 tenant rows (fail-closed)', async () => {
    await asApp({}, async (q) => {
      for (const table of ['shops', 'shop_members', 'shop_settings', 'users']) {
        const { rows } = await q(`SELECT * FROM ${table}`);
        expect(rows, table).toHaveLength(0);
      }
    });
  });

  it('shop A context cannot insert a member into shop B', async () => {
    await expect(
      asApp({ shopId: SHOP_A, userId: USER_A }, async (q) => {
        await q(
          `INSERT INTO shop_members (shop_id, user_id, role)
           VALUES ($1, $2, 'MANAGER')`,
          [SHOP_B, USER_C],
        );
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('SELF policy: user context reads only own user row', async () => {
    await asApp({ userId: USER_B }, async (q) => {
      const { rows } = await q('SELECT id FROM users');
      expect(rows).toEqual([{ id: USER_B }]);
    });
  });

  it('PLATFORM tables are invisible without platform context', async () => {
    await asApp({ shopId: SHOP_A, userId: USER_A }, async (q) => {
      expect((await q('SELECT * FROM user_identities')).rows).toHaveLength(0);
      expect((await q('SELECT * FROM platform_admins')).rows).toHaveLength(0);
    });
    await asApp({ isPlatformAdmin: true }, async (q) => {
      expect((await q('SELECT * FROM user_identities')).rows).toHaveLength(1);
    });
  });
});

describe('DB-02 constraints', () => {
  it('partial unique enforces exactly one active OWNER per shop', async () => {
    await expect(
      db.exec(
        `INSERT INTO shop_members (shop_id, user_id, role, status)
         VALUES ('${SHOP_A}', '${USER_B}', 'OWNER', 'active')`,
      ),
    ).rejects.toThrow(/shop_members_one_active_owner/);
  });

  it('a removed OWNER does not block a new active OWNER', async () => {
    await db.exec('BEGIN');
    try {
      await db.exec(
        `UPDATE shop_members SET status = 'removed'
         WHERE shop_id = '${SHOP_A}' AND role = 'OWNER'`,
      );
      await db.exec(
        `INSERT INTO shop_members (shop_id, user_id, role, status)
         VALUES ('${SHOP_A}', '${USER_B}', 'OWNER', 'active')`,
      );
    } finally {
      await db.exec('ROLLBACK');
    }
  });

  it('user_identities (provider, provider_uid) is unique', async () => {
    await expect(
      db.exec(
        `INSERT INTO user_identities (user_id, provider, provider_uid)
         VALUES ('${USER_B}', 'firebase', 'uid-a')`,
      ),
    ).rejects.toThrow(/user_identities_provider_uid_unique/);
  });

  it('status/role CHECK constraints reject invalid values', async () => {
    await expect(
      db.exec(
        `INSERT INTO shop_members (shop_id, user_id, role)
         VALUES ('${SHOP_B}', '${USER_C}', 'ADMIN')`,
      ),
    ).rejects.toThrow(/shop_members_role_check/);
  });
});

describe('DB-03 central catalog (GLOBAL_READ)', () => {
  it('app role can read catalog and currencies without platform context', async () => {
    await asApp({ shopId: SHOP_A, userId: USER_A }, async (q) => {
      expect((await q('SELECT id FROM products')).rows).toHaveLength(1);
      expect((await q('SELECT code FROM currencies')).rows).toHaveLength(5);
    });
  });

  it('app role cannot write catalog without platform context', async () => {
    await expect(
      asApp({ shopId: SHOP_A, userId: USER_A }, async (q) => {
        await q("INSERT INTO brands (name, slug) VALUES ('Nope', 'nope')");
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('platform context can write catalog', async () => {
    await asApp({ isPlatformAdmin: true }, async (q) => {
      const { rows } = await q(
        "INSERT INTO brands (name, name_my, slug) VALUES ('Acme', 'အက်မီ', 'acme') RETURNING slug",
      );
      expect(rows).toEqual([{ slug: 'acme' }]);
    });
  });

  it('SKU and barcode partial uniques reject duplicates but allow NULLs', async () => {
    await db.exec(`
      INSERT INTO product_variants (product_id, name, sku, barcode)
        VALUES ('${PRODUCT_1}', '50ml', 'SKU-1', '8850001');
      INSERT INTO product_variants (product_id, name) VALUES ('${PRODUCT_1}', '100ml');
      INSERT INTO product_variants (product_id, name) VALUES ('${PRODUCT_1}', '200ml');
    `);
    await expect(
      db.exec(
        `INSERT INTO product_variants (product_id, name, sku)
         VALUES ('${PRODUCT_1}', 'dup', 'SKU-1')`,
      ),
    ).rejects.toThrow(/product_variants_sku_unique/);
    await expect(
      db.exec(
        `INSERT INTO product_variants (product_id, name, barcode)
         VALUES ('${PRODUCT_1}', 'dup', '8850001')`,
      ),
    ).rejects.toThrow(/product_variants_barcode_unique/);
  });

  it('category slug is unique per parent including root', async () => {
    await db.exec("INSERT INTO categories (name, slug) VALUES ('Skincare', 'skincare')");
    await expect(
      db.exec("INSERT INTO categories (name, slug) VALUES ('Skin Care 2', 'skincare')"),
    ).rejects.toThrow(/categories_parent_slug_unique/);
  });

  it('only one primary image per product', async () => {
    await db.exec(
      `INSERT INTO product_images (product_id, object_key, is_primary)
       VALUES ('${PRODUCT_1}', 'products/1/main.jpg', true)`,
    );
    await expect(
      db.exec(
        `INSERT INTO product_images (product_id, object_key, is_primary)
         VALUES ('${PRODUCT_1}', 'products/1/other.jpg', true)`,
      ),
    ).rejects.toThrow(/product_images_one_primary/);
  });

  it('image variant must belong to the same product (composite FK)', async () => {
    const other = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    await db.exec(`INSERT INTO products (id, name) VALUES ('${other}', 'Other')`);
    const { rows } = await db.query(
      'SELECT id FROM product_variants WHERE product_id = $1 LIMIT 1',
      [PRODUCT_1],
    );
    await expect(
      db.query(
        `INSERT INTO product_images (product_id, product_variant_id, object_key)
         VALUES ($1, $2, 'products/other/x.jpg')`,
        [other, rows[0].id],
      ),
    ).rejects.toThrow(/product_images_variant_fk/);
  });
});
