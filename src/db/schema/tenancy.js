import {
  bigint,
  boolean,
  char,
  check,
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
import { currencies } from './iso.js';
import { users } from './auth.js';

// DB-02 — TEN + PADM domains.
const ts = (name) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

// RLS: TENANT (id = app.shop_id). Currency immutable after creation
// (OD-04) — enforced in application layer + audit; no DB trigger in
// Slice 1 because platform-admin correction before financial
// activity must remain possible.
export const shops = pgTable(
  'shops',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    currencyCode: char('currency_code', { length: 3 })
      .notNull()
      .references(() => currencies.code, { onDelete: 'restrict' }),
    status: text('status').notNull().default('active'),
    // Phase 2A storefront payment accounts (migration 0013):
    // { kbzpay: {name, phone} | null, wavepay: {name, phone} | null },
    // shape validated with Zod in the application layer.
    paymentInfo: jsonb('payment_info').notNull().default(sql`'{}'::jsonb`),
    // Shop branding (migration 0021): public display URLs (R2 or
    // owner-supplied http(s) URL); *_object_key tracks uploaded R2
    // objects for cleanup. NULL = initial-letter fallback in UI.
    logoUrl: text('logo_url'),
    bannerUrl: text('banner_url'),
    logoObjectKey: text('logo_object_key'),
    bannerObjectKey: text('banner_object_key'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    check('shops_status_check', sql`${t.status} IN ('active', 'suspended', 'closed')`),
  ],
);

// RLS: TENANT. Exactly one active OWNER per shop (OD-07).
export const shopMembers = pgTable(
  'shop_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    status: text('status').notNull().default('active'),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    createdAt: ts('created_at'),
  },
  (t) => [
    unique('shop_members_shop_user_unique').on(t.shopId, t.userId),
    unique('shop_members_shop_id_unique').on(t.shopId, t.id),
    uniqueIndex('shop_members_one_active_owner')
      .on(t.shopId)
      .where(sql`${t.role} = 'OWNER' AND ${t.status} = 'active'`),
    index('shop_members_user_idx').on(t.userId),
    check('shop_members_role_check', sql`${t.role} IN ('OWNER', 'MANAGER')`),
    check(
      'shop_members_status_check',
      sql`${t.status} IN ('active', 'invited', 'removed')`,
    ),
  ],
);

// RLS: TENANT. One settings row per shop; shape validated with Zod
// in the application layer.
export const shopSettings = pgTable(
  'shop_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .unique()
      .references(() => shops.id, { onDelete: 'restrict' }),
    settings: jsonb('settings').notNull().default(sql`'{}'::jsonb`),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    updatedAt: ts('updated_at'),
  },
  (t) => [unique('shop_settings_shop_id_unique').on(t.shopId, t.id)],
);

// RLS: PLATFORM. Separate from shop membership.
export const platformAdmins = pgTable(
  'platform_admins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    status: text('status').notNull().default('active'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    // TOTP MFA (migration 0016). Secret is AES-256-GCM ciphertext
    // (MFA_ENCRYPTION_KEY) in production — never plaintext there.
    mfaSecretEncrypted: text('mfa_secret_encrypted'),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaEnabledAt: timestamp('mfa_enabled_at', { withTimezone: true }),
    mfaLastCounter: bigint('mfa_last_counter', { mode: 'number' }),
    // Persisted MFA lockout (migration 0018): 5 consecutive
    // failures lock verification for 15 minutes.
    mfaFailedAttempts: integer('mfa_failed_attempts').notNull().default(0),
    mfaLockedUntil: timestamp('mfa_locked_until', { withTimezone: true }),
    createdAt: ts('created_at'),
  },
  (t) => [
    uniqueIndex('platform_admins_one_active_per_user')
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
    check(
      'platform_admins_role_check',
      sql`${t.role} IN ('super_admin', 'catalog_admin', 'support')`,
    ),
    check('platform_admins_status_check', sql`${t.status} IN ('active', 'revoked')`),
  ],
);

// RLS: TENANT. Invite tokens stored only as SHA-256 hashes
// (migration 0016); plaintext is delivered out-of-band / by the
// future email adapter and returned by the API only in non-prod.
export const shopInvites = pgTable(
  'shop_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('MANAGER'),
    tokenHash: text('token_hash').notNull().unique(),
    status: text('status').notNull().default('pending'),
    invitedByUserId: uuid('invited_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    unique('shop_invites_shop_id_unique').on(t.shopId, t.id),
    uniqueIndex('shop_invites_one_pending_per_email')
      .on(t.shopId, sql`lower(${t.email})`)
      .where(sql`${t.status} = 'pending'`),
    index('shop_invites_shop_status_idx').on(t.shopId, t.status, t.expiresAt),
    check('shop_invites_role_check', sql`${t.role} IN ('MANAGER')`),
    check(
      'shop_invites_status_check',
      sql`${t.status} IN ('pending', 'accepted', 'revoked', 'expired')`,
    ),
  ],
);

// RLS: TENANT. AI provider stays NULL (disabled) until the owner
// selects one (migration 0016, spec §5.12).
export const shopAiSettings = pgTable(
  'shop_ai_settings',
  {
    shopId: uuid('shop_id')
      .primaryKey()
      .references(() => shops.id, { onDelete: 'restrict' }),
    enabled: boolean('enabled').notNull().default(false),
    provider: text('provider'),
    model: text('model'),
    dailyMessageLimit: integer('daily_message_limit'),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    check(
      'shop_ai_settings_limit_check',
      sql`${t.dailyMessageLimit} IS NULL OR ${t.dailyMessageLimit} >= 0`,
    ),
  ],
);

// RLS: PLATFORM (migration 0018). One-time MFA recovery codes,
// SHA-256 hashes only; used_at stamps single-use consumption.
// No cosmatic_readonly grant.
export const platformAdminMfaRecoveryCodes = pgTable(
  'platform_admin_mfa_recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    platformAdminId: uuid('platform_admin_id')
      .notNull()
      .references(() => platformAdmins.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: ts('created_at'),
  },
  (t) => [
    unique('platform_admin_mfa_recovery_codes_unique').on(
      t.platformAdminId,
      t.codeHash,
    ),
  ],
);
