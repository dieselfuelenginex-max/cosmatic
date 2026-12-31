import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './auth.js';
import { shops } from './tenancy.js';

// 0024 — Communication Phase 1 core. Shop-owned tables carry
// shop_id + UNIQUE(shop_id,id) + composite FKs and FORCE RLS
// tenant policy in the migration; webhook_events is
// platform-scoped (platform-admin-only RLS, payload hash only).
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const channelCheck = (col) => sql`${col} IN ('telegram','messenger')`;

export const shopChannels = pgTable(
  'shop_channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull().references(() => shops.id, { onDelete: 'restrict' }),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('disabled'),
    deepLinkCode: text('deep_link_code').unique(),
    pageId: text('page_id').unique(),
    pageTokenEncrypted: text('page_token_encrypted'),
    settings: jsonb('settings').notNull().default(sql`'{}'::jsonb`),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('shop_channels_shop_channel_unique').on(t.shopId, t.channel),
    unique('shop_channels_shop_id_unique').on(t.shopId, t.id),
    index('shop_channels_shop_idx').on(t.shopId, t.channel),
    check('shop_channels_channel_check', channelCheck(t.channel)),
    check('shop_channels_status_check',
      sql`${t.status} IN ('disabled','enabled','disconnected','error')`),
  ],
);

export const channelIdentities = pgTable(
  'channel_identities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull().references(() => shops.id, { onDelete: 'restrict' }),
    channel: text('channel').notNull(),
    externalUserId: text('external_user_id').notNull(),
    role: text('role').notNull().default('customer'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'restrict' }),
    displayName: text('display_name'),
    metadata: jsonb('metadata').notNull().default(sql`'{}'::jsonb`),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('channel_identities_shop_id_unique').on(t.shopId, t.id),
    unique('channel_identities_external_unique').on(t.shopId, t.channel, t.externalUserId),
    foreignKey({
      columns: [t.shopId, t.channel],
      foreignColumns: [shopChannels.shopId, shopChannels.channel],
      name: 'channel_identities_channel_fk',
    }).onDelete('restrict'),
    index('channel_identities_shop_idx').on(t.shopId, t.channel, t.role),
    check('channel_identities_channel_check', channelCheck(t.channel)),
    check('channel_identities_role_check', sql`${t.role} IN ('customer','owner')`),
  ],
);

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull().references(() => shops.id, { onDelete: 'restrict' }),
    channel: text('channel').notNull(),
    identityId: uuid('identity_id').notNull(),
    status: text('status').notNull().default('open'),
    unreadCount: integer('unread_count').notNull().default(0),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('conversations_shop_id_unique').on(t.shopId, t.id),
    foreignKey({
      columns: [t.shopId, t.identityId],
      foreignColumns: [channelIdentities.shopId, channelIdentities.id],
      name: 'conversations_identity_fk',
    }).onDelete('restrict'),
    uniqueIndex('conversations_one_active_per_identity')
      .on(t.shopId, t.identityId)
      .where(sql`${t.status} <> 'closed'`),
    index('conversations_shop_status_idx').on(t.shopId, t.status, t.lastMessageAt),
    check('conversations_channel_check', channelCheck(t.channel)),
    check('conversations_status_check', sql`${t.status} IN ('open','handoff','closed')`),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull().references(() => shops.id, { onDelete: 'restrict' }),
    conversationId: uuid('conversation_id').notNull(),
    channel: text('channel').notNull(),
    direction: text('direction').notNull(),
    senderType: text('sender_type').notNull(),
    body: text('body').notNull(),
    providerMessageId: text('provider_message_id'),
    status: text('status').notNull().default('received'),
    metadata: jsonb('metadata').notNull().default(sql`'{}'::jsonb`),
    createdAt: ts('created_at'),
  },
  (t) => [
    unique('messages_shop_id_unique').on(t.shopId, t.id),
    foreignKey({
      columns: [t.shopId, t.conversationId],
      foreignColumns: [conversations.shopId, conversations.id],
      name: 'messages_conversation_fk',
    }).onDelete('restrict'),
    uniqueIndex('messages_provider_id_unique')
      .on(t.shopId, t.channel, t.providerMessageId)
      .where(sql`${t.providerMessageId} IS NOT NULL`),
    index('messages_conversation_idx').on(t.shopId, t.conversationId, t.createdAt),
    check('messages_channel_check', channelCheck(t.channel)),
    check('messages_direction_check', sql`${t.direction} IN ('inbound','outbound')`),
    check('messages_sender_type_check',
      sql`${t.senderType} IN ('customer','ai','human','system')`),
    check('messages_status_check',
      sql`${t.status} IN ('received','queued','sent','failed')`),
  ],
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    shopId: uuid('shop_id').references(() => shops.id, { onDelete: 'restrict' }),
    payloadHash: text('payload_hash').notNull(),
    status: text('status').notNull().default('received'),
    errorCode: text('error_code'),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: ts('created_at'),
  },
  (t) => [
    unique('webhook_events_provider_event_unique').on(t.provider, t.providerEventId),
    index('webhook_events_shop_idx').on(t.shopId, t.createdAt),
    index('webhook_events_status_idx').on(t.status, t.createdAt),
    check('webhook_events_provider_check', channelCheck(t.provider)),
    check('webhook_events_status_check',
      sql`${t.status} IN ('received','processed','failed','ignored')`),
  ],
);

export const communicationDeliveryLogs = pgTable(
  'communication_delivery_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').notNull().references(() => shops.id, { onDelete: 'restrict' }),
    channel: text('channel').notNull(),
    kind: text('kind').notNull(),
    recipientIdentityId: uuid('recipient_identity_id'),
    conversationId: uuid('conversation_id'),
    payload: jsonb('payload').notNull().default(sql`'{}'::jsonb`),
    dedupeKey: text('dedupe_key'),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextRetryAt: ts('next_retry_at'),
    lastError: text('last_error'),
    providerMessageId: text('provider_message_id'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('communication_delivery_shop_id_unique').on(t.shopId, t.id),
    foreignKey({
      columns: [t.shopId, t.recipientIdentityId],
      foreignColumns: [channelIdentities.shopId, channelIdentities.id],
      name: 'communication_delivery_recipient_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.shopId, t.conversationId],
      foreignColumns: [conversations.shopId, conversations.id],
      name: 'communication_delivery_conversation_fk',
    }).onDelete('restrict'),
    uniqueIndex('communication_delivery_dedupe_unique')
      .on(t.shopId, t.dedupeKey)
      .where(sql`${t.dedupeKey} IS NOT NULL`),
    index('communication_delivery_shop_idx').on(t.shopId, t.createdAt),
    check('communication_delivery_channel_check', channelCheck(t.channel)),
    check('communication_delivery_kind_check',
      sql`${t.kind} IN ('order_notification','owner_notification','message_reply','generic')`),
    check('communication_delivery_status_check',
      sql`${t.status} IN ('pending','sending','sent','failed','dead')`),
  ],
);
