import {
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// DB-02 — AUTH domain.
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

// RLS: SELF
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    displayName: text('display_name'),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    check('users_status_check', sql`${t.status} IN ('active', 'suspended', 'deleted')`),
  ],
);

// RLS: PLATFORM. Firebase UID is never trusted directly for tenant
// authorization; it maps to the internal user row.
export const userIdentities = pgTable(
  'user_identities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    provider: text('provider').notNull(),
    providerUid: text('provider_uid').notNull(),
    createdAt: ts('created_at'),
  },
  (t) => [unique('user_identities_provider_uid_unique').on(t.provider, t.providerUid)],
);
