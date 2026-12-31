import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import * as schema from '../src/db/schema/index.js';
import { getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';

describe('app skeleton', () => {
  let server;
  let base;

  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(() => server.close());

  it('GET /health returns ok', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  it('unknown route returns 404 json', async () => {
    const res = await fetch(`${base}/nope`);
    expect(res.status).toBe(404);
  });
});

describe('env validation', () => {
  it('applies defaults', () => {
    const env = loadEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
  });

  it('rejects invalid PORT', () => {
    expect(() => loadEnv({ PORT: 'not-a-port' })).toThrow(/Invalid environment/);
  });
});

describe('drizzle schema', () => {
  it('exports exactly the tables incl. 0024 communication core', () => {
    const tables = Object.values(schema)
      .filter((v) => is(v, PgTable))
      .map((t) => getTableName(t))
      .sort();
    expect(tables).toEqual([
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
});
