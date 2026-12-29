import { createHash } from 'node:crypto';
import { withTenantContext } from '../db/tenant-context.js';
import { getSubscriptionStatus } from '../services/subscriptions.js';
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
} from '../services/idempotency.js';
import { writeAuditLog } from '../services/audit.js';
import { HttpError, handler, sendError } from './http.js';
import { AuthError } from '../auth/errors.js';
import { parseSessionCookie, resolveSession } from '../auth/session.js';
import { assertCsrf, isStateChanging } from '../auth/csrf.js';
import { withPlatformContext } from '../auth/transaction-context.js';
import {
  hasPlatformPermission,
  recordMfaFailure,
} from '../services/platform-admin.js';

export { establishContext, withAuthContext } from '../auth/transaction-context.js';

/**
 * Request context wiring (first-party auth, migration 0014).
 *
 * Auth: `cosmatic_session` HttpOnly cookie -> SHA-256 lookup in
 * user_sessions (platform context, restricted role) -> internal
 * user. No Bearer tokens, no Firebase, no first-login provisioning:
 * accounts are created only via POST /auth/register (or exist as
 * legacy rows completing password setup). Suspended/deleted users
 * are rejected (403); missing/invalid/expired/revoked sessions 401.
 *
 * State-changing cookie-auth requests additionally require the
 * x-csrf-token synchronizer header and an allowlisted Origin when
 * present (src/auth/csrf.js). Public storefront routes are not
 * behind requireAuth and ignore session identity entirely.
 *
 * Shop-creation gate (owner decision): login is allowed unverified,
 * but POST /shops requires email_verified_at in production. Outside
 * production (NODE_ENV != 'production') the gate is explicitly off
 * so local/dev/test flows work before an email provider exists.
 *
 * Shop routes run the WHOLE handler inside one tenant-context
 * transaction. Membership (active OWNER/MANAGER) is verified first
 * inside that transaction; a non-member gets 404 so shop existence
 * is not leaked. Mutations additionally require a writable
 * subscription (past_due/expired/none = read-only, 403).
 */

export function createContext({ pool, allowedOrigins = [], nodeEnv = 'development' }) {
  /** Express middleware: sets req.user = { id, displayName, email, emailVerified }. */
  const API_PREFIXES = ['/shops', '/categories', '/brands', '/products', '/platform'];
  function requireAuth(req, res, next) {
    const normPath = req.path.toLowerCase().replace(/\/+$/, '') || '/';
    if (!API_PREFIXES.some((p) => normPath === p || normPath.startsWith(`${p}/`))) {
      return next();
    }
    (async () => {
      const rawToken = parseSessionCookie(req.get('cookie'));
      if (!rawToken) {
        throw new AuthError('UNAUTHORIZED', 'authentication required');
      }
      const resolved = await withPlatformContext(pool, (client) =>
        resolveSession(client, rawToken),
      );
      if (!resolved) {
        throw new AuthError('UNAUTHORIZED', 'session is invalid or expired');
      }
      if (resolved.user.status !== 'active') {
        throw new HttpError('FORBIDDEN', 'user account is not active');
      }
      if (isStateChanging(req)) {
        assertCsrf(
          req,
          { rawToken, session: resolved.session },
          allowedOrigins,
        );
      }
      if (
        req.method === 'POST' &&
        normPath === '/shops' &&
        nodeEnv === 'production' &&
        !resolved.user.emailVerified
      ) {
        throw new HttpError(
          'FORBIDDEN',
          'verify your email address before creating a shop',
        );
      }
      req.user = {
        id: resolved.user.id,
        displayName: resolved.user.displayName,
        email: resolved.user.email,
        emailVerified: resolved.user.emailVerified,
      };
      req.authSession = resolved.session;
      next();
    })().catch((err) => sendError(res, err));
  }

  /**
   * Shop-scoped route. fn(client, ctx) where ctx =
   * { shopId, userId, role, subscription }.
   * options: { mutation, ownerOnly, skipReadOnlyCheck }
   * skipReadOnlyCheck is for routes that enforce limits themselves
   * via assertWithinLimit (product/order create) or handle
   * idempotency replay before the read-only gate.
   */
  function shopRoute(fn, options = {}) {
    return handler(async (req) => {
      const shopId = req.params.shopId;
      return withTenantContext(
        pool,
        { shopId, userId: req.user.id },
        async (client) => {
          const member = await client.query(
            `SELECT role FROM shop_members
              WHERE shop_id = $1 AND user_id = $2 AND status = 'active'`,
            [shopId, req.user.id],
          );
          if (member.rows.length === 0) {
            throw new HttpError('NOT_FOUND', 'shop not found');
          }
          const role = member.rows[0].role;
          if (options.ownerOnly && role !== 'OWNER') {
            throw new HttpError('FORBIDDEN', 'this action requires the shop owner');
          }
          let subscription = null;
          if (options.mutation) {
            subscription = await getSubscriptionStatus(client, { shopId });
            if (!options.skipReadOnlyCheck && subscription.readOnly) {
              throw new HttpError(
                'SUBSCRIPTION_READ_ONLY',
                `subscription is read-only (${subscription.effectiveStatus}); renew to make changes`,
              );
            }
          }
          return fn(client, {
            shopId,
            userId: req.user.id,
            role,
            subscription,
            req,
          });
        },
      );
    });
  }

  /** Authenticated non-shop route in user context (global reads). */
  function userRoute(fn) {
    return handler(async (req) =>
      withTenantContext(pool, { userId: req.user.id }, (client) =>
        fn(client, { userId: req.user.id, req }),
      ),
    );
  }

  /**
   * Platform-admin route. Guard: active platform_admins row for
   * the internal user AND the route's permission granted to that
   * row's role (PLATFORM_PERMISSION_MATRIX, default-deny — P0-2 /
   * BE-02). The role comes only from the database; any role a
   * client claims in headers/body is never read. Omitting the
   * permission argument denies everyone, including super_admin,
   * so a new route cannot accidentally ship unguarded. The check
   * and the work run in platform context (platform_admins and
   * central-catalog writes are platform-class).
   *
   * A tagged MFA verification failure (err.mfaFailureReason) is
   * recorded for lockout AFTER this transaction rolls back, in
   * its own committed transaction (recordMfaFailure).
   */
  function platformRoute(fn, permission) {
    return handler(async (req) => {
      try {
        return await withTenantContext(
          pool,
          { userId: req.user.id, isPlatformAdmin: true },
          async (client) => {
            const admin = await client.query(
              `SELECT role FROM platform_admins
                WHERE user_id = $1 AND status = 'active'`,
              [req.user.id],
            );
            if (admin.rows.length === 0) {
              throw new HttpError('FORBIDDEN', 'platform admin access required');
            }
            const adminRole = admin.rows[0].role;
            if (!hasPlatformPermission(adminRole, permission)) {
              throw new HttpError(
                'FORBIDDEN',
                'your platform role does not permit this action',
              );
            }
            return fn(client, {
              userId: req.user.id,
              adminRole,
              req,
            });
          },
        );
      } catch (err) {
        if (err?.mfaFailureReason) {
          await recordMfaFailure(pool, req.user.id, err.mfaFailureReason);
        }
        throw err;
      }
    });
  }

  return { requireAuth, shopRoute, userRoute, platformRoute, pool };
}

/**
 * Idempotency inside a tenant transaction. idempotency_keys is
 * platform-class, so the claim/complete statements briefly flip
 * the transaction-local platform flag; tenant work itself always
 * runs with the flag off. Scope binds shop+user+operation.
 *
 * Returns { replay: {status, body} } or { complete(status, body) }.
 * No header -> { complete: async () => {} } (idempotency optional).
 */
export async function beginIdempotency(client, { req, shopId, userId, operation }) {
  const key = req.get('idempotency-key');
  if (!key) return { replay: null, complete: async () => {} };
  if (key.length > 200) throw new HttpError('VALIDATION', 'Idempotency-Key too long');
  const scope = `shop:${shopId}:user:${userId}:${operation}`;
  const requestHash = createHash('sha256')
    .update(JSON.stringify(req.body ?? {}))
    .digest('hex');

  const claim = await withPlatformFlag(client, () =>
    claimIdempotencyKey(client, { scope, key, requestHash }),
  );
  if (claim.state === 'replay') {
    return {
      replay: { status: claim.responseStatus, body: claim.responseBody },
      complete: async () => {},
    };
  }
  if (claim.state === 'in_progress') {
    throw new HttpError(
      'IDEMPOTENCY_CONFLICT',
      'a request with this Idempotency-Key is already in progress',
    );
  }
  return {
    replay: null,
    complete: async (status, body) => {
      await withPlatformFlag(client, () =>
        completeIdempotencyKey(client, {
          scope,
          key,
          responseStatus: status,
          responseBody: body,
        }),
      );
    },
  };
}

async function withPlatformFlag(client, fn) {
  const prev = (await client.query(
    `SELECT current_setting('app.is_platform_admin', true) AS v`)).rows[0]?.v;
  await client.query(`SELECT set_config('app.is_platform_admin', 'true', true)`);
  try {
    return await fn();
  } finally {
    await client.query(
      `SELECT set_config('app.is_platform_admin', $1, true)`,
      [prev === 'true' ? 'true' : 'false']);
  }
}

/** Audit helper: shop-scope mutation audit inside the same txn. */
export async function audit(client, ctx, action, entityType, entityId, afterData = null) {
  await writeAuditLog(client, {
    shopId: ctx.shopId ?? null,
    actorUserId: ctx.userId,
    action,
    entityType,
    entityId,
    afterData,
  });
}
