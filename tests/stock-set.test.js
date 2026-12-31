import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pglitePool, seedUserSession } from './helpers/auth.js';

const MIGRATIONS = [
  '0001_db01_foundation.sql', '0002_db02_auth_tenancy.sql',
  '0003_db03_central_catalog.sql', '0004_rls_grants.sql',
  '0005_db04_shop_catalog_pricing.sql', '0006_db05_inventory.sql',
  '0007_db06_customers_orders_payments.sql', '0008_rls_grants_slice2.sql',
  '0009_db07_finance_subscription.sql', '0010_db08_audit_ops.sql',
  '0011_rls_grants_slice3.sql', '0012_product_metadata.sql',
  '0013_phase2a_storefront.sql', '0014_first_party_auth.sql', '0020_user_phone.sql', '0021_shop_branding.sql',
  '0022_competitor_features.sql',
  '0015_hardening.sql', '0016_members_platform.sql',
  '0017_catalog_images_visibility.sql',
  '0023_full_payment_cod.sql',
];

let db;
let app;
let OWNER;
let OUTSIDER;
let shopId;
let variantId;

beforeAll(async () => {
  db = new PGlite();
  for (const file of MIGRATIONS) {
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  OWNER = (await seedUserSession(db, { email: 'o@x.com', displayName: 'O' })).headers;
  OUTSIDER = (await seedUserSession(db, { email: 'x@x.com', displayName: 'X' })).headers;
  app = createApp({ pool: pglitePool(db) });
  const shop = await request(app).post('/shops').set(OWNER)
    .send({ name: 'Stock Shop', slug: 'stock-shop', currencyCode: 'MMK' }).expect(201);
  shopId = shop.body.shop.id;
  const product = await request(app).post(`/shops/${shopId}/products`).set(OWNER)
    .send({
      customName: 'Counted Serum', category: 'serum',
      variants: [{ customVariantName: '30ml', priceMinor: 1000000, stockQuantity: 7 }],
    }).expect(201);
  variantId = product.body.variants[0].id;
});

describe('exact stock setting', () => {
  it('sets stock to the exact typed quantity via an adjustment movement', async () => {
    const res = await request(app)
      .post(`/shops/${shopId}/variants/${variantId}/stock`)
      .set(OWNER).send({ quantity: 50 }).expect(200);
    expect(res.body).toMatchObject({
      quantityOnHand: 50, previousQuantity: 7, quantityDelta: 43,
    });
    const qty = await request(app)
      .get(`/shops/${shopId}/variants/${variantId}/quantity`).set(OWNER).expect(200);
    expect(qty.body.quantityOnHand).toBe(50);
    const { rows } = await db.query(
      `SELECT movement_type, quantity_delta::int AS d, reason
         FROM inventory_movements WHERE shop_product_variant_id = $1
        ORDER BY created_at DESC LIMIT 1`, [variantId]);
    expect(rows[0]).toMatchObject({ movement_type: 'adjustment', d: 43 });
    expect(rows[0].reason).toBeTruthy();
  });

  it('can set down to zero; unchanged set writes no movement', async () => {
    const down = await request(app)
      .post(`/shops/${shopId}/variants/${variantId}/stock`)
      .set(OWNER).send({ quantity: 0 }).expect(200);
    expect(down.body).toMatchObject({ quantityOnHand: 0, quantityDelta: -50 });
    const before = await db.query(
      `SELECT count(*)::int AS n FROM inventory_movements
        WHERE shop_product_variant_id = $1`, [variantId]);
    const same = await request(app)
      .post(`/shops/${shopId}/variants/${variantId}/stock`)
      .set(OWNER).send({ quantity: 0 }).expect(200);
    expect(same.body).toMatchObject({ quantityOnHand: 0, quantityDelta: 0, movementId: null });
    const after = await db.query(
      `SELECT count(*)::int AS n FROM inventory_movements
        WHERE shop_product_variant_id = $1`, [variantId]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it('rejects negative / fractional quantities and cross-tenant access', async () => {
    await request(app).post(`/shops/${shopId}/variants/${variantId}/stock`)
      .set(OWNER).send({ quantity: -1 }).expect(400);
    await request(app).post(`/shops/${shopId}/variants/${variantId}/stock`)
      .set(OWNER).send({ quantity: 1.5 }).expect(400);
    await request(app).post(`/shops/${shopId}/variants/${variantId}/stock`)
      .set(OUTSIDER).send({ quantity: 10 }).expect(404);
  });
});
