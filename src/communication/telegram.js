import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { withPlatformContext } from '../auth/transaction-context.js';
import { downgradeToTenantContext, withTenantContext } from '../db/tenant-context.js';
import { buildAssistantReply } from '../services/assistant.js';
import { fetchAssistantProducts } from '../services/storefront.js';
import { DEFAULT_CHANNEL_SETTINGS } from './contracts.js';
import { enqueueDelivery, hashWebhookPayload, recordWebhookEvent } from './service.js';

/**
 * Telegram single-bot adapter + processing (Phase 2).
 * One platform bot serves all shops; shop is resolved server-side
 * from the deep-link code / stored identity mapping only.
 * Fail-closed: without TELEGRAM_BOT_TOKEN + TELEGRAM_WEBHOOK_SECRET
 * the webhook refuses (503) and nothing is sent.
 */

export function telegramConfig(env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN || null;
  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET || null;
  const botUsername = (env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '') || null;
  return { token, webhookSecret, botUsername, configured: Boolean(token && webhookSecret) };
}

export function verifyWebhookSecret(config, headerValue) {
  if (!config.webhookSecret || !headerValue) return false;
  const a = Buffer.from(String(headerValue));
  const b = Buffer.from(config.webhookSecret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function telegramDeepLink(config, code) {
  return config.botUsername && code
    ? `https://t.me/${config.botUsername}?start=${encodeURIComponent(code)}`
    : null;
}

/** Default sender: Telegram Bot API sendMessage. Injectable in tests. */
export function createTelegramSender(config, fetchFn = fetch) {
  return async function sendTelegramMessage({ chatId, text }) {
    if (!config.token) throw new Error('TELEGRAM_NOT_CONFIGURED');
    const res = await fetchFn(`https://api.telegram.org/bot${config.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text).slice(0, 4096) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(`telegram send failed: HTTP ${res.status}`);
    }
    return { providerMessageId: data.result?.message_id ? String(data.result.message_id) : null };
  };
}

const HANDOFF_RE = /(လူနဲ့|လူနှင့်|human|agent|operator|ဆိုင်ရှင်)/i;
export const AUTOREPLY_PLANS = Object.freeze(['basic', 'pro']);

function settingsOf(row) {
  return { ...DEFAULT_CHANNEL_SETTINGS, ...(row?.settings ?? {}) };
}

async function shopRow(client, shopId) {
  const { rows } = await client.query(
    `SELECT s.id, s.name, s.slug, s.currency_code, s.status,
            sc.status AS channel_status, sc.settings
       FROM shops s
       LEFT JOIN shop_channels sc ON sc.shop_id = s.id AND sc.channel = 'telegram'
      WHERE s.id = $1`,
    [shopId],
  );
  return rows[0] ?? null;
}

async function planCode(client, shopId) {
  const { rows } = await client.query(
    `SELECT p.code FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
      WHERE s.shop_id = $1 AND s.status IN ('trialing','active','past_due')
      ORDER BY s.created_at DESC LIMIT 1`,
    [shopId],
  );
  return rows[0]?.code ?? null;
}

async function upsertIdentity(client, { shopId, externalUserId, chatId, displayName, role = 'customer', userId = null }) {
  const { rows } = await client.query(
    `INSERT INTO channel_identities
       (shop_id, channel, external_user_id, role, user_id, display_name, metadata)
     VALUES ($1,'telegram',$2,$3,$4,$5,$6::jsonb)
     ON CONFLICT (shop_id, channel, external_user_id) DO UPDATE SET
       display_name = COALESCE(EXCLUDED.display_name, channel_identities.display_name),
       metadata = channel_identities.metadata || EXCLUDED.metadata,
       role = CASE WHEN EXCLUDED.role = 'owner' THEN 'owner' ELSE channel_identities.role END,
       user_id = COALESCE(EXCLUDED.user_id, channel_identities.user_id),
       updated_at = now()
     RETURNING *`,
    [shopId, externalUserId, role, userId, displayName ?? null,
      JSON.stringify({ chatId: String(chatId) })],
  );
  return rows[0];
}

async function activeConversation(client, { shopId, identityId }) {
  const found = await client.query(
    `SELECT * FROM conversations
      WHERE shop_id = $1 AND identity_id = $2 AND status <> 'closed'
      ORDER BY created_at DESC LIMIT 1`,
    [shopId, identityId],
  );
  if (found.rows[0]) return found.rows[0];
  const { rows } = await client.query(
    `INSERT INTO conversations (shop_id, channel, identity_id)
     VALUES ($1,'telegram',$2) RETURNING *`,
    [shopId, identityId],
  );
  return rows[0];
}

async function saveMessage(client, { shopId, conversationId, direction, senderType, body, providerMessageId = null, status = 'received' }) {
  const { rows } = await client.query(
    `INSERT INTO messages
       (shop_id, conversation_id, channel, direction, sender_type, body, provider_message_id, status)
     VALUES ($1,$2,'telegram',$3,$4,$5,$6,$7)
     ON CONFLICT (shop_id, channel, provider_message_id)
       WHERE provider_message_id IS NOT NULL DO NOTHING
     RETURNING *`,
    [shopId, conversationId, direction, senderType, String(body).slice(0, 10000),
      providerMessageId, status],
  );
  return rows[0] ?? null;
}

async function enqueueReply(client, { shopId, identity, conversation, text, kind = 'message_reply', dedupeKey = null }) {
  return enqueueDelivery(client, {
    shopId, channel: 'telegram', kind,
    payload: { text, chatId: identity.metadata?.chatId ?? identity.external_user_id },
    recipientIdentityId: identity.id,
    conversationId: conversation?.id ?? null,
    dedupeKey,
  });
}

async function notifyOwners(client, { shopId, text, dedupeKey }) {
  const shop = await shopRow(client, shopId);
  const settings = settingsOf({ settings: shop?.settings });
  if (!shop || shop.channel_status !== 'enabled' || !settings.ownerNotificationsEnabled
      || !settings.notificationsEnabled) return 0;
  const { rows: owners } = await client.query(
    `SELECT * FROM channel_identities
      WHERE shop_id = $1 AND channel = 'telegram' AND role = 'owner'`,
    [shopId],
  );
  let n = 0;
  for (const owner of owners) {
    const r = await enqueueReply(client, {
      shopId, identity: owner, conversation: null, text,
      kind: 'owner_notification',
      dedupeKey: dedupeKey ? `${dedupeKey}:${owner.id}` : null,
    });
    if (!r.duplicate) n += 1;
  }
  return n;
}

/** Enqueue owner notification for a new public order (post-commit, best effort). */
export async function notifyOwnersOfOrder(pool, { shopId, order }) {
  if (!shopId || !order) return 0;
  return withTenantContext(pool, { shopId }, (client) =>
    notifyOwners(client, {
      shopId,
      dedupeKey: `order:${order.id ?? order.orderNumber}`,
      text: `🛎 Order အသစ် ရပါတယ်\n${order.orderNumber ?? ''}\n` +
        `စုစုပေါင်း: ${order.totalMinor != null ? `${Math.round(order.totalMinor / 100).toLocaleString()} MMK` : '-'}\n` +
        `ငွေပေးချေမှု: ${order.paymentMethod ?? '-'}\nDashboard မှာ စစ်ဆေးပေးပါ။`,
    }));
}

/** Owner one-time link code (hash stored in channel settings, 15 min). */
export async function createOwnerLinkCode(client, { shopId, userId }) {
  const code = `own_${randomBytes(16).toString('base64url')}`;
  const hash = createHash('sha256').update(code).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await client.query(
    `INSERT INTO shop_channels (shop_id, channel, deep_link_code, settings)
     VALUES ($1,'telegram',$2,$3::jsonb)
     ON CONFLICT (shop_id, channel) DO UPDATE SET
       settings = shop_channels.settings || $3::jsonb, updated_at = now()`,
    [shopId, randomBytes(16).toString('base64url'),
      JSON.stringify({ ownerLinkCodeHash: hash, ownerLinkUserId: userId, ownerLinkExpiresAt: expiresAt.toISOString() })],
  );
  return { code, expiresAt };
}

/**
 * Process one Telegram update. Runs in platform context, records
 * the webhook idempotently, resolves the shop server-side, then
 * downgrades to tenant context for all shop writes. Replies go to
 * the delivery outbox (sent after commit by processDeliveries).
 */
export async function processTelegramUpdate(pool, update, { config = telegramConfig(), appPublicUrl = process.env.APP_PUBLIC_URL } = {}) {
  const msg = update?.message;
  const updateId = update?.update_id;
  if (updateId == null || !msg?.from?.id || !msg?.chat?.id || typeof msg.text !== 'string') {
    return { ignored: true };
  }
  const externalUserId = String(msg.from.id);
  const chatId = String(msg.chat.id);
  const displayName = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || null;
  const text = msg.text.trim();
  const startMatch = text.match(/^\/start(?:\s+(\S+))?/);
  const startPayload = startMatch?.[1] ?? null;

  const outcome = await withPlatformContext(pool, async (client) => {
    const { duplicate } = await recordWebhookEvent(client, {
      provider: 'telegram', providerEventId: String(updateId),
      payloadHash: hashWebhookPayload(JSON.stringify(update)),
    });
    if (duplicate) return { duplicate: true };

    // Resolve shop server-side only.
    let shopId = null;
    let ownerLink = null;
    if (startPayload?.startsWith('own_')) {
      const hash = createHash('sha256').update(startPayload).digest('hex');
      const { rows } = await client.query(
        `SELECT shop_id, settings FROM shop_channels
          WHERE channel = 'telegram' AND settings->>'ownerLinkCodeHash' = $1`,
        [hash],
      );
      const row = rows[0];
      if (row && new Date(row.settings.ownerLinkExpiresAt) > new Date()) {
        shopId = row.shop_id;
        ownerLink = { userId: row.settings.ownerLinkUserId };
      }
    } else if (startPayload) {
      const { rows } = await client.query(
        `SELECT shop_id FROM shop_channels
          WHERE channel = 'telegram' AND deep_link_code = $1`,
        [startPayload],
      );
      shopId = rows[0]?.shop_id ?? null;
    }
    if (!shopId) {
      // Existing mapping: most recent conversation for this user.
      const { rows } = await client.query(
        `SELECT ci.shop_id FROM channel_identities ci
           JOIN conversations c ON c.identity_id = ci.id AND c.status <> 'closed'
          WHERE ci.channel = 'telegram' AND ci.external_user_id = $1
          ORDER BY c.updated_at DESC LIMIT 1`,
        [externalUserId],
      );
      shopId = rows[0]?.shop_id ?? null;
    }
    if (!shopId) return { ignored: true, reason: 'unmapped' };

    await client.query(
      `UPDATE webhook_events SET shop_id = $1, status = 'processed', processed_at = now()
        WHERE provider = 'telegram' AND provider_event_id = $2`,
      [shopId, String(updateId)],
    );
    await downgradeToTenantContext(client, { shopId });
    const shop = await shopRow(client, shopId);
    if (!shop || shop.channel_status !== 'enabled') return { ignored: true, reason: 'disabled', shopId };
    const settings = settingsOf({ settings: shop.settings });
    const storefront = appPublicUrl && shop.slug ? `${appPublicUrl.replace(/\/$/, '')}/s/${shop.slug}` : null;

    if (ownerLink) {
      const member = await client.query(
        `SELECT role FROM shop_members
          WHERE shop_id = $1 AND user_id = $2 AND status = 'active'`,
        [shopId, ownerLink.userId],
      );
      if (!member.rows[0]) return { ignored: true, reason: 'not_member', shopId };
      const identity = await upsertIdentity(client, {
        shopId, externalUserId, chatId, displayName, role: 'owner', userId: ownerLink.userId,
      });
      await client.query(
        `UPDATE shop_channels SET settings = settings
           - 'ownerLinkCodeHash' - 'ownerLinkUserId' - 'ownerLinkExpiresAt',
           updated_at = now()
          WHERE shop_id = $1 AND channel = 'telegram'`,
        [shopId],
      );
      await enqueueReply(client, {
        shopId, identity, conversation: null,
        text: `✅ ${shop.name} ဆိုင်ရှင် Telegram ချိတ်ဆက်ပြီးပါပြီ။ Order အသစ်ရရင် ဒီကို အကြောင်းကြားပါမယ်။`,
        kind: 'owner_notification', dedupeKey: `owner-link:${updateId}`,
      });
      return { processed: true, shopId, ownerLinked: true };
    }

    const identity = await upsertIdentity(client, { shopId, externalUserId, chatId, displayName });
    const conversation = await activeConversation(client, { shopId, identityId: identity.id });

    if (startMatch) {
      const welcome = `မင်္ဂလာပါ၊ ${shop.name} မှ ကြိုဆိုပါတယ်။\n` +
        `ပစ္စည်းအကြောင်း မေးနိုင်ပါတယ် (ဥပမာ - အဆီပြန်အသားအရေအတွက် serum)။` +
        (storefront ? `\nဆိုင်စာမျက်နှာ: ${storefront}` : '') +
        `\nလူနဲ့ ပြောချင်ရင် "လူနဲ့ပြောမယ်" လို့ ပို့ပါ။`;
      await saveMessage(client, { shopId, conversationId: conversation.id, direction: 'outbound', senderType: 'system', body: welcome, status: 'queued' });
      await enqueueReply(client, { shopId, identity, conversation, text: welcome, dedupeKey: `welcome:${updateId}` });
      return { processed: true, shopId, welcomed: true };
    }

    await saveMessage(client, {
      shopId, conversationId: conversation.id, direction: 'inbound',
      senderType: 'customer', body: text,
      providerMessageId: msg.message_id ? String(msg.message_id) : null,
    });
    await client.query(
      `UPDATE conversations SET unread_count = unread_count + 1,
         last_message_at = now(), updated_at = now() WHERE id = $1`,
      [conversation.id],
    );

    const wantsHandoff = HANDOFF_RE.test(text);
    if (wantsHandoff && conversation.status !== 'handoff') {
      await client.query(
        `UPDATE conversations SET status = 'handoff', updated_at = now() WHERE id = $1`,
        [conversation.id],
      );
      conversation.status = 'handoff';
    }
    if (conversation.status === 'handoff') {
      await notifyOwners(client, {
        shopId, dedupeKey: `handoff:${updateId}`,
        text: `💬 ${shop.name}: customer က လူနဲ့ ပြောချင်ပါတယ်${displayName ? ` (${displayName})` : ''}\n"${text.slice(0, 300)}"`,
      });
      const ack = 'ဆိုင်ရှင်ကို အကြောင်းကြားထားပါတယ်။ မကြာခင် ပြန်ဖြေပါမယ်။';
      await saveMessage(client, { shopId, conversationId: conversation.id, direction: 'outbound', senderType: 'system', body: ack, status: 'queued' });
      await enqueueReply(client, { shopId, identity, conversation, text: ack, dedupeKey: `ack:${updateId}` });
      return { processed: true, shopId, handoff: true };
    }

    // Auto-reply: kill switch + plan gate (Basic/Pro).
    const plan = await planCode(client, shopId);
    if (!settings.autoreplyEnabled || !AUTOREPLY_PLANS.includes(plan)) {
      await notifyOwners(client, {
        shopId, dedupeKey: `msg:${updateId}`,
        text: `💬 ${shop.name}: customer message အသစ်${displayName ? ` (${displayName})` : ''}\n"${text.slice(0, 300)}"`,
      });
      return { processed: true, shopId, autoreply: false, plan };
    }
    const products = await fetchAssistantProducts(client, shopId, { publishedOnly: true });
    const { reply } = buildAssistantReply(text, products, shop.currency_code);
    const full = storefront ? `${reply}\n\nမှာယူရန်: ${storefront}` : reply;
    await saveMessage(client, { shopId, conversationId: conversation.id, direction: 'outbound', senderType: 'ai', body: full, status: 'queued' });
    await enqueueReply(client, { shopId, identity, conversation, text: full, dedupeKey: `reply:${updateId}` });
    return { processed: true, shopId, autoreply: true, plan };
  });

  return outcome;
}

/** Drain due outbox deliveries. Provider failure retries with backoff. */
export async function processDeliveries(pool, { config = telegramConfig(), sender = null, limit = 20 } = {}) {
  const send = sender ?? (config.token ? createTelegramSender(config) : null);
  if (!send) return { sent: 0, failed: 0, skipped: 'not_configured' };
  const due = await withPlatformContext(pool, async (client) => {
    const { rows } = await client.query(
      `SELECT id, shop_id, payload, attempts, max_attempts
         FROM communication_delivery_logs
        WHERE channel = 'telegram' AND status IN ('pending','failed')
          AND next_retry_at <= now()
        ORDER BY created_at LIMIT $1`,
      [limit],
    );
    return rows;
  });
  let sent = 0; let failed = 0;
  for (const row of due) {
    try {
      const chatId = row.payload?.chatId;
      const text = row.payload?.text;
      if (!chatId || !text) throw new Error('delivery payload missing chatId/text');
      const result = await send({ chatId, text });
      await withPlatformContext(pool, (client) => client.query(
        `UPDATE communication_delivery_logs
            SET status = 'sent', sent_at = now(), attempts = attempts + 1,
                provider_message_id = $2, last_error = NULL, updated_at = now()
          WHERE id = $1`,
        [row.id, result?.providerMessageId ?? null],
      ));
      sent += 1;
    } catch (err) {
      failed += 1;
      const attempts = row.attempts + 1;
      const dead = attempts >= row.max_attempts;
      const backoffMin = Math.min(60, 2 ** attempts);
      await withPlatformContext(pool, (client) => client.query(
        `UPDATE communication_delivery_logs
            SET status = $2, attempts = $3, last_error = $4,
                next_retry_at = now() + ($5 || ' minutes')::interval, updated_at = now()
          WHERE id = $1`,
        [row.id, dead ? 'dead' : 'failed', attempts,
          String(err?.message ?? err).slice(0, 500), String(backoffMin)],
      )).catch(() => {});
    }
  }
  return { sent, failed };
}

let timer = null;
export function startDeliveryWorker({ pool, intervalMs = 60_000 } = {}) {
  if (!pool || timer) return null;
  const config = telegramConfig();
  if (!config.token) return null; // fail-closed: no token, no worker
  timer = setInterval(() => {
    processDeliveries(pool, { config }).catch(() => {});
  }, intervalMs);
  timer.unref?.();
  return timer;
}
