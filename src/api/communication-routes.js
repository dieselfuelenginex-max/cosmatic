import { z } from 'zod';
import { parse } from './http.js';
import { audit } from './context.js';
import { HttpError, handler } from './http.js';
import {
  CHANNELS,
  channelSettingsSchema,
  channelView,
  createOwnerLinkCode,
  listShopChannels,
  processDeliveries,
  processTelegramUpdate,
  rotateDeepLinkCode,
  telegramConfig,
  telegramDeepLink,
  upsertShopChannel,
  verifyWebhookSecret,
} from '../communication/index.js';

/**
 * Communication channel settings (Phase 1). Member-readable,
 * owner-writable. The deep-link code is owner-only in responses;
 * the encrypted page token is never returned. No provider calls.
 */

const channelParam = z.enum(CHANNELS);
const putBody = z.object({
  status: z.enum(['disabled', 'enabled', 'disconnected']).optional(),
  settings: channelSettingsSchema.optional(),
}).strict();

export function registerCommunicationRoutes(app, ctx) {
  const { shopRoute, pool } = ctx;
  const config = ctx.telegram?.config ?? telegramConfig();
  const sender = ctx.telegram?.sender ?? null;

  // Telegram webhook (single platform bot). Fail-closed when the
  // bot token / webhook secret are not configured.
  app.post('/webhooks/telegram', handler(async (req) => {
    if (!config.configured) {
      throw new HttpError('AUTH_NOT_CONFIGURED', 'telegram bot is not configured');
    }
    if (!verifyWebhookSecret(config, req.get('x-telegram-bot-api-secret-token'))) {
      throw new HttpError('UNAUTHORIZED', 'invalid webhook secret');
    }
    const result = await processTelegramUpdate(pool, req.body ?? {}, { config });
    // Best-effort immediate drain; failures stay in the outbox.
    processDeliveries(pool, { config, sender }).catch(() => {});
    return { ok: true, ...result };
  }));

  app.get('/shops/:shopId/communication/channels', shopRoute(async (client, c) => {
    const channels = await listShopChannels(client, {
      shopId: c.shopId,
      owner: c.role === 'OWNER',
    });
    return {
      channels,
      telegram: { configured: config.configured, botUsername: config.botUsername },
    };
  }));

  app.put(
    '/shops/:shopId/communication/channels/:channel',
    shopRoute(async (client, c) => {
      const channel = parse(channelParam, c.req.params.channel);
      const body = parse(putBody, c.req.body ?? {});
      const row = await upsertShopChannel(client, {
        shopId: c.shopId,
        channel,
        status: body.status,
        settings: body.settings,
      });
      await audit(client, c, 'communication.channel_update', 'shop_channel', row.id, {
        channel, status: row.status, settings: row.settings,
      });
      return { channel: channelView(row, { owner: true }) };
    }, { mutation: true, ownerOnly: true }),
  );

  app.post(
    '/shops/:shopId/communication/channels/:channel/rotate-code',
    shopRoute(async (client, c) => {
      const channel = parse(channelParam, c.req.params.channel);
      const row = await rotateDeepLinkCode(client, { shopId: c.shopId, channel });
      // Audit the rotation event only — never the code itself.
      await audit(client, c, 'communication.deep_link_rotate', 'shop_channel', row.id, {
        channel,
      });
      return { channel: channelView(row, { owner: true }) };
    }, { mutation: true, ownerOnly: true }),
  );
}

// Owner Telegram linking is registered inside registerCommunicationRoutes
// via the route below (kept separate for readability).
export function registerTelegramOwnerLinkRoute(app, ctx) {
  const { shopRoute } = ctx;
  const config = ctx.telegram?.config ?? telegramConfig();
  app.post(
    '/shops/:shopId/communication/channels/telegram/owner-link',
    shopRoute(async (client, c) => {
      const { code, expiresAt } = await createOwnerLinkCode(client, {
        shopId: c.shopId, userId: c.userId,
      });
      return {
        ownerLinkCode: code,
        deepLink: telegramDeepLink(config, code),
        expiresAt: expiresAt.toISOString(),
      };
    }, { mutation: true, ownerOnly: true }),
  );
}
