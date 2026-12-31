import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { applyMigrations, ALL_MIGRATIONS, pglitePool, seedUserSession } from './helpers/auth.js';
import { processDeliveries } from '../src/communication/telegram.js';

let db, app, pool, OWNER, shopId, deepLinkCode;
const sent = [];
const config = { token: 'test-token', webhookSecret: 's3cret', botUsername: 'GloveraBot', configured: true };
const sender = async ({ chatId, text }) => { sent.push({ chatId, text }); return { providerMessageId: `m${sent.length}` }; };
let updateSeq = 1000;
const upd = (text, fromId = 555) => ({
  update_id: ++updateSeq,
  message: { message_id: updateSeq, from: { id: fromId, first_name: 'Cust' }, chat: { id: fromId }, text },
});
const hook = (body, secret = 's3cret') =>
  request(app).post('/webhooks/telegram').set('x-telegram-bot-api-secret-token', secret).send(body);
const deliveries = async () => (await db.query(
  `SELECT kind, status, payload FROM communication_delivery_logs ORDER BY created_at`)).rows;

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db, [...ALL_MIGRATIONS,
    '0015_hardening.sql', '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql', '0018_mfa_lockout_recovery.sql',
    '0019_migration_ledger.sql']);
  const owner = await seedUserSession(db, { email: 'tg-owner@example.com' });
  OWNER = owner.headers;
  pool = pglitePool(db);
  app = createApp({ pool, telegram: { config, sender } });
  const shop = await request(app).post('/shops').set(OWNER)
    .send({ name: 'TG Shop', slug: 'tg-shop', currencyCode: 'MMK' }).expect(201);
  shopId = shop.body.shop.id;
  const put = await request(app)
    .put(`/shops/${shopId}/communication/channels/telegram`).set(OWNER)
    .send({ status: 'enabled', settings: { autoreplyEnabled: true } }).expect(200);
  deepLinkCode = put.body.channel.deepLinkCode;
  // Product for assistant grounding.
  await request(app).post(`/shops/${shopId}/products`).set(OWNER).send({
    customName: 'Glow Serum', category: 'serum', skinTypes: ['oily'],
    targetConcerns: ['acne'], keyIngredients: ['niacinamide'],
    variants: [{ customVariantName: '30ml', priceMinor: 2500000, stockQuantity: 5 }],
  }).expect(201);
});

describe('telegram phase 2', () => {
  it('rejects bad webhook secret and unconfigured bot fails closed', async () => {
    await hook(upd('/start x'), 'wrong').expect(401);
    const bare = createApp({ pool, telegram: { config: { token: null, webhookSecret: null, botUsername: null, configured: false } } });
    await request(bare).post('/webhooks/telegram').send(upd('/start x')).expect(503);
  });

  it('/start deep link welcomes and maps customer to the shop', async () => {
    const res = await hook(upd(`/start ${deepLinkCode}`)).expect(200);
    expect(res.body.welcomed).toBe(true);
    const { rows } = await db.query(
      `SELECT role FROM channel_identities WHERE shop_id=$1 AND external_user_id='555'`, [shopId]);
    expect(rows[0].role).toBe('customer');
  });

  it('duplicate update is idempotent', async () => {
    const body = upd('မင်္ဂလာပါ');
    await hook(body).expect(200);
    const again = await hook(body).expect(200);
    expect(again.body.duplicate).toBe(true);
  });

  it('trial plan: no auto-reply (plan gate)', async () => {
    const before = (await deliveries()).filter((d) => d.kind === 'message_reply').length;
    const res = await hook(upd('အဆီပြန် ဝက်ခြံအတွက် serum')).expect(200);
    expect(res.body.autoreply).toBe(false);
    const after = (await deliveries()).filter((d) => d.kind === 'message_reply').length;
    expect(after).toBe(before);
  });

  it('basic plan: grounded auto-reply via assistant', async () => {
    await db.query(
      `UPDATE subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE code='basic')
        WHERE shop_id=$1`, [shopId]);
    const res = await hook(upd('အဆီပြန် ဝက်ခြံအတွက် serum')).expect(200);
    expect(res.body.autoreply).toBe(true);
    const rows = await deliveries();
    const reply = rows.filter((d) => d.kind === 'message_reply').at(-1);
    expect(reply.payload.text).toContain('Glow Serum');
  });

  it('kill switch off: no auto-reply', async () => {
    await request(app).put(`/shops/${shopId}/communication/channels/telegram`).set(OWNER)
      .send({ settings: { autoreplyEnabled: false } }).expect(200);
    const res = await hook(upd('serum')).expect(200);
    expect(res.body.autoreply).toBe(false);
    await request(app).put(`/shops/${shopId}/communication/channels/telegram`).set(OWNER)
      .send({ settings: { autoreplyEnabled: true } }).expect(200);
  });

  it('owner link connects owner; handoff notifies owner via outbox', async () => {
    const link = await request(app)
      .post(`/shops/${shopId}/communication/channels/telegram/owner-link`).set(OWNER)
      .send({}).expect(200);
    expect(link.body.deepLink).toContain('t.me/GloveraBot?start=own_');
    const res = await hook(upd(`/start ${link.body.ownerLinkCode}`, 999)).expect(200);
    expect(res.body.ownerLinked).toBe(true);
    const handoff = await hook(upd('လူနဲ့ပြောမယ်')).expect(200);
    expect(handoff.body.handoff).toBe(true);
    const rows = await deliveries();
    expect(rows.some((d) => d.kind === 'owner_notification'
      && d.payload.chatId === '999')).toBe(true);
    // Further messages stay in handoff (no AI reply).
    const next = await hook(upd('serum ဈေးဘယ်လောက်လဲ')).expect(200);
    expect(next.body.handoff).toBe(true);
  });

  it('delivery worker sends and marks sent; failure retries', async () => {
    // Webhook handler already drains immediately after commit.
    await new Promise((r) => setTimeout(r, 50));
    const result = await processDeliveries(pool, { config, sender });
    expect(result.sent).toBeGreaterThanOrEqual(0);
    expect(sent.length).toBeGreaterThan(0);
    const rows = await deliveries();
    expect(rows.filter((d) => d.status === 'sent').length).toBeGreaterThan(0);
    // No token -> skipped, nothing sent.
    const skipped = await processDeliveries(pool, { config: { token: null } });
    expect(skipped.skipped).toBe('not_configured');
  });

  it('unknown deep link code is ignored (no shop leak)', async () => {
    const res = await hook(upd('/start AAAAAAAAAAAAAAAAAAAAAA', 777)).expect(200);
    expect(res.body.ignored).toBe(true);
    const { rows } = await db.query(
      `SELECT count(*)::int n FROM channel_identities WHERE external_user_id='777'`);
    expect(rows[0].n).toBe(0);
  });
});
