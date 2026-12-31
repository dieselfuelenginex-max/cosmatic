import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pglitePool, seedUserSession } from './helpers/auth.js';

const MIGRATIONS = [
  '0001_db01_foundation.sql','0002_db02_auth_tenancy.sql','0003_db03_central_catalog.sql',
  '0004_rls_grants.sql','0005_db04_shop_catalog_pricing.sql','0006_db05_inventory.sql',
  '0007_db06_customers_orders_payments.sql','0008_rls_grants_slice2.sql',
  '0009_db07_finance_subscription.sql','0010_db08_audit_ops.sql','0011_rls_grants_slice3.sql',
  '0012_product_metadata.sql','0013_phase2a_storefront.sql','0014_first_party_auth.sql',
  '0020_user_phone.sql','0021_shop_branding.sql','0015_hardening.sql',
  '0016_members_platform.sql','0017_catalog_images_visibility.sql',
  '0023_full_payment_cod.sql',
  '0022_competitor_features.sql',
];
let db, app, OWNER, shopId, variantId, expiredVariantId;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

beforeAll(async () => {
  db = new PGlite();
  for (const f of MIGRATIONS) await db.exec(await readFile(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  OWNER = (await seedUserSession(db, { email: 'o@x.com', displayName: 'O' })).headers;
  app = createApp({ pool: pglitePool(db) });
  const shop = await request(app).post('/shops').set(OWNER)
    .send({ name: 'Moon', slug: 'moon', currencyCode: 'MMK' }).expect(201);
  shopId = shop.body.shop.id;
  await request(app).put(`/shops/${shopId}/payment-methods`).set(OWNER)
    .send({ paymentMethods: [{ method: 'cod', enabled: true },
      { method: 'kbzpay', enabled: true, accountHolderName: 'Test', accountNumber: '09123456789' },
      { method: 'wavepay', enabled: true, accountHolderName: 'Test', accountNumber: '09123456789' }] }).expect(200);
  const p = await request(app).post(`/shops/${shopId}/products`).set(OWNER).send({
    customName: 'Serum', variants: [{ customVariantName: '30ml', sku: 'S1',
      priceMinor: 2000000, stockQuantity: 10, expiryDate: day(5), barcode: '8851234567890' }],
  }).expect(201);
  variantId = p.body.variants[0].id;
  const p2 = await request(app).post(`/shops/${shopId}/products`).set(OWNER).send({
    customName: 'Old Cream', variants: [{ customVariantName: '50ml',
      priceMinor: 1000000, stockQuantity: 5, expiryDate: day(-1), barcode: '8850000000001' }],
  }).expect(201);
  expiredVariantId = p2.body.variants[0].id;
});

describe('competitor features', () => {
  it('expiry alerts + expired hidden from storefront + checkout rejected', async () => {
    const alerts = await request(app).get(`/shops/${shopId}/expiry-alerts`).set(OWNER).expect(200);
    expect(alerts.body.alerts.map((a) => a.state).sort()).toEqual(['critical', 'expired']);
    const pub = await request(app).get('/public/shops/moon').expect(200);
    expect(pub.body.products.map((x) => x.name)).toEqual(['Serum']);
    await request(app).post('/public/shops/moon/orders').send({
      customerName: 'A', customerPhone: '0912345678', shippingAddress: 'Ygn',
      paymentMethod: 'cod', items: [{ variantId: expiredVariantId, quantity: 1 }],
    }).expect(400);
  });

  it('barcode duplicate rejected per shop', async () => {
    await request(app).patch(`/shops/${shopId}/variants/${expiredVariantId}/meta`)
      .set(OWNER).send({ barcode: '8851234567890' }).expect(409);
  });

  it('promo + loyalty checkout, earn on complete, marketplace', async () => {
    await request(app).post(`/shops/${shopId}/promo-codes`).set(OWNER)
      .send({ code: 'SAVE10', kind: 'percent', percent: 10, usageLimit: 1 }).expect(201);
    // seed loyalty customer
    await db.query(`INSERT INTO customers (shop_id, name, phone, loyalty_points)
                    VALUES ($1,'A','0912345678',100)`, [shopId]);
    const preview = await request(app).post('/public/shops/moon/promo-preview')
      .send({ code: 'SAVE10', subtotalMinor: 2000000, customerPhone: '0912345678' }).expect(200);
    expect(preview.body.promo.discountMinor).toBe(200000);
    expect(preview.body.loyaltyPoints).toBeNull(); // audit M-1: no balance disclosure by phone

    const order = await request(app).post('/public/shops/moon/orders').send({
      customerName: 'A', customerPhone: '0912345678', shippingAddress: 'Ygn',
      paymentMethod: 'cod', promoCode: 'SAVE10', loyaltyPointsRedeem: 100,
      items: [{ variantId, quantity: 1 }],
    }).expect(201);
    // subtotal 2,000,000; promo 200,000; loyalty cap 20% of 1,800,000=360,000 -> 100pts=100,000
    expect(order.body.order.discountMinor).toBe(300000);
    expect(order.body.order.totalMinor).toBe(1700000);
    expect(order.body.order.loyaltyPointsRedeemed).toBe(100);

    // usage limit exhausted
    await request(app).post('/public/shops/moon/orders').send({
      customerName: 'B', customerPhone: '0999999999', shippingAddress: 'Ygn',
      paymentMethod: 'cod', promoCode: 'SAVE10',
      items: [{ variantId, quantity: 1 }],
    }).expect(400);

    // complete -> earn floor(1,700,000/100,000)=17
    await request(app).patch(`/shops/${shopId}/orders/${order.body.order.orderId}/status`)
      .set(OWNER).send({ status: 'completed' }).expect(200);
    const cust = await request(app).get(`/shops/${shopId}/customers`).set(OWNER).expect(200);
    expect(cust.body.customers.find((c) => c.phone === '0912345678').loyalty_points).toBe(17);

    const market = await request(app).get('/public/marketplace?search=moon').expect(200);
    expect(market.body.shops[0].slug).toBe('moon');
    expect(market.body.shops[0].productCount).toBe(2);
  });
});
