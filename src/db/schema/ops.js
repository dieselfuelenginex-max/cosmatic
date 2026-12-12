import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './auth.js';
import { shops } from './tenancy.js';

// DB-08 — AUD + PADM-OPS.
// audit_logs: append-only. App role INSERT + SELECT; SELECT is
// shop-scoped (own shop rows) or platform context. Platform rows
// (shop_id NULL) are visible only in platform context.
// system_events / idempotency_keys: PLATFORM class.
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id').references(() => shops.id, {
      onDelete: 'restrict',
    }),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    beforeData: jsonb('before_data'),
    afterData: jsonb('after_data'),
    requestId: text('request_id'),
    createdAt: ts('created_at'),
  },
  (t) => [
    index('audit_logs_shop_created_idx').on(t.shopId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
  ],
);

export const systemEvents = pgTable(
  'system_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventType: text('event_type').notNull(),
    severity: text('severity').notNull(),
    source: text('source').notNull(),
    payload: jsonb('payload').notNull().default(sql`'{}'::jsonb`),
    correlationId: text('correlation_id'),
    createdAt: ts('created_at'),
  },
  (t) => [
    index('system_events_type_created_idx').on(t.eventType, t.createdAt),
    index('system_events_severity_created_idx').on(t.severity, t.createdAt),
    check(
      'system_events_severity_check',
      sql`${t.severity} IN ('info', 'warning', 'error', 'critical')`,
    ),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scope: text('scope').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    createdAt: ts('created_at'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    unique('idempotency_keys_scope_key_unique').on(t.scope, t.idempotencyKey),
    index('idempotency_keys_expires_idx').on(t.expiresAt),
  ],
);
