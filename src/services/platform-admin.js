import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { ServiceError } from './errors.js';
import { writeAuditLog } from './audit.js';
import {
  createSubscriptionInvoice,
  recordSubscriptionPayment,
} from './subscriptions.js';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  mfaCookieKey,
  otpauthUrl,
  verifyTotp,
} from './totp.js';
import { withTenantContext } from '../db/tenant-context.js';

/**
 * Platform administration (spec §5.2, §5.10, §5.11, §3.4).
 * Every function assumes a platform-context transaction and an
 * already-verified active platform_admins row (platformRoute).
 * Privileged mutations write audit_logs in the same transaction.
 * Destructive actions additionally require MFA when the admin has
 * it enabled: a valid `x-mfa-code` header, or the short-lived
 * signed cookie issued by POST /platform/mfa/challenge.
 *
 * Existing POST /platform/categories|brands|products live in
 * routes.js and are NOT duplicated here; this module adds the
 * missing read/update/archive + variants/ingredients surface.
 */

/**
 * Platform permission matrix (P0-2 / audit BE-02). Enforced
 * server-side on EVERY platform route: platformRoute(fn,
 * permission) in src/api/context.js looks the caller's role up in
 * platform_admins (active rows only — a role claimed by the
 * client, in a header or body, is never read) and default-denies
 * when the permission is missing, unknown, or not granted to the
 * role. super_admin holds '*'; every other permission below is
 * granted explicitly per role, so shops.write / billing.write /
 * subscriptions.write / admins.* are super_admin-only by
 * construction. `mfa.self` lets every active admin manage their
 * own MFA enrollment/challenge/recovery codes.
 */
export const PLATFORM_PERMISSIONS = Object.freeze([
  'overview.read',
  'shops.read',
  'shops.write',
  'catalog.read',
  'catalog.write',
  'subscriptions.read',
  'subscriptions.write',
  'billing.read',
  'billing.write',
  'admins.read',
  'admins.write',
  'audit.read',
  'events.read',
  'mfa.self',
]);

export const PLATFORM_PERMISSION_MATRIX = Object.freeze({
  super_admin: Object.freeze(['*']),
  catalog_admin: Object.freeze([
    'overview.read',
    'shops.read',
    'catalog.read',
    'catalog.write',
    'audit.read',
    'events.read',
    'mfa.self',
  ]),
  support: Object.freeze([
    'overview.read',
    'shops.read',
    'catalog.read',
    'subscriptions.read',
    'audit.read',
    'events.read',
    'mfa.self',
  ]),
});

/** Default-deny permission check; unknown role/permission = false. */
export function hasPlatformPermission(role, permission) {
  if (!permission || !PLATFORM_PERMISSIONS.includes(permission)) return false;
  const granted = PLATFORM_PERMISSION_MATRIX[role];
  if (!granted) return false;
  return granted.includes('*') || granted.includes(permission);
}

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
const num = (value) => (value === null || value === undefined ? null : Number(value));

async function auditPlatform(client, actorUserId, action, entityType, entityId, afterData, shopId = null) {
  await writeAuditLog(client, {
    shopId,
    actorUserId,
    action,
    entityType,
    entityId,
    afterData,
  });
}

// ---------------------------------------------------------------- MFA
//
// P0-5 / audit BE-04 hardening:
//  - Persisted failed-attempt lockout (migration 0018):
//    MFA_MAX_FAILED_ATTEMPTS consecutive failures lock MFA
//    verification for MFA_LOCKOUT_MS. State lives on the
//    platform_admins row, so recreating a session (or using a
//    second session) does not reset it; only a successful
//    verification, lock expiry, recovery-code use, or a
//    super_admin reset clears it.
//  - Rate limit: every code/recovery attempt (enroll-verify,
//    challenge, recovery regenerate, x-mfa-code header) first
//    passes the shared Postgres limiter, scope 'mfaVerify',
//    keyed by user + IP (src/auth/rate-limit.js).
//  - One-time recovery codes: issued once at enrollment
//    verification (and on regenerate), stored only as SHA-256
//    hashes, single-use, accepted at POST /platform/mfa/challenge
//    in place of a TOTP code. If codes are also lost, another
//    super_admin can reset the admin's MFA
//    (POST /platform/admins/:userId/mfa/reset, admins.write +
//    actor MFA gate, audited) — there is no self-service bypass.
//  - Failure/success/lockout/recovery/reset are audited. A failed
//    verification throws a tagged error (err.mfaFailureReason);
//    platformRoute catches it AFTER the request transaction has
//    rolled back and records the failure in its own committed
//    transaction (recordMfaFailure). Recording inside the
//    caller's transaction would roll back with the rejected
//    request — exactly how the old code lost every failure
//    signal — and nesting a second pool transaction inside the
//    first would deadlock on row locks / single-connection pools.
//  - Challenge cookie matches the session cookie: production
//    SameSite=None; Secure (cross-site frontend), dev SameSite=Lax.

export const MFA_MAX_FAILED_ATTEMPTS = 5;
export const MFA_LOCKOUT_MS = 15 * 60 * 1000;
export const MFA_RECOVERY_CODE_COUNT = 8;

async function getAdminRow(client, userId, { forUpdate = false } = {}) {
  const { rows } = await client.query(
    `SELECT id, user_id, role, status, mfa_secret_encrypted,
            mfa_enabled, mfa_enabled_at, mfa_last_counter,
            mfa_failed_attempts, mfa_locked_until
       FROM platform_admins
      WHERE user_id = $1 AND status = 'active'
      ${forUpdate ? 'FOR UPDATE' : ''}`,
    [userId],
  );
  if (rows.length === 0) {
    throw new ServiceError('FORBIDDEN', 'platform admin access required');
  }
  return rows[0];
}

function assertMfaNotLocked(admin, now = new Date()) {
  if (admin.mfa_locked_until && new Date(admin.mfa_locked_until) > now) {
    throw new ServiceError(
      'RATE_LIMITED',
      'MFA is temporarily locked after repeated failures; try again later',
    );
  }
}

/**
 * Record one failed MFA attempt in its own committed platform
 * transaction and audit it. Engages the lockout at the threshold.
 * Called by platformRoute after the failed request's transaction
 * rolled back. The increment is one atomic UPDATE (no read-modify
 * -write race); an expired lock resets the count first. Never
 * throws: bookkeeping failure must not mask the original 403,
 * but it is logged loudly.
 */
export async function recordMfaFailure(pool, userId, reason) {
  if (!pool) return;
  try {
    await withTenantContext(
      pool,
      { userId, isPlatformAdmin: true },
      async (client) => {
        const { rows } = await client.query(
          `UPDATE platform_admins
              SET mfa_failed_attempts =
                    (CASE WHEN mfa_locked_until IS NOT NULL
                           AND mfa_locked_until <= now()
                          THEN 0 ELSE mfa_failed_attempts END) + 1,
                  mfa_locked_until =
                    CASE WHEN (CASE WHEN mfa_locked_until IS NOT NULL
                                     AND mfa_locked_until <= now()
                                    THEN 0 ELSE mfa_failed_attempts END) + 1
                              >= $2
                         THEN now() + ($3::int * interval '1 millisecond')
                         ELSE NULL END
            WHERE user_id = $1 AND status = 'active'
            RETURNING id, mfa_failed_attempts, mfa_locked_until`,
          [userId, MFA_MAX_FAILED_ATTEMPTS, MFA_LOCKOUT_MS],
        );
        if (rows.length === 0) return;
        const admin = rows[0];
        await auditPlatform(
          client, userId,
          admin.mfa_locked_until ? 'platform.mfa_lockout' : 'platform.mfa_failure',
          'platform_admin', admin.id,
          { reason, failedAttempts: Number(admin.mfa_failed_attempts) },
        );
      },
    );
  } catch (err) {
    console.error('MFA failure recording failed', err?.message);
  }
}

function mfaFailureError(message, reason) {
  const err = new ServiceError('FORBIDDEN', message);
  err.mfaFailureReason = reason;
  return err;
}

/** Clear failure state after a successful verification. */
async function clearMfaFailures(client, adminId) {
  await client.query(
    `UPDATE platform_admins
        SET mfa_failed_attempts = 0, mfa_locked_until = NULL
      WHERE id = $1`,
    [adminId],
  );
}

/**
 * Verify a TOTP code against the admin row (already read inside
 * `client`'s transaction). On success: advances the replay
 * counter (conditionally, so a concurrent use of the same code
 * loses) and clears failure state, in the caller's transaction.
 * On failure: throws a tagged error; platformRoute records the
 * failure after rollback (see recordMfaFailure).
 */
async function verifyAdminCode(client, admin, code) {
  assertMfaNotLocked(admin);
  if (!admin.mfa_secret_encrypted) {
    throw new ServiceError('FORBIDDEN', 'MFA is not enrolled');
  }
  const secret = decryptTotpSecret(admin.mfa_secret_encrypted);
  const counter = verifyTotp(secret, code);
  if (counter === null) {
    throw mfaFailureError('invalid MFA code', 'invalid_code');
  }
  if (
    admin.mfa_last_counter !== null &&
    counter <= Number(admin.mfa_last_counter)
  ) {
    throw mfaFailureError('MFA code already used', 'replayed_code');
  }
  // RETURNING + rows.length, not rowCount: the PGlite test
  // adapter does not populate rowCount.
  const { rows: updated } = await client.query(
    `UPDATE platform_admins
        SET mfa_last_counter = $2, mfa_failed_attempts = 0,
            mfa_locked_until = NULL
      WHERE id = $1
        AND (mfa_last_counter IS NULL OR mfa_last_counter < $2)
      RETURNING id`,
    [admin.id, counter],
  );
  if (updated.length === 0) {
    throw mfaFailureError('MFA code already used', 'replayed_code');
  }
  return counter;
}

// ------------------------------------------------------- recovery codes

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRecoveryCode() {
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

function normalizeRecoveryCode(code) {
  return String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function recoveryCodeHash(code) {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}

function isRecoveryCodeShape(code) {
  const normalized = normalizeRecoveryCode(code);
  return normalized.length === 12 && !/^\d{6}$/.test(String(code ?? '').trim());
}

/**
 * Replace all recovery codes with a fresh set; returns the
 * plaintext codes ONCE (only hashes are stored). Caller audits.
 */
async function issueRecoveryCodes(client, adminId) {
  await client.query(
    'DELETE FROM platform_admin_mfa_recovery_codes WHERE platform_admin_id = $1',
    [adminId],
  );
  const codes = [];
  for (let i = 0; i < MFA_RECOVERY_CODE_COUNT; i += 1) {
    const code = generateRecoveryCode();
    codes.push(code);
    await client.query(
      `INSERT INTO platform_admin_mfa_recovery_codes
         (platform_admin_id, code_hash) VALUES ($1, $2)`,
      [adminId, recoveryCodeHash(code)],
    );
  }
  return codes;
}

/**
 * Consume a recovery code (single-use). Returns true when a live
 * code matched; the used_at stamp and failure-state clear commit
 * with the caller's transaction.
 */
async function consumeRecoveryCode(client, admin, code) {
  const { rows: consumedRows } = await client.query(
    `UPDATE platform_admin_mfa_recovery_codes
        SET used_at = now()
      WHERE platform_admin_id = $1 AND code_hash = $2 AND used_at IS NULL
      RETURNING id`,
    [admin.id, recoveryCodeHash(code)],
  );
  if (consumedRows.length === 0) return false;
  await clearMfaFailures(client, admin.id);
  return true;
}

/**
 * Verify either a TOTP code or a recovery code for challenge /
 * regenerate flows. Recovery use is audited by the caller via the
 * returned method.
 */
async function verifyAdminProof(client, admin, code) {
  assertMfaNotLocked(admin);
  if (isRecoveryCodeShape(code)) {
    if (!admin.mfa_enabled) {
      throw new ServiceError('FORBIDDEN', 'MFA is not enabled for this admin');
    }
    const consumed = await consumeRecoveryCode(client, admin, code);
    if (!consumed) {
      throw mfaFailureError('invalid MFA code', 'invalid_recovery_code');
    }
    return 'recovery_code';
  }
  await verifyAdminCode(client, admin, code);
  return 'totp';
}

export async function enrollMfa(client, { userId, account, currentCode }) {
  const admin = await getAdminRow(client, userId);
  if (admin.mfa_enabled) {
    // Rotating an enabled secret requires proving the current one
    // (TOTP or recovery code); lockout applies here too, so enroll
    // is not a lockout bypass.
    await verifyAdminProof(client, admin, currentCode);
  }
  const secret = generateTotpSecret();
  await client.query(
    `UPDATE platform_admins
        SET mfa_secret_encrypted = $2, mfa_enabled = false,
            mfa_enabled_at = NULL, mfa_last_counter = NULL,
            mfa_failed_attempts = 0, mfa_locked_until = NULL
      WHERE id = $1`,
    [admin.id, encryptTotpSecret(secret)],
  );
  // Old recovery codes belong to the old secret; drop them. A
  // fresh set is issued when the new enrollment is verified.
  await client.query(
    'DELETE FROM platform_admin_mfa_recovery_codes WHERE platform_admin_id = $1',
    [admin.id],
  );
  await auditPlatform(client, userId, 'platform.mfa_enroll', 'platform_admin', admin.id, {
    mfaEnabled: false,
  });
  return {
    secret,
    otpauthUrl: otpauthUrl({ secret, account: account ?? userId }),
  };
}

export async function verifyMfaEnrollment(client, { userId, code }) {
  const admin = await getAdminRow(client, userId);
  if (admin.mfa_enabled) {
    throw new ServiceError('INVALID_TRANSITION', 'MFA is already enabled');
  }
  await verifyAdminCode(client, admin, code);
  await client.query(
    `UPDATE platform_admins
        SET mfa_enabled = true, mfa_enabled_at = now()
      WHERE id = $1`,
    [admin.id],
  );
  const recoveryCodes = await issueRecoveryCodes(client, admin.id);
  await auditPlatform(client, userId, 'platform.mfa_enable', 'platform_admin', admin.id, {
    mfaEnabled: true,
    recoveryCodesIssued: recoveryCodes.length,
  });
  // Plaintext recovery codes are returned exactly once, here.
  return { mfaEnabled: true, recoveryCodes };
}

const MFA_COOKIE_NAME = 'cosmatic_mfa';
const MFA_COOKIE_TTL_MS = 15 * 60 * 1000;

function signMfaCookie(admin, expiresAt) {
  const payload = `${admin.user_id}.${expiresAt}`;
  const signature = createHmac('sha256', mfaCookieKey(admin.mfa_secret_encrypted))
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function hasValidMfaCookie(req, admin) {
  const header = req?.get?.('cookie') ?? req?.headers?.cookie ?? '';
  const match = new RegExp(`(?:^|;\\s*)${MFA_COOKIE_NAME}=([^;]+)`).exec(header);
  if (!match) return false;
  const [userId, expiresAt, signature] = decodeURIComponent(match[1]).split('.');
  if (userId !== admin.user_id || !expiresAt || !signature) return false;
  if (Number(expiresAt) <= Date.now()) return false;
  const expected = createHmac('sha256', mfaCookieKey(admin.mfa_secret_encrypted))
    .update(`${userId}.${expiresAt}`)
    .digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function setMfaCookie(req, admin) {
  const expiresAt = Date.now() + MFA_COOKIE_TTL_MS;
  const value = signMfaCookie(admin, expiresAt);
  // Match the session cookie (src/auth/session.js): production is
  // cross-site, so SameSite=None; Secure or the browser will not
  // send the cookie on cross-site POSTs; dev stays Lax.
  const production = process.env.NODE_ENV === 'production';
  const attrs = production ? 'SameSite=None; Secure' : 'SameSite=Lax';
  req?.res?.setHeader?.(
    'Set-Cookie',
    `${MFA_COOKIE_NAME}=${encodeURIComponent(value)}; Path=/platform; HttpOnly; ${attrs}; Max-Age=${MFA_COOKIE_TTL_MS / 1000}`,
  );
  return expiresAt;
}

/** POST /platform/mfa/challenge — sets the signed MFA cookie. */
export async function challengeMfa(client, { userId, code, req }) {
  const admin = await getAdminRow(client, userId);
  if (!admin.mfa_enabled) {
    throw new ServiceError('FORBIDDEN', 'MFA is not enabled for this admin');
  }
  const method = await verifyAdminProof(client, admin, code);
  await auditPlatform(
    client, userId,
    method === 'recovery_code'
      ? 'platform.mfa_recovery_used'
      : 'platform.mfa_challenge',
    'platform_admin', admin.id, { method },
  );
  const expiresAt = setMfaCookie(req, admin);
  return { verified: true, verifiedUntil: new Date(expiresAt).toISOString(), method };
}

/**
 * POST /platform/mfa/recovery-codes — replace the recovery set.
 * Requires a fresh TOTP or recovery-code proof; returns the new
 * plaintext codes once and invalidates every previous code.
 */
export async function regenerateRecoveryCodes(client, { userId, code }) {
  const admin = await getAdminRow(client, userId);
  if (!admin.mfa_enabled) {
    throw new ServiceError('FORBIDDEN', 'MFA is not enabled for this admin');
  }
  const method = await verifyAdminProof(client, admin, code);
  const recoveryCodes = await issueRecoveryCodes(client, admin.id);
  await auditPlatform(client, userId, 'platform.mfa_recovery_regenerate', 'platform_admin', admin.id, {
    method,
    recoveryCodesIssued: recoveryCodes.length,
  });
  return { recoveryCodes };
}

/**
 * Super-admin MFA reset for another admin who lost both their
 * authenticator and recovery codes. Caller must already hold
 * admins.write (route permission) and pass the actor MFA gate;
 * self-reset is refused (use enroll with a code/recovery code).
 */
export async function resetAdminMfa(client, { actorUserId, targetUserId }) {
  if (targetUserId === actorUserId) {
    throw new ServiceError(
      'FORBIDDEN',
      'you cannot reset your own MFA; use a recovery code or ask another super_admin',
    );
  }
  const { rows } = await client.query(
    `SELECT id FROM platform_admins
      WHERE user_id = $1 AND status = 'active'
      FOR UPDATE`,
    [targetUserId],
  );
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'platform admin not found');
  const target = rows[0];
  await client.query(
    `UPDATE platform_admins
        SET mfa_secret_encrypted = NULL, mfa_enabled = false,
            mfa_enabled_at = NULL, mfa_last_counter = NULL,
            mfa_failed_attempts = 0, mfa_locked_until = NULL
      WHERE id = $1`,
    [target.id],
  );
  await client.query(
    'DELETE FROM platform_admin_mfa_recovery_codes WHERE platform_admin_id = $1',
    [target.id],
  );
  await auditPlatform(client, actorUserId, 'platform.mfa_reset_by_admin', 'platform_admin', target.id, {
    targetUserId,
  });
  return { reset: true, userId: targetUserId };
}

/**
 * Gate for destructive platform actions. No-op until the admin
 * enables MFA; afterwards requires the challenge cookie or a
 * fresh x-mfa-code header (each code is single-use). Header-code
 * attempts are rate-limited by route middleware and
 * failure-recorded like challenge attempts; a valid challenge
 * cookie is not an attempt.
 */
export async function requireMfaIfEnabled(client, { userId, req }) {
  const admin = await getAdminRow(client, userId);
  if (!admin.mfa_enabled) return;
  if (hasValidMfaCookie(req, admin)) return;
  const code = req?.get?.('x-mfa-code') ?? req?.headers?.['x-mfa-code'];
  if (!code) {
    throw new ServiceError(
      'FORBIDDEN',
      'MFA verification required: POST /platform/mfa/challenge or send x-mfa-code',
    );
  }
  await verifyAdminProof(client, admin, code);
}

export async function getMfaStatus(client, { userId }) {
  const admin = await getAdminRow(client, userId);
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM platform_admin_mfa_recovery_codes
      WHERE platform_admin_id = $1 AND used_at IS NULL`,
    [admin.id],
  );
  return {
    mfaEnabled: admin.mfa_enabled,
    mfaEnabledAt: admin.mfa_enabled_at,
    enrolled: Boolean(admin.mfa_secret_encrypted),
    recoveryCodesRemaining: rows[0].n,
    lockedUntil:
      admin.mfa_locked_until && new Date(admin.mfa_locked_until) > new Date()
        ? new Date(admin.mfa_locked_until).toISOString()
        : null,
  };
}

// ------------------------------------------------------------ overview

export async function getOverview(client) {
  const counts = async (table) => {
    const { rows } = await client.query(
      `SELECT status, count(*)::int AS n FROM ${table} GROUP BY status`,
    );
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  };
  const [shops, users, orders, subscriptions] = await Promise.all([
    counts('shops'),
    counts('users'),
    counts('orders'),
    counts('subscriptions'),
  ]);
  const total = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
  const { rows: admins } = await client.query(
    `SELECT count(*)::int AS n FROM platform_admins WHERE status = 'active'`,
  );
  return {
    shops: { total: total(shops), byStatus: shops },
    users: { total: total(users), byStatus: users },
    orders: { total: total(orders), byStatus: orders },
    subscriptions: { total: total(subscriptions), byStatus: subscriptions },
    platformAdmins: admins[0].n,
  };
}

// --------------------------------------------------------------- shops

export async function listShops(client, { search, status, limit, offset }) {
  const pattern = search ? `%${escapeLike(search)}%` : null;
  const { rows } = await client.query(
    `SELECT s.id, s.name, s.slug, s.currency_code, s.status, s.logo_url, s.banner_url, s.created_at,
            owner.user_id AS owner_user_id,
            sub.status AS subscription_status,
            plan.code AS plan_code
       FROM shops s
       LEFT JOIN shop_members owner
         ON owner.shop_id = s.id AND owner.role = 'OWNER' AND owner.status = 'active'
       LEFT JOIN LATERAL (
         SELECT status, plan_id FROM subscriptions
          WHERE shop_id = s.id
            AND status IN ('trialing', 'active', 'past_due')
          ORDER BY created_at DESC LIMIT 1
       ) sub ON true
       LEFT JOIN subscription_plans plan ON plan.id = sub.plan_id
      WHERE ($1::text IS NULL OR s.status = $1)
        AND ($2::text IS NULL OR s.name ILIKE $2 ESCAPE '\\'
             OR s.slug ILIKE $2 ESCAPE '\\')
      ORDER BY s.created_at DESC
      LIMIT $3 OFFSET $4`,
    [status ?? null, pattern, limit, offset],
  );
  const { rows: countRows } = await client.query(
    `SELECT count(*)::int AS total FROM shops s
      WHERE ($1::text IS NULL OR s.status = $1)
        AND ($2::text IS NULL OR s.name ILIKE $2 ESCAPE '\\'
             OR s.slug ILIKE $2 ESCAPE '\\')`,
    [status ?? null, pattern],
  );
  return { shops: rows, total: countRows[0].total, limit, offset };
}

export async function setShopStatus(client, { actorUserId, shopId, status, reason }) {
  const { rows } = await client.query(
    `SELECT id, status FROM shops WHERE id = $1 FOR UPDATE`,
    [shopId],
  );
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'shop not found');
  const before = rows[0].status;
  const updated = await client.query(
    `UPDATE shops SET status = $2, updated_at = now() WHERE id = $1
     RETURNING id, name, slug, currency_code, status, updated_at`,
    [shopId, status],
  );
  await auditPlatform(
    client,
    actorUserId,
    'platform.shop_status',
    'shop',
    shopId,
    { fromStatus: before, status, reason },
    shopId,
  );
  return { shop: updated.rows[0] };
}

// ------------------------------------------------------------- catalog
// Generic helpers over the central-catalog tables. Table/column
// names come only from the fixed config below, never from input.

const CATALOG = {
  categories: {
    table: 'categories',
    entity: 'category',
    fields: {
      name: 'name',
      nameMy: 'name_my',
      slug: 'slug',
      parentId: 'parent_id',
      description: 'description',
      descriptionMy: 'description_my',
      status: 'status',
    },
    searchColumns: ['name', 'slug'],
  },
  brands: {
    table: 'brands',
    entity: 'brand',
    fields: {
      name: 'name',
      nameMy: 'name_my',
      slug: 'slug',
      description: 'description',
      status: 'status',
    },
    searchColumns: ['name', 'slug'],
  },
  products: {
    table: 'products',
    entity: 'product',
    fields: {
      name: 'name',
      nameMy: 'name_my',
      description: 'description',
      descriptionMy: 'description_my',
      categoryId: 'category_id',
      brandId: 'brand_id',
      status: 'status',
    },
    searchColumns: ['name'],
  },
  ingredients: {
    table: 'ingredients',
    entity: 'ingredient',
    fields: {
      name: 'name',
      nameMy: 'name_my',
      description: 'description',
      status: 'status',
    },
    searchColumns: ['name'],
  },
};

export async function listCatalog(client, kind, { search, status, limit, offset }) {
  const config = CATALOG[kind];
  const pattern = search ? `%${escapeLike(search)}%` : null;
  const searchClause = config.searchColumns
    .map((col) => `${col} ILIKE $2 ESCAPE '\\'`)
    .join(' OR ');
  const { rows } = await client.query(
    `SELECT * FROM ${config.table}
      WHERE ($1::text IS NULL OR status = $1)
        AND ($2::text IS NULL OR ${searchClause})
      ORDER BY name LIMIT $3 OFFSET $4`,
    [status ?? null, pattern, limit, offset],
  );
  const { rows: countRows } = await client.query(
    `SELECT count(*)::int AS total FROM ${config.table}
      WHERE ($1::text IS NULL OR status = $1)
        AND ($2::text IS NULL OR ${searchClause})`,
    [status ?? null, pattern],
  );
  return { items: rows, total: countRows[0].total, limit, offset };
}

export async function createIngredient(client, { actorUserId, body }) {
  const { rows } = await client.query(
    `INSERT INTO ingredients (name, name_my, description)
     VALUES ($1, $2, $3) RETURNING *`,
    [body.name, body.nameMy ?? null, body.description ?? null],
  );
  await auditPlatform(client, actorUserId, 'platform.ingredient.create', 'ingredient', rows[0].id, {
    name: body.name,
  });
  return { ingredient: rows[0] };
}

export async function updateCatalog(client, kind, { actorUserId, id, patch }) {
  const config = CATALOG[kind];
  const entries = Object.entries(patch).filter(
    ([key, value]) => value !== undefined && config.fields[key],
  );
  if (entries.length === 0) {
    throw new ServiceError('VALIDATION', 'no updatable fields provided');
  }
  const sets = entries.map(([key], i) => `${config.fields[key]} = $${i + 2}`);
  const values = entries.map(([, value]) => value);
  const { rows } = await client.query(
    `UPDATE ${config.table}
        SET ${sets.join(', ')}, updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [id, ...values],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', `${config.entity} not found`);
  }
  if (kind === 'products' && patch.status === 'archived') {
    await deactivateShopListingsForProduct(client, id);
  }
  await auditPlatform(
    client,
    actorUserId,
    `platform.${config.entity}.update`,
    config.entity,
    id,
    Object.fromEntries(entries),
  );
  return { [config.entity]: rows[0] };
}

/** OD-02: archiving a central product inactivates shop listings. */
async function deactivateShopListingsForProduct(client, productId) {
  await client.query(
    `UPDATE shop_products SET status = 'inactive', updated_at = now()
      WHERE central_product_id = $1 AND status = 'active'`,
    [productId],
  );
}

export async function archiveCatalog(client, kind, { actorUserId, id }) {
  const config = CATALOG[kind];
  const { rows } = await client.query(
    `UPDATE ${config.table}
        SET status = 'archived', updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [id],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', `${config.entity} not found`);
  }
  if (kind === 'products') {
    await deactivateShopListingsForProduct(client, id);
  }
  await auditPlatform(
    client,
    actorUserId,
    `platform.${config.entity}.archive`,
    config.entity,
    id,
    { status: 'archived' },
  );
  return { [config.entity]: rows[0], archived: true };
}

export async function getProductDetail(client, { id }) {
  const { rows } = await client.query(`SELECT * FROM products WHERE id = $1`, [id]);
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'product not found');
  const variants = await client.query(
    `SELECT * FROM product_variants WHERE product_id = $1 ORDER BY name LIMIT 500`,
    [id],
  );
  const ingredients = await client.query(
    `SELECT pi.ingredient_id, pi.display_order, pi.notes,
            i.name, i.name_my, i.status
       FROM product_ingredients pi
       JOIN ingredients i ON i.id = pi.ingredient_id
      WHERE pi.product_id = $1
      ORDER BY pi.display_order, i.name`,
    [id],
  );
  return { product: rows[0], variants: variants.rows, ingredients: ingredients.rows };
}

async function assertProductExists(client, productId) {
  const { rows } = await client.query(`SELECT id FROM products WHERE id = $1`, [productId]);
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'product not found');
}

export async function createVariant(client, { actorUserId, productId, body }) {
  await assertProductExists(client, productId);
  const { rows } = await client.query(
    `INSERT INTO product_variants (product_id, name, sku, barcode, attributes)
     VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING *`,
    [
      productId,
      body.name,
      body.sku ?? null,
      body.barcode ?? null,
      JSON.stringify(body.attributes ?? {}),
    ],
  );
  await auditPlatform(client, actorUserId, 'platform.variant.create', 'product_variant', rows[0].id, {
    productId,
    name: body.name,
  });
  return { variant: rows[0] };
}

export async function updateVariant(client, { actorUserId, productId, variantId, patch }) {
  const fields = { name: 'name', sku: 'sku', barcode: 'barcode', status: 'status' };
  const entries = Object.entries(patch).filter(
    ([key, value]) => value !== undefined && (fields[key] || key === 'attributes'),
  );
  if (entries.length === 0) {
    throw new ServiceError('VALIDATION', 'no updatable fields provided');
  }
  const sets = [];
  const values = [productId, variantId];
  for (const [key, value] of entries) {
    if (key === 'attributes') {
      values.push(JSON.stringify(value));
      sets.push(`attributes = $${values.length}::jsonb`);
    } else {
      values.push(value);
      sets.push(`${fields[key]} = $${values.length}`);
    }
  }
  const { rows } = await client.query(
    `UPDATE product_variants
        SET ${sets.join(', ')}, updated_at = now()
      WHERE product_id = $1 AND id = $2
      RETURNING *`,
    values,
  );
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'variant not found');
  if (patch.status === 'archived') {
    await client.query(
      `UPDATE shop_product_variants SET status = 'inactive', updated_at = now()
        WHERE central_variant_id = $1 AND status = 'active'`,
      [variantId],
    );
  }
  await auditPlatform(client, actorUserId, 'platform.variant.update', 'product_variant', variantId, {
    productId,
    ...Object.fromEntries(entries),
  });
  return { variant: rows[0] };
}

export async function archiveVariant(client, { actorUserId, productId, variantId }) {
  const result = await updateVariant(client, {
    actorUserId,
    productId,
    variantId,
    patch: { status: 'archived' },
  });
  return { ...result, archived: true };
}

export async function linkProductIngredient(
  client,
  { actorUserId, productId, ingredientId, displayOrder = 0, notes = null },
) {
  await assertProductExists(client, productId);
  const ingredient = await client.query(
    `SELECT id FROM ingredients WHERE id = $1 AND status = 'active'`,
    [ingredientId],
  );
  if (ingredient.rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'active ingredient not found');
  }
  const { rows } = await client.query(
    `INSERT INTO product_ingredients (product_id, ingredient_id, display_order, notes)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (product_id, ingredient_id)
     DO UPDATE SET display_order = EXCLUDED.display_order, notes = EXCLUDED.notes
     RETURNING *`,
    [productId, ingredientId, displayOrder, notes],
  );
  await auditPlatform(client, actorUserId, 'platform.product_ingredient.link', 'product', productId, {
    ingredientId,
    displayOrder,
  });
  return { productIngredient: rows[0] };
}

export async function unlinkProductIngredient(
  client,
  { actorUserId, productId, ingredientId },
) {
  const { rowCount } = await client.query(
    `DELETE FROM product_ingredients
      WHERE product_id = $1 AND ingredient_id = $2`,
    [productId, ingredientId],
  );
  if (rowCount === 0) {
    throw new ServiceError('NOT_FOUND', 'product-ingredient link not found');
  }
  await auditPlatform(client, actorUserId, 'platform.product_ingredient.unlink', 'product', productId, {
    ingredientId,
  });
  return { removed: true, productId, ingredientId };
}

// --------------------------------------------------------------- plans

const planView = (row) => ({ ...row, price_minor: num(row.price_minor) });

export async function listPlans(client) {
  const { rows } = await client.query(
    `SELECT id, code, name, price_minor::bigint AS price_minor,
            currency_code, billing_period, limits, status, created_at, updated_at
       FROM subscription_plans ORDER BY price_minor, code LIMIT 100`,
  );
  return { plans: rows.map(planView) };
}

export async function updatePlan(client, { actorUserId, planId, patch }) {
  const { rows: existing } = await client.query(
    `SELECT * FROM subscription_plans WHERE id = $1 FOR UPDATE`,
    [planId],
  );
  if (existing.length === 0) throw new ServiceError('NOT_FOUND', 'plan not found');
  const before = existing[0];

  // Edit existing plan rows only; no new plan values are invented.
  // limits merge per key so one limit can change without restating all.
  const limits = { ...(before.limits ?? {}), ...(patch.limits ?? {}) };
  const { rows } = await client.query(
    `UPDATE subscription_plans
        SET name = COALESCE($2, name),
            price_minor = COALESCE($3, price_minor),
            billing_period = COALESCE($4, billing_period),
            status = COALESCE($5, status),
            limits = $6::jsonb,
            updated_at = now()
      WHERE id = $1
      RETURNING id, code, name, price_minor::bigint AS price_minor,
                currency_code, billing_period, limits, status, updated_at`,
    [
      planId,
      patch.name ?? null,
      patch.priceMinor ?? null,
      patch.billingPeriod ?? null,
      patch.status ?? null,
      JSON.stringify(limits),
    ],
  );
  await auditPlatform(client, actorUserId, 'platform.plan.update', 'subscription_plan', planId, {
    code: before.code,
    before: {
      name: before.name,
      priceMinor: num(before.price_minor),
      billingPeriod: before.billing_period,
      status: before.status,
      limits: before.limits,
    },
    after: {
      name: rows[0].name,
      priceMinor: num(rows[0].price_minor),
      billingPeriod: rows[0].billing_period,
      status: rows[0].status,
      limits: rows[0].limits,
    },
  });
  return { plan: planView(rows[0]) };
}

// ------------------------------------------------------- subscriptions

export async function listSubscriptions(
  client,
  { search, status, planCode, shopId, limit, offset },
) {
  const pattern = search ? `%${escapeLike(search)}%` : null;
  const { rows } = await client.query(
    `SELECT s.id, s.shop_id, s.status, s.started_at,
            s.current_period_start, s.current_period_end, s.cancelled_at,
            s.created_at, sh.name AS shop_name, sh.slug AS shop_slug,
            p.code AS plan_code, p.name AS plan_name,
            p.price_minor::bigint AS price_minor, p.currency_code
       FROM subscriptions s
       JOIN shops sh ON sh.id = s.shop_id
       JOIN subscription_plans p ON p.id = s.plan_id
      WHERE ($1::text IS NULL OR s.status = $1)
        AND ($2::text IS NULL OR p.code = $2)
        AND ($3::uuid IS NULL OR s.shop_id = $3)
        AND ($4::text IS NULL OR sh.name ILIKE $4 ESCAPE '\\'
             OR sh.slug ILIKE $4 ESCAPE '\\')
      ORDER BY s.created_at DESC
      LIMIT $5 OFFSET $6`,
    [status ?? null, planCode ?? null, shopId ?? null, pattern, limit, offset],
  );
  return {
    subscriptions: rows.map((r) => ({ ...r, price_minor: num(r.price_minor) })),
    limit,
    offset,
  };
}

async function latestSubscription(client, shopId) {
  const { rows } = await client.query(
    `SELECT s.*, p.code AS plan_code, p.billing_period, p.limits
       FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
      WHERE s.shop_id = $1
      ORDER BY s.created_at DESC
      LIMIT 1
      FOR UPDATE OF s`,
    [shopId],
  );
  return rows[0] ?? null;
}

function periodEndFor(plan, start) {
  const end = new Date(start);
  if (plan.code === 'trial') {
    end.setUTCDate(end.getUTCDate() + (plan.limits?.trial_days ?? 14));
  } else if (plan.billing_period === 'yearly') {
    end.setUTCFullYear(end.getUTCFullYear() + 1);
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1);
  }
  return end;
}

/**
 * Platform subscription control: change / extend / suspend /
 * activate, always with a reason and an audit record.
 * - change: cancels the current active-ish row and starts a new
 *   subscription on the target plan (history preserved).
 * - extend: pushes current_period_end out (explicit periodEnd or
 *   extendDays from the later of now / current end).
 * - suspend: maps to past_due — the schema has no 'suspended'
 *   status; past_due is read-only (spec §5.10).
 * - activate: past_due/expired back to active.
 */
export async function changeShopSubscription(
  client,
  { actorUserId, shopId, action, planCode, planId, status, extendDays, periodEnd, reason },
) {
  const shop = await client.query(`SELECT id FROM shops WHERE id = $1`, [shopId]);
  if (shop.rows.length === 0) throw new ServiceError('NOT_FOUND', 'shop not found');
  const current = await latestSubscription(client, shopId);
  const now = new Date();
  let result;

  if (action === 'change') {
    const planQuery = planId
      ? [`SELECT * FROM subscription_plans WHERE id = $1 AND status = 'active'`, [planId]]
      : [`SELECT * FROM subscription_plans WHERE code = $1 AND status = 'active'`, [planCode]];
    const { rows: plans } = await client.query(...planQuery);
    if (plans.length === 0) {
      throw new ServiceError('NOT_FOUND', 'active subscription plan not found');
    }
    const plan = plans[0];
    if (current && ['trialing', 'active', 'past_due'].includes(current.status)) {
      await client.query(
        `UPDATE subscriptions
            SET status = 'cancelled', cancelled_at = $2, updated_at = now()
          WHERE id = $1`,
        [current.id, now.toISOString()],
      );
    }
    const end = periodEnd ? new Date(periodEnd) : periodEndFor(plan, now);
    if (end <= now) {
      throw new ServiceError('VALIDATION', 'periodEnd must be in the future');
    }
    const newStatus =
      status ?? (plan.code === 'trial' ? 'trialing' : 'active');
    const { rows } = await client.query(
      `INSERT INTO subscriptions
         (shop_id, plan_id, status, started_at,
          current_period_start, current_period_end)
       VALUES ($1, $2, $3, $4, $4, $5)
       RETURNING *`,
      [shopId, plan.id, newStatus, now.toISOString(), end.toISOString()],
    );
    result = { ...rows[0], plan_code: plan.code };
  } else {
    if (!current) {
      throw new ServiceError('NOT_FOUND', 'shop has no subscription');
    }
    if (current.status === 'cancelled') {
      throw new ServiceError('INVALID_TRANSITION', 'subscription is cancelled; use change');
    }
    if (action === 'extend') {
      const base = Math.max(now.getTime(), new Date(current.current_period_end).getTime());
      const end = periodEnd
        ? new Date(periodEnd)
        : new Date(base + extendDays * 24 * 60 * 60 * 1000);
      if (end <= new Date(current.current_period_end) && end <= now) {
        throw new ServiceError('VALIDATION', 'new period end must extend the subscription');
      }
      const newStatus = current.status === 'expired' ? 'active' : current.status;
      const { rows } = await client.query(
        `UPDATE subscriptions
            SET current_period_end = $2, status = $3, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [current.id, end.toISOString(), newStatus],
      );
      result = { ...rows[0], plan_code: current.plan_code };
    } else if (action === 'suspend') {
      const { rows } = await client.query(
        `UPDATE subscriptions
            SET status = 'past_due', updated_at = now()
          WHERE id = $1 RETURNING *`,
        [current.id],
      );
      result = { ...rows[0], plan_code: current.plan_code };
    } else if (action === 'activate') {
      const end =
        new Date(current.current_period_end) > now
          ? new Date(current.current_period_end)
          : periodEndFor(current, now);
      const { rows } = await client.query(
        `UPDATE subscriptions
            SET status = 'active', current_period_end = $2, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [current.id, end.toISOString()],
      );
      result = { ...rows[0], plan_code: current.plan_code };
    } else {
      throw new ServiceError('VALIDATION', `unknown subscription action: ${action}`);
    }
  }

  await auditPlatform(
    client,
    actorUserId,
    `platform.subscription.${action}`,
    'subscription',
    result.id,
    {
      reason,
      fromPlanCode: current?.plan_code ?? null,
      fromStatus: current?.status ?? null,
      planCode: result.plan_code,
      status: result.status,
      currentPeriodEnd: result.current_period_end,
    },
    shopId,
  );
  return { subscription: result };
}

// ------------------------------------------------------------ invoices

export async function listPlatformInvoices(
  client,
  { shopId, status, limit, offset },
) {
  const { rows } = await client.query(
    `SELECT i.id, i.shop_id, i.subscription_id, i.invoice_number,
            i.amount_minor::bigint AS amount_minor, i.currency_code,
            i.status, i.issued_at, i.due_at, i.paid_at,
            COALESCE(pay.paid_minor, 0)::bigint AS paid_minor,
            sh.name AS shop_name, sh.slug AS shop_slug
       FROM subscription_invoices i
       JOIN shops sh ON sh.id = i.shop_id
       LEFT JOIN (
         SELECT subscription_invoice_id, sum(amount_minor) AS paid_minor
           FROM subscription_payments GROUP BY subscription_invoice_id
       ) pay ON pay.subscription_invoice_id = i.id
      WHERE ($1::uuid IS NULL OR i.shop_id = $1)
        AND ($2::text IS NULL OR i.status = $2)
      ORDER BY i.issued_at DESC
      LIMIT $3 OFFSET $4`,
    [shopId ?? null, status ?? null, limit, offset],
  );
  return {
    invoices: rows.map((r) => ({
      ...r,
      amount_minor: num(r.amount_minor),
      paid_minor: num(r.paid_minor),
    })),
    limit,
    offset,
  };
}

export async function createPlatformInvoice(
  client,
  { actorUserId, shopId, subscriptionId, dueAt },
) {
  let subId = subscriptionId;
  if (!subId) {
    const current = await latestSubscription(client, shopId);
    if (!current) throw new ServiceError('NOT_FOUND', 'shop has no subscription');
    subId = current.id;
  }
  // Amount always comes from the plan price (existing service);
  // the API does not accept an invented invoice amount.
  const invoice = await createSubscriptionInvoice(client, {
    shopId,
    subscriptionId: subId,
    dueAt: dueAt ?? null,
  });
  await auditPlatform(
    client,
    actorUserId,
    'platform.invoice.create',
    'subscription_invoice',
    invoice.id,
    { invoiceNumber: invoice.invoice_number, amountMinor: invoice.amount_minor },
    shopId,
  );
  return { invoice };
}

export async function recordPlatformInvoicePayment(
  client,
  { actorUserId, invoiceId, amountMinor, paymentMethod, externalReference },
) {
  const { rows } = await client.query(
    `SELECT shop_id FROM subscription_invoices WHERE id = $1`,
    [invoiceId],
  );
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'invoice not found');
  const shopId = rows[0].shop_id;
  const result = await recordSubscriptionPayment(client, {
    shopId,
    invoiceId,
    amountMinor,
    paymentMethod,
    externalReference: externalReference ?? null,
    recordedByUserId: actorUserId,
  });
  await auditPlatform(
    client,
    actorUserId,
    'platform.invoice.payment',
    'subscription_invoice',
    invoiceId,
    {
      amountMinor,
      paymentMethod,
      invoicePaid: result.invoicePaid,
      paidMinor: result.paidMinor,
    },
    shopId,
  );
  return result;
}

// ------------------------------------------------------- audit / events

export async function listAuditLogs(
  client,
  { search, action, shopId, actorUserId, entityType, from, to, limit, offset },
) {
  const pattern = search ? `%${escapeLike(search)}%` : null;
  const { rows } = await client.query(
    `SELECT id, shop_id, actor_user_id, action, entity_type, entity_id,
            before_data, after_data, request_id, created_at
       FROM audit_logs
      WHERE ($1::text IS NULL OR action = $1)
        AND ($2::uuid IS NULL OR shop_id = $2)
        AND ($3::uuid IS NULL OR actor_user_id = $3)
        AND ($4::text IS NULL OR entity_type = $4)
        AND ($5::timestamptz IS NULL OR created_at >= $5)
        AND ($6::timestamptz IS NULL OR created_at < $6)
        AND ($7::text IS NULL OR action ILIKE $7 ESCAPE '\\'
             OR entity_type ILIKE $7 ESCAPE '\\'
             OR COALESCE(after_data::text, '') ILIKE $7 ESCAPE '\\')
      ORDER BY created_at DESC
      LIMIT $8 OFFSET $9`,
    [
      action ?? null,
      shopId ?? null,
      actorUserId ?? null,
      entityType ?? null,
      from ?? null,
      to ?? null,
      pattern,
      limit,
      offset,
    ],
  );
  return { auditLogs: rows, limit, offset };
}

export async function listSystemEvents(
  client,
  { eventType, severity, from, to, limit, offset },
) {
  const { rows } = await client.query(
    `SELECT id, event_type, severity, source, payload, correlation_id, created_at
       FROM system_events
      WHERE ($1::text IS NULL OR event_type = $1)
        AND ($2::text IS NULL OR severity = $2)
        AND ($3::timestamptz IS NULL OR created_at >= $3)
        AND ($4::timestamptz IS NULL OR created_at < $4)
      ORDER BY created_at DESC
      LIMIT $5 OFFSET $6`,
    [eventType ?? null, severity ?? null, from ?? null, to ?? null, limit, offset],
  );
  return { systemEvents: rows, limit, offset };
}

// -------------------------------------------------------------- admins

export async function listAdmins(client) {
  const { rows } = await client.query(
    `SELECT pa.id, pa.user_id, pa.role, pa.status, pa.created_at,
            pa.mfa_enabled, u.display_name, u.status AS user_status
       FROM platform_admins pa
       JOIN users u ON u.id = pa.user_id
      ORDER BY pa.created_at`,
  );
  return { admins: rows };
}

/**
 * Provision a platform admin. Caller must already be an active
 * admin (platformRoute); granting super_admin additionally
 * requires the actor to be a super_admin. Target is identified by
 * userId, or by email once migration 0014 (users.email) is live.
 */
export async function provisionAdmin(
  client,
  { actorUserId, actorRole, userId, email, role },
) {
  if (role === 'super_admin' && actorRole !== 'super_admin') {
    throw new ServiceError(
      'FORBIDDEN',
      'only a super_admin can grant super_admin',
    );
  }
  let targetUserId = userId;
  if (!targetUserId && email) {
    await client.query('SAVEPOINT admin_email_lookup');
    try {
      const { rows } = await client.query(
        `SELECT id FROM users WHERE lower(email) = lower($1)`,
        [email],
      );
      await client.query('RELEASE SAVEPOINT admin_email_lookup');
      targetUserId = rows[0]?.id;
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT admin_email_lookup').catch(() => {});
      if (err.code === '42703') {
        throw new ServiceError(
          'VALIDATION',
          'email lookup is unavailable until the auth migration (0014) is applied; use userId',
        );
      }
      throw err;
    }
  }
  if (!targetUserId) {
    throw new ServiceError('NOT_FOUND', 'target user not found');
  }
  const user = await client.query(
    `SELECT id, status FROM users WHERE id = $1`,
    [targetUserId],
  );
  if (user.rows.length === 0) throw new ServiceError('NOT_FOUND', 'target user not found');
  if (user.rows[0].status !== 'active') {
    throw new ServiceError('VALIDATION', 'target user account is not active');
  }
  const existing = await client.query(
    `SELECT id FROM platform_admins WHERE user_id = $1 AND status = 'active'`,
    [targetUserId],
  );
  if (existing.rows.length > 0) {
    throw new ServiceError('DUPLICATE', 'user is already a platform admin');
  }
  const { rows } = await client.query(
    `INSERT INTO platform_admins (user_id, role, status, created_by_user_id)
     VALUES ($1, $2, 'active', $3)
     RETURNING id, user_id, role, status, created_at`,
    [targetUserId, role, actorUserId],
  );
  await auditPlatform(client, actorUserId, 'platform.admin.provision', 'platform_admin', rows[0].id, {
    targetUserId,
    role,
  });
  return { admin: rows[0] };
}

export async function revokeAdmin(client, { actorUserId, actorRole, targetUserId }) {
  if (targetUserId === actorUserId) {
    throw new ServiceError('FORBIDDEN', 'you cannot revoke your own admin access');
  }
  const { rows } = await client.query(
    `SELECT id, role FROM platform_admins
      WHERE user_id = $1 AND status = 'active'
      FOR UPDATE`,
    [targetUserId],
  );
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'platform admin not found');
  const target = rows[0];
  if (target.role === 'super_admin') {
    if (actorRole !== 'super_admin') {
      throw new ServiceError('FORBIDDEN', 'only a super_admin can revoke a super_admin');
    }
    const { rows: supers } = await client.query(
      `SELECT count(*)::int AS n FROM platform_admins
        WHERE role = 'super_admin' AND status = 'active'`,
    );
    if (supers[0].n <= 1) {
      throw new ServiceError('FORBIDDEN', 'cannot revoke the last super_admin');
    }
  }
  await client.query(
    `UPDATE platform_admins
        SET status = 'revoked', mfa_enabled = false,
            mfa_secret_encrypted = NULL, mfa_enabled_at = NULL,
            mfa_last_counter = NULL, mfa_failed_attempts = 0,
            mfa_locked_until = NULL
      WHERE id = $1`,
    [target.id],
  );
  await client.query(
    'DELETE FROM platform_admin_mfa_recovery_codes WHERE platform_admin_id = $1',
    [target.id],
  );
  await auditPlatform(client, actorUserId, 'platform.admin.revoke', 'platform_admin', target.id, {
    targetUserId,
    role: target.role,
  });
  return { revoked: true, userId: targetUserId };
}
