import { createHash } from 'node:crypto';
import { withTenantContext } from '../db/tenant-context.js';
import { getSubscriptionStatus } from '../services/subscriptions.js';
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
} from '../services/idempotency.js';
import { writeAuditLog } from '../services/audit.js';
import { HttpError, handler, sendError } from './http.js';
import { AuthError } from '../auth/verifier.js';

/**
 * Request context wiring.
 *
 * Auth: Bearer token -> verifier -> Firebase uid -> internal user
 * via user_identities (provider 'firebase'). Identity lookup and
 * first-login provisioning run in PLATFORM context: user_identities
 * is platform-class under RLS, and this is the trusted server flow
 * the RLS design names for it. The uid itself is never used as a
 * tenant key.
 *
 * First-login provisioning (explicit choice): a verified token for
 * an unknown uid auto-creates users + user_identities in one
 * transaction. Rationale: Firebase already proved identity; a
 * separate registration step would add friction with no security
 * gain. Suspended/deleted internal users are rejected (403).
 *
 * Shop routes run the WHOLE handler inside one tenant-context
 * transaction. Membership (active OWNER/MANAGER) is verified first
 * inside that transaction; a non-member gets 404 so shop existence
 * is not leaked. Mutations additionally require a writable
 * subscription (past_due/expired/none = read-only, 403).
 */

export function createContext({ pool, verifier }) {
  async function resolveUser(identity) {
    return withTenantContext(
      pool,
      { isPlatformAdmin: true },
      async (client) => {
        const found = await client.query(
          `SELECT u.id, u.display_name, u.status
             FROM user_identities ui
             JOIN users u ON u.id = ui.user_id
            WHERE ui.provider = 'firebase' AND ui.provider_uid = $1`,
          [identity.uid],
        );
        if (found.rows.length > 0) return found.rows[0];

        const displayName =
          identity.name ?? identity.email?.split('@')[0] ?? null;
        const inserted = await client.query(
          `INSERT INTO users (display_name) VALUES ($1)
           RETURNING id, display_name, status`,
          [displayName],
        );
        try {
          await client.query(
            `INSERT INTO user_identities (user_id, provider, provider_uid)
             VALUES ($1, 'firebase', $2)`,
            [inserted.rows[0].id, identity.uid],
          );
        } catch (err) {
          if (err.code !== '23505') throw err;
          // Concurrent first login won the race; use its user.
          await client.query('ROLLBACK');
          await client.query('BEGIN');
          await client.query(
            `SELECT set_config('app.is_platform_admin', 'true', true)`,
          );
          const again = await client.query(
            `SELECT u.id, u.display_name, u.status
               FROM user_identities ui
               JOIN users u ON u.id = ui.user_id
              WHERE ui.provider = 'firebase' AND ui.provider_uid = $1`,
            [identity.uid],
          );
          return again.rows[0];
        }
        return inserted.rows[0];
      },
    );
  }

  /** Express middleware: sets req.user = { id, displayName }. */
  const API_PREFIXES = ['/shops', '/categories', '/brands', '/products', '/platform'];
  function requireAuth(req, res, next) {
    if (!API_PREFIXES.some((p) => req.path === p || req.path.startsWith(`${p}/`))) {
      return next();
    }
    (async () => {
      const header = req.get('authorization') ?? '';
      const match = /^Bearer\s+(.+)$/i.exec(header);
      if (!match) throw new AuthError('UNAUTHORIZED', 'missing bearer token');
      const identity = await verifier.verifyIdToken(match[1].trim());
      const user = await resolveUser(identity);
      if (!user || user.status !== 'active') {
        throw new HttpError('FORBIDDEN', 'user account is not active');
      }
      req.user = { id: user.id, displayName: user.display_name };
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
   * Platform-admin route. Guard: active platform_admins row for the
   * internal user. The check and the work run in platform context
   * (platform_admins and central-catalog writes are platform-class).
   */
  function platformRoute(fn) {
    return handler(async (req) =>
      withTenantContext(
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
          return fn(client, {
            userId: req.user.id,
            adminRole: admin.rows[0].role,
            req,
          });
        },
      ),
    );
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
  await client.query(`SELECT set_config('app.is_platform_admin', 'true', true)`);
  try {
    return await fn();
  } finally {
    await client.query(`SELECT set_config('app.is_platform_admin', 'false', true)`);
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
