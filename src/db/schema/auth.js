import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// AUTH domain (DB-02 + 0014 first-party auth).
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const tsOpt = (name) => timestamp(name, { withTimezone: true });

// RLS: SELF or platform. email/password_hash/email_verified_at are
// nullable for legacy (pre-0014) rows until password setup completes.
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    displayName: text('display_name'),
    phone: text('phone'),
    email: text('email'),
    emailVerifiedAt: tsOpt('email_verified_at'),
    passwordHash: text('password_hash'),
    passwordChangedAt: tsOpt('password_changed_at'),
    status: text('status').notNull().default('active'),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    check('users_status_check', sql`${t.status} IN ('active', 'suspended', 'deleted')`),
    check(
      'users_email_lowercase_check',
      sql`${t.email} IS NULL OR (${t.email} = lower(${t.email}) AND length(${t.email}) BETWEEN 3 AND 254)`,
    ),
    uniqueIndex('users_email_lower_unique')
      .on(sql`lower(${t.email})`)
      .where(sql`${t.email} IS NOT NULL`),
  ],
);

// RLS: PLATFORM. Legacy external identities, retained for
// traceability and possible future providers. Not a runtime login
// path anymore; never trusted directly for tenant authorization.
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

// RLS: PLATFORM. Opaque sessions; SHA-256 hashes only, never raw
// cookie/CSRF secrets.
export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    csrfTokenHash: text('csrf_token_hash').notNull(),
    createdAt: ts('created_at'),
    lastSeenAt: ts('last_seen_at'),
    expiresAt: tsOpt('expires_at').notNull(),
    revokedAt: tsOpt('revoked_at'),
    userAgent: text('user_agent'),
  },
  (t) => [
    check('user_sessions_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`),
    index('user_sessions_user_idx').on(t.userId),
    index('user_sessions_expires_idx').on(t.expiresAt),
  ],
);

// RLS: PLATFORM. One-time email-verification / password-reset
// tokens; SHA-256 hashes only.
export const authTokens = pgTable(
  'auth_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: ts('created_at'),
    expiresAt: tsOpt('expires_at').notNull(),
    consumedAt: tsOpt('consumed_at'),
  },
  (t) => [
    check(
      'auth_tokens_purpose_check',
      sql`${t.purpose} IN ('email_verification', 'password_reset')`,
    ),
    check('auth_tokens_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`),
    index('auth_tokens_user_purpose_idx').on(t.userId, t.purpose),
    index('auth_tokens_expires_idx').on(t.expiresAt),
  ],
);

// RLS: PLATFORM. Shared fixed-window rate-limit buckets;
// bucket_key is a SHA-256 hash of scope+identifier.
export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    bucketKey: text('bucket_key').notNull(),
    windowStart: tsOpt('window_start').notNull(),
    hitCount: integer('hit_count').notNull().default(1),
    expiresAt: tsOpt('expires_at').notNull(),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    primaryKey({ columns: [t.bucketKey, t.windowStart] }),
    check('rate_limit_buckets_count_check', sql`${t.hitCount} > 0`),
    index('rate_limit_buckets_expires_idx').on(t.expiresAt),
  ],
);
