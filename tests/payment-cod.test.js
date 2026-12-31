import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { applyMigrations, ALL_MIGRATIONS, pglitePool, seedUserSession } from './helpers/auth.js';

const SLIP = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const SLIP2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
let db, app, OWNER, MANAGER, OTHER, shopId, variantId, otherShopId;
const TOTAL = 1000000; // 10,000 MMK

async function enableMethods(id, headers, methods) {
  return request(app).put(`/shops/${id}/payment-methods`).set(headers)
    .send({ paymentMethods: methods }).expect(200);
}
const codOn = { method: 'cod', enabled: true, displayOrder: 4 };
const kbzOn = { method: 'kbzpay', enabled: true, accountHolderName: 'Moon', accountNumber: '09111111111', displayOrder: 1 };
function order(body) {
  return request(app).post('/public/shops/pay-shop/orders').send({
    customerName: 'Aye', customerPhone: '09123456789',
    shippingAddress: 'Yangon', items: [{ variantId, quantity: 1 }], ...body });
}

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db, [...ALL_MIGRATIONS.filter((f) => f !== '0023_full_payment_cod.sql'), '0015_hardening.sql', '0016_members_platform.sql', '0017_catalog_images_visibility.sql', '0018_mfa_lockout_recovery.sql', '0019_migration_ledger.sql', '0023_full_payment_cod.sql']);
  OWNER = (await seedUserSession(db, { email: 'pay-owner@example.com' })).headers;
  const mgr = await seedUserSession(db, { email: 'pay-mgr@example.com' });
  MANAGER = mgr.headers;
  OTHER = (await seedUserSession(db, { email: 'pay-other@example.com' })).headers;
  app = createApp({ pool: pglitePool(db) });
  const shop = await request(app).post('/shops').set(OWNER)
    .send({ name: 'Pay Shop', slug: 'pay-shop', currencyCode: 'MMK' }).expect(201);
  shopId = shop.body.shop.id;
  await db.query(
    `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
     VALUES ($1,$2,'MANAGER','active',now())`, [shopId, mgr.userId]);
  const other = await request(app).post('/shops').set(OTHER)
    .send({ name: 'Other', slug: 'pay-other', currencyCode: 'MMK' }).expect(201);
  otherShopId = other.body.shop.id;
  const prod = await request(app).post(`/shops/${shopId}/products`).set(OWNER).send({
    customName: 'Serum', variants: [{ customVariantName: '30ml', priceMinor: TOTAL, stockQuantity: 50 }],
  }).expect(201);
  variantId = prod.body.variants[0].id;
});

describe('full payment + optional free COD', () => {
  it('new shop: COD disabled by default, backend rejects COD + unconfigured transfer', async () => {
    const list = await request(app).get(`/shops/${shopId}/payment-methods`).set(OWNER).expect(200);
    expect(list.body.paymentMethods.every((m) => !m.enabled)).toBe(true);
    await order({ paymentMethod: 'cod' }).expect(400);
    await order({ paymentMethod: 'kbzpay', paymentSlip: SLIP }).expect(400);
    const pub = await request(app).get('/public/shops/pay-shop').expect(200);
    expect(pub.body.shop.paymentMethods).toEqual([]);
  });

  it('manager cannot configure payment methods; owner enables COD free + KBZ', async () => {
    await request(app).put(`/shops/${shopId}/payment-methods`).set(MANAGER)
      .send({ paymentMethods: [codOn] }).expect(403);
    await enableMethods(shopId, OWNER, [codOn, kbzOn,
      { method: 'bank_transfer', enabled: true, accountHolderName: 'Moon', accountNumber: '123', bankName: 'KBZ Bank', displayOrder: 3 }]);
    const pub = await request(app).get('/public/shops/pay-shop').expect(200);
    expect(pub.body.shop.paymentMethods.map((m) => m.method)).toContain('cod');
  });

  it('underpayment claim rejected; duplicate txn ref/slip rejected', async () => {
    await order({ paymentMethod: 'kbzpay', paymentSlip: SLIP,
      claimedAmountMinor: TOTAL - 1, transactionReference: 'TXN-UNDER' }).expect(400);
    const ok = await order({ paymentMethod: 'kbzpay', paymentSlip: SLIP,
      claimedAmountMinor: TOTAL, transactionReference: 'TXN-1', senderName: 'Aye' }).expect(201);
    expect(ok.body.order.paymentClaim.status).toBe('pending_verification');
    expect(ok.body.order.paymentDestination.accountNumber).toBe('09111111111');
    await order({ paymentMethod: 'kbzpay', paymentSlip: SLIP2,
      claimedAmountMinor: TOTAL, transactionReference: 'TXN-1' }).expect(409);
    await order({ paymentMethod: 'kbzpay', paymentSlip: SLIP,
      claimedAmountMinor: TOTAL, transactionReference: 'TXN-2' }).expect(409);
    globalThis.__orderId = ok.body.order.orderId;
    globalThis.__orderNumber = ok.body.order.orderNumber;
  });

  it('reject with reason -> resubmit -> verify creates unified ledger, refundable, idempotent', async () => {
    const orderId = globalThis.__orderId;
    const rej = await request(app)
      .post(`/shops/${shopId}/orders/${orderId}/payment/reject`).set(OWNER)
      .send({ reason: 'slip unreadable', requestResubmission: true }).expect(200);
    expect(rej.body.claim.status).toBe('needs_resubmission');
    const re = await request(app)
      .post(`/public/shops/pay-shop/orders/${globalThis.__orderNumber}/payment-claim`)
      .send({ customerPhone: '09123456789', claimedAmountMinor: TOTAL,
        transactionReference: 'TXN-3', paymentSlip: SLIP2 }).expect(201);
    expect(re.body.claim.status).toBe('pending_verification');
    // cross-tenant verify blocked
    await request(app).post(`/shops/${otherShopId}/orders/${orderId}/payment/verify`)
      .set(OTHER).send({}).expect(404);
    // under-verify blocked
    await request(app).post(`/shops/${shopId}/orders/${orderId}/payment/verify`)
      .set(OWNER).send({ verifiedAmountMinor: TOTAL - 1 }).expect(400);
    const v = await request(app).post(`/shops/${shopId}/orders/${orderId}/payment/verify`)
      .set(OWNER).send({ verifiedAmountMinor: TOTAL }).expect(200);
    expect(v.body.claim.status).toBe('verified');
    expect(v.body.claim.verifiedByUserId).toBeTruthy();
    const again = await request(app).post(`/shops/${shopId}/orders/${orderId}/payment/verify`)
      .set(OWNER).send({}).expect(200);
    expect(again.body.alreadyVerified).toBe(true);
    const hist = await request(app).get(`/shops/${shopId}/orders/${orderId}/payment`)
      .set(OWNER).expect(200);
    expect(hist.body.payments).toHaveLength(1);
    expect(hist.body.payments[0].allocated_minor).toBe(TOTAL);
    const refund = await request(app).post(`/shops/${shopId}/orders/${orderId}/refunds`)
      .set(OWNER).send({ amountMinor: 100000, refundMethod: 'kbzpay', reason: 'damaged' })
      .expect(201);
    expect(refund.body.payment.netPaidMinor).toBe(TOTAL - 100000);
  });

  it('overpayment flagged: approval requires resolution, excess unallocated', async () => {
    const ok = await order({ paymentMethod: 'bank_transfer',
      paymentSlip: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAAB',
      claimedAmountMinor: TOTAL + 50000, transactionReference: 'BANK-1' }).expect(201);
    expect(ok.body.order.paymentClaim.isOverpayment).toBe(true);
    const oid = ok.body.order.orderId;
    await request(app).post(`/shops/${shopId}/orders/${oid}/payment/verify`)
      .set(OWNER).send({ verifiedAmountMinor: TOTAL + 50000 }).expect(409);
    await request(app).post(`/shops/${shopId}/orders/${oid}/payment/verify`)
      .set(OWNER).send({ verifiedAmountMinor: TOTAL + 50000,
        overpaymentResolution: 'refund excess to customer' }).expect(200);
    const hist = await request(app).get(`/shops/${shopId}/orders/${oid}/payment`)
      .set(OWNER).expect(200);
    expect(hist.body.payments[0].amount_minor).toBe(TOTAL + 50000);
    expect(hist.body.payments[0].allocated_minor).toBe(TOTAL);
  });

  it('COD: unpaid until full collection, duplicate collection idempotent, disable keeps order', async () => {
    const ok = await order({ paymentMethod: 'cod' }).expect(201);
    expect(ok.body.order.paymentStatus).toBe('cod_pending');
    const oid = ok.body.order.orderId;
    await enableMethods(shopId, OWNER, [{ method: 'cod', enabled: false }]);
    await order({ paymentMethod: 'cod' }).expect(400); // disabled enforced
    await request(app).post(`/shops/${shopId}/orders/${oid}/payment/collect-cod`)
      .set(OWNER).send({ collectedAmountMinor: TOTAL - 1 }).expect(400);
    const c = await request(app).post(`/shops/${shopId}/orders/${oid}/payment/collect-cod`)
      .set(MANAGER).send({ collectedAmountMinor: TOTAL }).expect(200);
    expect(c.body.paymentStatus).toBe('paid');
    const again = await request(app).post(`/shops/${shopId}/orders/${oid}/payment/collect-cod`)
      .set(OWNER).send({ collectedAmountMinor: TOTAL }).expect(200);
    expect(again.body.alreadyCollected).toBe(true);
    const hist = await request(app).get(`/shops/${shopId}/orders/${oid}/payment`)
      .set(OWNER).expect(200);
    expect(hist.body.payments).toHaveLength(1);
    expect(hist.body.payments[0].payment_method).toBe('cash');
    await enableMethods(shopId, OWNER, [codOn]);
  });

  it('RLS forced on new tables', async () => {
    const { rows } = await db.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE relname IN ('shop_payment_methods','order_payment_claims')`);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.relrowsecurity && r.relforcerowsecurity)).toBe(true);
  });
});
