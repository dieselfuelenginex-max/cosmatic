import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AuthError } from '../src/auth/verifier.js';
import {
  parseAssistantQuery, parseBudgetMinor, buildAssistantReply,
} from '../src/services/assistant.js';
import { DEMO_PRODUCTS } from '../src/services/demo-seed.js';

const MIGRATIONS = [
  '0001_db01_foundation.sql', '0002_db02_auth_tenancy.sql',
  '0003_db03_central_catalog.sql', '0004_rls_grants.sql',
  '0005_db04_shop_catalog_pricing.sql', '0006_db05_inventory.sql',
  '0007_db06_customers_orders_payments.sql', '0008_rls_grants_slice2.sql',
  '0009_db07_finance_subscription.sql', '0010_db08_audit_ops.sql',
  '0011_rls_grants_slice3.sql', '0012_product_metadata.sql',
];

function pglitePool(db) {
  let chain = Promise.resolve();
  return {
    connect() {
      let release;
      const acquired = new Promise((resolve) => { release = resolve; });
      const wait = chain;
      chain = chain.then(() => acquired);
      return wait.then(() => ({
        async query(sql, params) {
          const result = await db.query(sql, params);
          if (/^\s*BEGIN/i.test(sql)) await db.exec('SET LOCAL ROLE cosmatic_app');
          return result;
        },
        release: () => release(),
      }));
    },
  };
}

const fakeVerifier = {
  async verifyIdToken(token) {
    if (token === 'owner-token') return { uid: 'fb-owner', email: 'o@x.com', name: 'O' };
    if (token === 'outsider-token') return { uid: 'fb-out', email: 'x@x.com', name: 'X' };
    throw new AuthError('UNAUTHORIZED', 'invalid');
  },
};
const OWNER = { Authorization: 'Bearer owner-token' };
const OUTSIDER = { Authorization: 'Bearer outsider-token' };

let app;
let shopId;

beforeAll(async () => {
  const db = new PGlite();
  for (const file of MIGRATIONS) {
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  app = createApp({ pool: pglitePool(db), verifier: fakeVerifier });
  const res = await request(app).post('/shops').set(OWNER)
    .send({ name: 'Demo Shop', slug: 'demo-shop', currencyCode: 'MMK' }).expect(201);
  shopId = res.body.shop.id;
});

describe('assistant parsing (pure)', () => {
  it('parses Burmese skin type, concern, category', () => {
    const q = parseAssistantQuery('အဆီပြန်အသားအရေအတွက် ဝက်ခြံသက်သာတဲ့ စီရမ်');
    expect(q.skinTypes).toContain('oily');
    expect(q.concerns).toContain('acne');
    expect(q.categories).toContain('serum');
  });
  it('parses budgets: သောင်း / သိန်း / plain ကျပ် / Burmese digits', () => {
    expect(parseBudgetMinor('၃ သောင်းအောက်')).toBe(30000 * 100);
    expect(parseBudgetMinor('1 သိန်းအထိ')).toBe(100000 * 100);
    expect(parseBudgetMinor('25000 ကျပ်အောက်')).toBe(25000 * 100);
    expect(parseBudgetMinor('နေကာခရင်မ်')).toBeNull();
  });
  it('never recommends out-of-stock or over-budget items', () => {
    const products = [
      { id: '1', name: 'A Serum', category: 'serum', skinTypes: ['oily'],
        targetConcerns: ['acne'], keyIngredients: [], priceMinor: 2000000, stock: 5, imageUrl: null },
      { id: '2', name: 'B Serum', category: 'serum', skinTypes: ['oily'],
        targetConcerns: ['acne'], keyIngredients: [], priceMinor: 9000000, stock: 5, imageUrl: null },
      { id: '3', name: 'C Serum', category: 'serum', skinTypes: ['oily'],
        targetConcerns: ['acne'], keyIngredients: [], priceMinor: 1500000, stock: 0, imageUrl: null },
    ];
    const { reply, products: recs } = buildAssistantReply(
      'အဆီပြန် ဝက်ခြံအတွက် စီရမ် ၃ သောင်းအောက်', products);
    expect(recs.map((p) => p.id)).toEqual(['1']);
    expect(reply).toContain('A Serum');
    expect(reply).toContain('20,000 MMK');
    expect(reply).toContain('stock ကုန်'); // C mentioned as out of stock
    expect(reply).toContain('patch test');
  });
});

describe('demo seed + metadata + assistant API', () => {
  it('seeds 12 demo products, idempotent on re-run', async () => {
    const first = await request(app).post(`/shops/${shopId}/demo-seed`)
      .set(OWNER).send({}).expect(201);
    expect(first.body).toMatchObject({ inserted: 12, skipped: 0, total: 12 });
    const second = await request(app).post(`/shops/${shopId}/demo-seed`)
      .set(OWNER).send({}).expect(201);
    expect(second.body).toMatchObject({ inserted: 0, skipped: 12 });

    const list = await request(app).get(`/shops/${shopId}/products?limit=100`)
      .set(OWNER).expect(200);
    expect(list.body.products).toHaveLength(12);
    const oos = list.body.products.filter((p) => p.stockQuantity === 0);
    expect(oos).toHaveLength(1);
    const serum = list.body.products.find((p) => p.category === 'serum');
    expect(serum.image_url).toMatch(/^https:\/\/images\.unsplash\.com\//);
    expect(serum.skin_types.length).toBeGreaterThan(0);
    expect(serum.priceMinor).toBeGreaterThan(0);
    expect(DEMO_PRODUCTS).toHaveLength(12);
  });

  it('non-member cannot seed or use assistant (404)', async () => {
    await request(app).post(`/shops/${shopId}/demo-seed`).set(OUTSIDER).send({}).expect(404);
    await request(app).post(`/shops/${shopId}/assistant`).set(OUTSIDER)
      .send({ message: 'စီရမ်' }).expect(404);
  });

  it('assistant recommends from seeded DB within budget, in Burmese', async () => {
    const res = await request(app).post(`/shops/${shopId}/assistant`).set(OWNER)
      .send({ message: 'ဝက်ခြံအတွက် ၃ သောင်းအောက်' }).expect(200);
    expect(res.body.products.length).toBeGreaterThan(0);
    for (const p of res.body.products) {
      expect(p.priceMinor).toBeLessThanOrEqual(30000 * 100);
      expect(p.stock).toBeGreaterThan(0);
      expect(res.body.reply).toContain(p.name);
    }
    expect(res.body.reply).toContain('patch test');
  });

  it('assistant asks clarifying question with no criteria', async () => {
    const res = await request(app).post(`/shops/${shopId}/assistant`).set(OWNER)
      .send({ message: 'မင်္ဂလာပါ' }).expect(200);
    expect(res.body.products).toEqual([]);
    expect(res.body.reply).toContain('အသားအရေ');
  });

  it('custom product create with metadata + price + stock is atomic', async () => {
    const res = await request(app).post(`/shops/${shopId}/products`).set(OWNER)
      .send({
        customName: 'Test Toner',
        category: 'other',
        imageUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03',
        skinTypes: ['sensitive'],
        targetConcerns: ['sensitivity'],
        keyIngredients: ['centella'],
        howToUse: 'ဂွမ်းဖြင့် သုတ်ပါ',
        variants: [{ customVariantName: '100ml', priceMinor: 1200000, stockQuantity: 7 }],
      }).expect(201);
    expect(res.body.product.category).toBe('other');
    expect(res.body.variants[0].priceMinor).toBe(1200000);
    expect(res.body.variants[0].quantityOnHand).toBe(7);

    const list = await request(app).get(`/shops/${shopId}/products?limit=100`)
      .set(OWNER).expect(200);
    const toner = list.body.products.find((p) => p.custom_name === 'Test Toner');
    expect(toner.key_ingredients).toEqual(['centella']);
    expect(toner.priceMinor).toBe(1200000);
    expect(toner.stockQuantity).toBe(7);
  });

  it('rejects invalid category / image URL', async () => {
    await request(app).post(`/shops/${shopId}/products`).set(OWNER)
      .send({ customName: 'X', category: 'food',
        variants: [{ customVariantName: '1' }] }).expect(400);
    await request(app).post(`/shops/${shopId}/products`).set(OWNER)
      .send({ customName: 'X', imageUrl: 'not-a-url',
        variants: [{ customVariantName: '1' }] }).expect(400);
  });
});
