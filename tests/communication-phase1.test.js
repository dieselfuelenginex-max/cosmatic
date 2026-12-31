import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  applyMigrations, ALL_MIGRATIONS, pglitePool, seedUserSession,
} from './helpers/auth.js';
import { withTenantContext } from '../src/db/tenant-context.js';
import {
  decryptCommunicationSecret,
  encryptCommunicationSecret,
  enqueueDelivery,
  hashWebhookPayload,
  recordWebhookEvent,
  resolveShopByDeepLinkCode,
  validateNormalizedMessage,
} from '../src/communication/index.js';

let db, app, pool, OWNER, MANAGER, OTHER, shopId, otherShopId, ownerId;

async function asTenant(shop, fn) {
  await db.exec('BEGIN');
  try {
    await db.exec('SET LOCAL ROLE cosmatic_app');
    await db.query(
      `SELECT set_config('app.shop_id', $1, true),
              set_config('app.is_platform_admin', 'false', true)`,
      [shop],
    );
    return await fn((sql, params) => db.query(sql, params));
  } finally {
    await db.exec('ROLLBACK');
  }
}

beforeAll(async () => {
  db = new PGlite();
  await applyMigrations(db, [
    ...ALL_MIGRATIONS,
    '0015_hardening.sql', '0016_members_platform.sql',
    '0017_catalog_images_visibility.sql', '0018_mfa_lockout_recovery.sql',
    '0019_migration_ledger.sql',
  ]);
  const owner = await seedUserSession(db, { email: 'comm-owner@example.com' });
  OWNER = owner.headers; ownerId = owner.userId;
  const mgr = await seedUserSession(db, { email: 'comm-mgr@example.com' });
  MANAGER = mgr.headers;
  OTHER = (await seedUserSession(db, { email: 'comm-other@example.com' })).headers;
  pool = pglitePool(db);
  app = createApp({ pool });
  const shop = await request(app).post('/shops').set(OWNER)
    .send({ name: 'Comm Shop', slug: 'comm-shop', currencyCode: 'MMK' }).expect(201);
  shopId = shop.body.shop.id;
  await db.query(
    `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
     VALUES ($1,$2,'MANAGER','active',now())`, [shopId, mgr.userId]);
  const other = await request(app).post('/shops').set(OTHER)
    .send({ name: 'Comm Other', slug: 'comm-other', currencyCode: 'MMK' }).expect(201);
  otherShopId = other.body.shop.id;
});

describe('communication phase 1', () => {
  it('migration 0024 creates 6 tables, all FORCE RLS', async () => {
    const { rows } = await db.query(
      `SELECT c.relname, c.relforcerowsecurity FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND c.relname IN ('shop_channels','channel_identities','conversations',
                            'messages','webhook_events','communication_delivery_logs')
        ORDER BY c.relname`,
    );
    expect(rows.map((r) => r.relname)).toEqual([
      'channel_identities', 'communication_delivery_logs', 'conversations',
      'messages', 'shop_channels', 'webhook_events',
    ]);
    expect(rows.every((r) => r.relforcerowsecurity)).toBe(true);
  });

  it('owner PUT enables telegram; owner GET sees deep-link code, never a token', async () => {
    const put = await request(app)
      .put(`/shops/${shopId}/communication/channels/telegram`).set(OWNER)
      .send({ status: 'enabled', settings: { autoreplyEnabled: true } }).expect(200);
    expect(put.body.channel.status).toBe('enabled');
    expect(put.body.channel.settings.autoreplyEnabled).toBe(true);
    expect(put.body.channel.settings.notificationsEnabled).toBe(true);
    expect(put.body.channel.deepLinkCode).toHaveLength(22); // 128-bit base64url
    expect(JSON.stringify(put.body)).not.toMatch(/page_token|pageTokenEncrypted/);

    // Seed a messenger row with an encrypted token directly; it must
    // never appear in any API response.
    await db.query(
      `INSERT INTO shop_channels (shop_id, channel, status, page_id, page_token_encrypted)
       VALUES ($1,'messenger','enabled','page-123','enc:v1:SECRETCIPHERTEXT')`,
      [shopId],
    );
    const get = await request(app)
      .get(`/shops/${shopId}/communication/channels`).set(OWNER).expect(200);
    expect(get.body.channels.map((c) => c.channel)).toEqual(['telegram', 'messenger']);
    const messenger = get.body.channels.find((c) => c.channel === 'messenger');
    expect(messenger.pageId).toBe('page-123');
    expect(messenger.hasPageToken).toBe(true);
    expect(JSON.stringify(get.body)).not.toContain('SECRETCIPHERTEXT');
  });

  it('manager GET sees status/settings only — no code, page id, or token', async () => {
    const get = await request(app)
      .get(`/shops/${shopId}/communication/channels`).set(MANAGER).expect(200);
    for (const channel of get.body.channels) {
      expect(channel).not.toHaveProperty('deepLinkCode');
      expect(channel).not.toHaveProperty('pageId');
      expect(channel).not.toHaveProperty('hasPageToken');
      expect(channel.status).toBeDefined();
      expect(channel.settings).toBeDefined();
    }
    expect(JSON.stringify(get.body)).not.toContain('page-123');
    expect(JSON.stringify(get.body)).not.toContain('SECRETCIPHERTEXT');
  });

  it('manager PUT and rotate are 403; non-member GET is 404; bad channel 400', async () => {
    await request(app).put(`/shops/${shopId}/communication/channels/telegram`)
      .set(MANAGER).send({ status: 'disabled' }).expect(403);
    await request(app).post(`/shops/${shopId}/communication/channels/telegram/rotate-code`)
      .set(MANAGER).send({}).expect(403);
    await request(app).get(`/shops/${shopId}/communication/channels`)
      .set(OTHER).expect(404);
    await request(app).put(`/shops/${shopId}/communication/channels/whatsapp`)
      .set(OWNER).send({ status: 'enabled' }).expect(400);
    await request(app).put(`/shops/${shopId}/communication/channels/telegram`)
      .set(OWNER).send({ settings: { bogus: true } }).expect(400);
  });

  it('rotate-code changes the code and keeps 128-bit length', async () => {
    const before = await request(app)
      .get(`/shops/${shopId}/communication/channels`).set(OWNER).expect(200);
    const oldCode = before.body.channels.find((c) => c.channel === 'telegram').deepLinkCode;
    const rotated = await request(app)
      .post(`/shops/${shopId}/communication/channels/telegram/rotate-code`)
      .set(OWNER).send({}).expect(200);
    expect(rotated.body.channel.deepLinkCode).toHaveLength(22);
    expect(rotated.body.channel.deepLinkCode).not.toBe(oldCode);
  });

  it('RLS: tenant A cannot read tenant B channel/conversation or write into B', async () => {
    await request(app).put(`/shops/${otherShopId}/communication/channels/telegram`)
      .set(OTHER).send({ status: 'enabled' }).expect(200);
    const { rows: identity } = await db.query(
      `INSERT INTO channel_identities (shop_id, channel, external_user_id)
       VALUES ($1,'telegram','ext-b') RETURNING id`, [otherShopId],
    );
    await db.query(
      `INSERT INTO conversations (shop_id, channel, identity_id)
       VALUES ($1,'telegram',$2)`, [otherShopId, identity[0].id],
    );
    await asTenant(shopId, async (q) => {
      expect((await q('SELECT * FROM shop_channels WHERE shop_id=$1', [otherShopId])).rows)
        .toHaveLength(0);
      expect((await q('SELECT * FROM conversations WHERE shop_id=$1', [otherShopId])).rows)
        .toHaveLength(0);
      expect((await q('SELECT * FROM channel_identities WHERE shop_id=$1', [otherShopId])).rows)
        .toHaveLength(0);
      // webhook_events is platform-only: invisible in tenant context.
      expect((await q('SELECT * FROM webhook_events')).rows).toHaveLength(0);
    });
    await expect(asTenant(shopId, async (q) => {
      await q(
        `INSERT INTO channel_identities (shop_id, channel, external_user_id)
         VALUES ($1,'telegram','ext-intruder')`, [otherShopId],
      );
    })).rejects.toThrow(/row-level security/i);
  });

  it('webhook event recording is idempotent on provider+event id', async () => {
    const payloadHash = hashWebhookPayload('{"update_id":42}');
    const first = await withTenantContext(pool, { isPlatformAdmin: true }, (client) =>
      recordWebhookEvent(client, {
        provider: 'telegram', providerEventId: 'upd-42', shopId, payloadHash,
      }));
    expect(first.duplicate).toBe(false);
    const second = await withTenantContext(pool, { isPlatformAdmin: true }, (client) =>
      recordWebhookEvent(client, {
        provider: 'telegram', providerEventId: 'upd-42', shopId, payloadHash,
      }));
    expect(second.duplicate).toBe(true);
    expect(second.event.id).toBe(first.event.id);
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM webhook_events
        WHERE provider='telegram' AND provider_event_id='upd-42'`,
    );
    expect(rows[0].n).toBe(1);
    expect(first.event.payload_hash).toBe(payloadHash);
  });

  it('deep-link resolution downgrades to the resolved shop tenant context', async () => {
    const get = await request(app)
      .get(`/shops/${shopId}/communication/channels`).set(OWNER).expect(200);
    const code = get.body.channels.find((c) => c.channel === 'telegram').deepLinkCode;
    const resolved = await withTenantContext(pool, { isPlatformAdmin: true }, async (client) => {
      const r = await resolveShopByDeepLinkCode(client, code);
      // After downgrade, tenant RLS applies: only own shop visible.
      const { rows } = await client.query('SELECT DISTINCT shop_id FROM shop_channels');
      expect(rows).toEqual([{ shop_id: shopId }]);
      return r;
    });
    expect(resolved.shopId).toBe(shopId);
    expect(resolved.channel).toBe('telegram');
    const unknown = await withTenantContext(pool, { isPlatformAdmin: true }, (client) =>
      resolveShopByDeepLinkCode(client, 'AAAAAAAAAAAAAAAAAAAAAA'));
    expect(unknown).toBeNull();
  });

  it('delivery enqueue writes a pending outbox row, deduped by key', async () => {
    const enqueue = () => withTenantContext(pool, { shopId, userId: ownerId }, (client) =>
      enqueueDelivery(client, {
        shopId, channel: 'telegram', kind: 'order_notification',
        payload: { orderNumber: 'ORD-1', totalMinor: 100000 },
        dedupeKey: 'order:ORD-1:telegram',
      }));
    const first = await enqueue();
    expect(first.duplicate).toBe(false);
    expect(first.delivery.status).toBe('pending');
    expect(first.delivery.attempts).toBe(0);
    const second = await enqueue();
    expect(second.duplicate).toBe(true);
    expect(second.delivery.id).toBe(first.delivery.id);
  });

  it('crypto roundtrips and fails closed without a key', () => {
    const env = { COMMUNICATION_ENCRYPTION_KEY: 'a'.repeat(64) };
    const stored = encryptCommunicationSecret('page-token-value', env);
    expect(stored).toMatch(/^enc:v1:/);
    expect(stored).not.toContain('page-token-value');
    expect(decryptCommunicationSecret(stored, env)).toBe('page-token-value');
    expect(() => encryptCommunicationSecret('x', {})).toThrow(/COMMUNICATION_ENCRYPTION_KEY/);
    expect(() => decryptCommunicationSecret(stored, {})).toThrow(/COMMUNICATION_ENCRYPTION_KEY/);
    expect(() => encryptCommunicationSecret('x', { COMMUNICATION_ENCRYPTION_KEY: 'short' }))
      .toThrow(/32 bytes/);
  });

  it('normalized message validation rejects payload shop_id and bad shapes', () => {
    const ok = validateNormalizedMessage({
      channel: 'telegram', providerEventId: '1', externalUserId: 'u1', text: 'hi',
    });
    expect(ok.channel).toBe('telegram');
    expect(() => validateNormalizedMessage({
      channel: 'telegram', providerEventId: '1', externalUserId: 'u1',
      text: 'hi', shopId,
    })).toThrow(/invalid normalized message/);
    expect(() => validateNormalizedMessage({ channel: 'sms', text: 'hi' }))
      .toThrow(/invalid normalized message/);
  });
});
