import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
  '0013_phase2a_storefront.sql', '0014_first_party_auth.sql',
  '0020_user_phone.sql', '0021_shop_branding.sql',
  '0022_competitor_features.sql',
  '0015_hardening.sql', '0016_members_platform.sql',
  '0017_catalog_images_visibility.sql',
  '0023_full_payment_cod.sql',
];

// 1x1 transparent PNG.
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

const R2_KEYS = [
  'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET', 'R2_PUBLIC_BASE_URL', 'R2_ENDPOINT',
];

let db;
let app;
let OWNER;
let OUTSIDER;
let shopId;
const savedEnv = {};

beforeAll(async () => {
  for (const key of R2_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  db = new PGlite();
  for (const file of MIGRATIONS) {
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  OWNER = (await seedUserSession(db, { email: 'o@x.com', displayName: 'O' })).headers;
  OUTSIDER = (await seedUserSession(db, { email: 'x@x.com', displayName: 'X' })).headers;
  app = createApp({ pool: pglitePool(db) });
  const shop = await request(app).post('/shops').set(OWNER)
    .send({ name: 'Brand Shop', slug: 'brand-shop', currencyCode: 'MMK' }).expect(201);
  shopId = shop.body.shop.id;
  expect(shop.body.shop.logo_url).toBeNull();
  expect(shop.body.shop.banner_url).toBeNull();
});

afterAll(() => {
  for (const key of R2_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  vi.unstubAllGlobals();
});

describe('shop logo/banner branding', () => {
  it('sets logo/banner by URL and exposes them owner + public side', async () => {
    const res = await request(app)
      .patch(`/shops/${shopId}/settings`).set(OWNER)
      .send({
        logoUrl: 'https://example.com/logo.png',
        bannerUrl: 'https://example.com/banner.jpg',
      }).expect(200);
    expect(res.body.shop.logo_url).toBe('https://example.com/logo.png');
    expect(res.body.shop.banner_url).toBe('https://example.com/banner.jpg');

    const mine = await request(app).get(`/shops/${shopId}`).set(OWNER).expect(200);
    expect(mine.body.shop.logo_url).toBe('https://example.com/logo.png');

    const list = await request(app).get('/shops').set(OWNER).expect(200);
    expect(list.body.shops[0].logo_url).toBe('https://example.com/logo.png');

    const pub = await request(app).get('/public/shops/brand-shop').expect(200);
    expect(pub.body.shop.logoUrl).toBe('https://example.com/logo.png');
    expect(pub.body.shop.bannerUrl).toBe('https://example.com/banner.jpg');
    expect(pub.body.shop.logo_object_key).toBeUndefined();
  });

  it('rejects non-http(s) URLs and outsider access', async () => {
    await request(app).patch(`/shops/${shopId}/settings`).set(OWNER)
      .send({ logoUrl: 'javascript:alert(1)' }).expect(400);
    await request(app).patch(`/shops/${shopId}/settings`).set(OUTSIDER)
      .send({ logoUrl: 'https://example.com/x.png' }).expect(404);
    await request(app).post(`/shops/${shopId}/branding/logo/upload`).set(OUTSIDER)
      .send({ contentType: 'image/png', dataBase64: PNG_1X1 }).expect(404);
    await request(app).delete(`/shops/${shopId}/branding/logo`).set(OUTSIDER)
      .expect(404);
  });

  it('upload without R2 configured is 503; invalid image is 400 first', async () => {
    await request(app).post(`/shops/${shopId}/branding/logo/upload`).set(OWNER)
      .send({ contentType: 'image/png', dataBase64: PNG_1X1 }).expect(503);
    await request(app).post(`/shops/${shopId}/branding/logo/upload`).set(OWNER)
      .send({ contentType: 'image/png', dataBase64: Buffer.from('nope').toString('base64') })
      .expect(400);
    await request(app).post(`/shops/${shopId}/branding/cover/upload`).set(OWNER)
      .send({ contentType: 'image/png', dataBase64: PNG_1X1 }).expect(404);
  });

  it('uploads logo to R2, replaces it (old object deleted), then clears', async () => {
    Object.assign(process.env, {
      R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'key',
      R2_SECRET_ACCESS_KEY: 'secret', R2_BUCKET: 'imgs',
      R2_PUBLIC_BASE_URL: 'https://pub.example.com',
    });
    const calls = [];
    vi.stubGlobal('fetch', async (url, opts) => {
      calls.push({ url: String(url), method: opts.method });
      return { ok: true, status: 200 };
    });
    try {
      const up = await request(app)
        .post(`/shops/${shopId}/branding/logo/upload`).set(OWNER)
        .send({ contentType: 'image/png', dataBase64: PNG_1X1 }).expect(200);
      expect(up.body.branding.kind).toBe('logo');
      expect(up.body.branding.url).toMatch(
        new RegExp(`^https://pub\\.example\\.com/shops/${shopId}/branding/logo-.+\\.png$`),
      );
      expect(calls[0].method).toBe('PUT');

      const pub = await request(app).get('/public/shops/brand-shop').expect(200);
      expect(pub.body.shop.logoUrl).toBe(up.body.branding.url);

      // Replace: previous object must be DELETEd from R2.
      const up2 = await request(app)
        .post(`/shops/${shopId}/branding/logo/upload`).set(OWNER)
        .send({ contentType: 'image/png', dataBase64: PNG_1X1 }).expect(200);
      expect(up2.body.branding.url).not.toBe(up.body.branding.url);
      expect(calls.some((c) => c.method === 'DELETE')).toBe(true);

      // Clear via DELETE: back to initial-letter fallback (null).
      const cleared = await request(app)
        .delete(`/shops/${shopId}/branding/logo`).set(OWNER).expect(200);
      expect(cleared.body.branding.url).toBeNull();
      const mine = await request(app).get(`/shops/${shopId}`).set(OWNER).expect(200);
      expect(mine.body.shop.logo_url).toBeNull();
      // Banner (URL-set) untouched.
      expect(mine.body.shop.banner_url).toBe('https://example.com/banner.jpg');

      // Clear banner via settings null.
      const res = await request(app)
        .patch(`/shops/${shopId}/settings`).set(OWNER)
        .send({ bannerUrl: null }).expect(200);
      expect(res.body.shop.banner_url).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      for (const key of R2_KEYS) delete process.env[key];
    }
  });
});
