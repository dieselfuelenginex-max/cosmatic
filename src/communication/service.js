import { createHash, randomBytes } from 'node:crypto';
import { downgradeToTenantContext } from '../db/tenant-context.js';
import { ServiceError } from '../services/errors.js';
import {
  CHANNELS,
  DEFAULT_CHANNEL_SETTINGS,
  DELIVERY_KINDS,
  assertChannel,
  channelSettingsSchema,
} from './contracts.js';

/**
 * Communication core service (Phase 1). All functions take an
 * already-contextualized pg client (tenant or platform context
 * from src/db/tenant-context.js); authorization (member/owner) is
 * enforced at the route layer. No external provider calls here.
 *
 * Secret hygiene: page_token_encrypted is never selected into a
 * view; deep_link_code is owner-only in views.
 */

/** 128-bit random deep-link code, base64url (22 chars). */
export function generateDeepLinkCode() {
  return randomBytes(16).toString('base64url');
}

export function hashWebhookPayload(raw) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw ?? ''), 'utf8');
  return createHash('sha256').update(buf).digest('hex');
}

function mergedSettings(row) {
  return { ...DEFAULT_CHANNEL_SETTINGS, ...(row?.settings ?? {}) };
}

/**
 * API view of a channel row (or a synthesized default when the
 * shop has no row yet). Members see status/settings only; the
 * deep-link code and page id are owner-only. The encrypted page
 * token is never returned to anyone.
 */
export function channelView(row, { channel, owner = false } = {}) {
  const view = {
    channel: row?.channel ?? channel,
    status: row?.status ?? 'disabled',
    settings: mergedSettings(row),
    updatedAt: row?.updated_at ?? null,
  };
  if (owner) {
    view.deepLinkCode = row?.deep_link_code ?? null;
    view.pageId = row?.page_id ?? null;
    view.hasPageToken = Boolean(row?.page_token_encrypted);
  }
  return view;
}

/** Both channels for a shop, defaults synthesized when unconfigured. */
export async function listShopChannels(client, { shopId, owner = false }) {
  const { rows } = await client.query(
    `SELECT id, shop_id, channel, status, deep_link_code, page_id,
            page_token_encrypted IS NOT NULL AS has_token, settings, updated_at
       FROM shop_channels WHERE shop_id = $1`,
    [shopId],
  );
  const byChannel = new Map(rows.map((r) => [r.channel, {
    ...r,
    // channelView only checks truthiness; never carry ciphertext.
    page_token_encrypted: r.has_token ? 'set' : null,
  }]));
  return CHANNELS.map((channel) =>
    channelView(byChannel.get(channel) ?? null, { channel, owner }));
}

/**
 * Create-or-update a shop channel's status/settings. Settings are
 * merged (partial update). A deep-link code is generated on first
 * creation so the owner can share it immediately.
 */
export async function upsertShopChannel(client, { shopId, channel, status, settings }) {
  assertChannel(channel);
  let cleanSettings = {};
  if (settings !== undefined) {
    const parsed = channelSettingsSchema.safeParse(settings);
    if (!parsed.success) {
      throw new ServiceError('VALIDATION', 'invalid channel settings');
    }
    cleanSettings = parsed.data;
  }
  if (status !== undefined && !['disabled', 'enabled', 'disconnected'].includes(status)) {
    throw new ServiceError('VALIDATION', `invalid channel status: ${status}`);
  }
  const { rows } = await client.query(
    `INSERT INTO shop_channels (shop_id, channel, status, deep_link_code, settings)
     VALUES ($1, $2, COALESCE($3, 'disabled'), $4, $5::jsonb)
     ON CONFLICT (shop_id, channel) DO UPDATE SET
       status = COALESCE($3, shop_channels.status),
       settings = shop_channels.settings || $5::jsonb,
       updated_at = now()
     RETURNING id, shop_id, channel, status, deep_link_code, page_id,
               page_token_encrypted IS NOT NULL AS has_token, settings, updated_at`,
    [shopId, channel, status ?? null, generateDeepLinkCode(),
      JSON.stringify(cleanSettings)],
  );
  const row = rows[0];
  return { ...row, page_token_encrypted: row.has_token ? 'set' : null };
}

/** Rotate the deep-link code (invalidates previously shared links). */
export async function rotateDeepLinkCode(client, { shopId, channel }) {
  assertChannel(channel);
  const code = generateDeepLinkCode();
  const { rows } = await client.query(
    `INSERT INTO shop_channels (shop_id, channel, deep_link_code)
     VALUES ($1, $2, $3)
     ON CONFLICT (shop_id, channel) DO UPDATE SET
       deep_link_code = $3, updated_at = now()
     RETURNING id, shop_id, channel, status, deep_link_code, page_id,
               page_token_encrypted IS NOT NULL AS has_token, settings, updated_at`,
    [shopId, channel, code],
  );
  const row = rows[0];
  return { ...row, page_token_encrypted: row.has_token ? 'set' : null };
}

/**
 * Record a webhook event idempotently. MUST run in platform
 * context (webhook_events RLS is platform-only). Only the payload
 * hash is stored. Returns { event, duplicate } — a duplicate
 * delivery returns the original row and must not be reprocessed.
 */
export async function recordWebhookEvent(client, {
  provider, providerEventId, shopId = null, payloadHash, status = 'received',
}) {
  assertChannel(provider);
  if (!/^[0-9a-f]{64}$/.test(payloadHash ?? '')) {
    throw new ServiceError('VALIDATION', 'payloadHash must be a sha256 hex digest');
  }
  const inserted = await client.query(
    `INSERT INTO webhook_events (provider, provider_event_id, shop_id, payload_hash, status)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (provider, provider_event_id) DO NOTHING
     RETURNING *`,
    [provider, providerEventId, shopId, payloadHash, status],
  );
  if (inserted.rows[0]) return { event: inserted.rows[0], duplicate: false };
  const existing = await client.query(
    `SELECT * FROM webhook_events WHERE provider = $1 AND provider_event_id = $2`,
    [provider, providerEventId],
  );
  return { event: existing.rows[0], duplicate: true };
}

/**
 * Enqueue a delivery (outbox) row in the caller's transaction.
 * Optional dedupeKey makes enqueue idempotent per shop.
 */
export async function enqueueDelivery(client, {
  shopId, channel, kind, payload = {},
  recipientIdentityId = null, conversationId = null, dedupeKey = null,
}) {
  assertChannel(channel);
  if (!DELIVERY_KINDS.includes(kind)) {
    throw new ServiceError('VALIDATION', `unknown delivery kind: ${kind}`);
  }
  const inserted = await client.query(
    `INSERT INTO communication_delivery_logs
       (shop_id, channel, kind, payload, recipient_identity_id, conversation_id, dedupe_key)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
     ON CONFLICT (shop_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING *`,
    [shopId, channel, kind, JSON.stringify(payload ?? {}),
      recipientIdentityId, conversationId, dedupeKey],
  );
  if (inserted.rows[0]) return { delivery: inserted.rows[0], duplicate: false };
  const existing = await client.query(
    `SELECT * FROM communication_delivery_logs
      WHERE shop_id = $1 AND dedupe_key = $2`,
    [shopId, dedupeKey],
  );
  return { delivery: existing.rows[0], duplicate: true };
}

/**
 * Resolve the shop for an inbound webhook from the server-side
 * mapping only (deep-link code or Messenger page_id), then
 * downgrade the transaction to that shop's tenant context so all
 * subsequent writes run under tenant RLS. Caller must start in
 * platform context (signature/secret already verified). Returns
 * { shopId, channel, status } or null when unmapped (no downgrade
 * happens then). Never trust a shop_id from the payload.
 */
export async function resolveShopByDeepLinkCode(client, code) {
  if (!code) return null;
  const { rows } = await client.query(
    `SELECT shop_id, channel, status FROM shop_channels
      WHERE deep_link_code = $1`,
    [code],
  );
  if (!rows[0]) return null;
  await downgradeToTenantContext(client, { shopId: rows[0].shop_id });
  return { shopId: rows[0].shop_id, channel: rows[0].channel, status: rows[0].status };
}

export async function resolveShopByPageId(client, pageId) {
  if (!pageId) return null;
  const { rows } = await client.query(
    `SELECT shop_id, channel, status FROM shop_channels
      WHERE page_id = $1 AND channel = 'messenger'`,
    [pageId],
  );
  if (!rows[0]) return null;
  await downgradeToTenantContext(client, { shopId: rows[0].shop_id });
  return { shopId: rows[0].shop_id, channel: rows[0].channel, status: rows[0].status };
}
