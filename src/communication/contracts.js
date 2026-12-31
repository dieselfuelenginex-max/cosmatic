import { z } from 'zod';
import { ServiceError } from '../services/errors.js';

/**
 * Communication contracts (Phase 1). Provider adapters (Telegram
 * Phase 2, Messenger Phase 3) normalize inbound payloads into
 * NormalizedMessage; the core never sees raw provider shapes.
 */

export const CHANNELS = Object.freeze(['telegram', 'messenger']);
export const CHANNEL_STATUSES = Object.freeze(
  ['disabled', 'enabled', 'disconnected', 'error'],
);
export const CONVERSATION_STATUSES = Object.freeze(['open', 'handoff', 'closed']);
export const DELIVERY_KINDS = Object.freeze(
  ['order_notification', 'owner_notification', 'message_reply', 'generic'],
);
export const DELIVERY_STATUSES = Object.freeze(
  ['pending', 'sending', 'sent', 'failed', 'dead'],
);
export const WEBHOOK_EVENT_STATUSES = Object.freeze(
  ['received', 'processed', 'failed', 'ignored'],
);

export const channelSchema = z.enum(CHANNELS);

/** Owner-editable per-channel settings; unknown keys are rejected. */
export const channelSettingsSchema = z.object({
  notificationsEnabled: z.boolean().optional(),
  ownerNotificationsEnabled: z.boolean().optional(),
  autoreplyEnabled: z.boolean().optional(),
}).strict();

export const DEFAULT_CHANNEL_SETTINGS = Object.freeze({
  notificationsEnabled: true,
  ownerNotificationsEnabled: true,
  autoreplyEnabled: false,
});

/**
 * Normalized inbound message from any provider adapter.
 * shopId is deliberately absent: the shop is resolved server-side
 * from the deep-link code / page_id mapping, never from payload.
 */
export const normalizedMessageSchema = z.object({
  channel: channelSchema,
  providerEventId: z.string().min(1).max(200),
  providerMessageId: z.string().min(1).max(200).optional(),
  externalUserId: z.string().min(1).max(200),
  externalChatId: z.string().min(1).max(200).optional(),
  displayName: z.string().max(200).optional(),
  text: z.string().max(10000),
  // Deep-link payload (Telegram /start <code>); routing hint only.
  deepLinkCode: z.string().min(22).max(128).optional(),
  pageId: z.string().min(1).max(200).optional(),
  receivedAt: z.string().datetime().optional(),
}).strict();

export function validateNormalizedMessage(input) {
  const result = normalizedMessageSchema.safeParse(input);
  if (!result.success) {
    const detail = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new ServiceError('VALIDATION', `invalid normalized message: ${detail}`);
  }
  return result.data;
}

export function assertChannel(channel) {
  if (!CHANNELS.includes(channel)) {
    throw new ServiceError('VALIDATION', `unknown channel: ${channel}`);
  }
  return channel;
}
