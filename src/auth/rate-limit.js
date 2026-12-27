import { sha256Hex } from './session.js';
import { withPlatformContext } from './transaction-context.js';

/**
 * Shared, Postgres-backed fixed-window rate limiter (brief §7 P1:
 * replaces process-local-only limits for security-sensitive auth
 * endpoints; safe across instances because the increment is one
 * atomic upsert).
 *
 * bucket_key = SHA-256(scope + identifier) — emails/IPs are never
 * stored in clear. Windows are aligned to epoch multiples of the
 * window length. Expired buckets are cleaned up opportunistically
 * on each check (bounded delete), so the table cannot grow without
 * bound; correctness never depends on cleanup.
 *
 * Policies (owner/task contract):
 *   login    10 / 15 min / IP+email, plus loginEmail 20 / 15 min
 *            / email-only (audit P1-2: IP rotation must not bypass
 *            per-account throttling; 20 is looser than 10 so the
 *            email bucket is harder to abuse as a victim lockout,
 *            and a successful login clears both buckets)
 *   register  5 / 1 h    / IP
 *   forgot    5 / 1 h    / IP+email
 * plus resend-verification 5/h/IP+user, verify-email 10/15m/IP,
 * reset-password 10/15m/IP, change-password 10/15m/user, and
 * mfaVerify 10/15m/user+IP (platform MFA attempts, BE-04; the
 * persisted 5-failure lockout in platform-admin.js is stricter
 * for consecutive failures, this bounds total attempt volume).
 */

export const RATE_LIMIT_POLICIES = Object.freeze({
  login: { limit: 10, windowSeconds: 15 * 60 },
  loginEmail: { limit: 20, windowSeconds: 15 * 60 },
  register: { limit: 5, windowSeconds: 60 * 60 },
  forgotPassword: { limit: 5, windowSeconds: 60 * 60 },
  resendVerification: { limit: 5, windowSeconds: 60 * 60 },
  verifyEmail: { limit: 10, windowSeconds: 15 * 60 },
  resetPassword: { limit: 10, windowSeconds: 15 * 60 },
  changePassword: { limit: 10, windowSeconds: 15 * 60 },
  mfaVerify: { limit: 10, windowSeconds: 15 * 60 },
});

/**
 * Record one hit for (scope, identifier) and report whether it is
 * within the policy limit. The hit is counted even when rejected,
 * so probing stays throttled. Returns
 * { allowed, limit, remaining, retryAfterSeconds }.
 */
export async function checkRateLimit(pool, { scope, identifier, now = new Date() }) {
  const policy = RATE_LIMIT_POLICIES[scope];
  if (!policy) throw new Error(`unknown rate limit scope: ${scope}`);
  const bucketKey = sha256Hex(`${scope}:${identifier}`);
  const windowMs = policy.windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const expiresAt = new Date(windowStart.getTime() + windowMs);

  const hitCount = await withPlatformContext(pool, async (client) => {
    // Bounded opportunistic cleanup of expired buckets.
    await client.query(
      `DELETE FROM rate_limit_buckets
        WHERE ctid IN (
          SELECT ctid FROM rate_limit_buckets
           WHERE expires_at <= $1
           LIMIT 100
        )`,
      [now.toISOString()],
    );
    const { rows } = await client.query(
      `INSERT INTO rate_limit_buckets (bucket_key, window_start, hit_count, expires_at)
       VALUES ($1, $2, 1, $3)
       ON CONFLICT (bucket_key, window_start)
       DO UPDATE SET hit_count = rate_limit_buckets.hit_count + 1,
                     updated_at = now()
       RETURNING hit_count`,
      [bucketKey, windowStart.toISOString(), expiresAt.toISOString()],
    );
    return rows[0].hit_count;
  });

  return {
    allowed: hitCount <= policy.limit,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - hitCount),
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((expiresAt.getTime() - now.getTime()) / 1000),
    ),
  };
}

/**
 * Clear the current window bucket for (scope, identifier) — used
 * after a successful login so legitimate sign-ins do not count
 * toward the throttle. Best-effort by caller contract.
 */
export async function clearRateLimit(pool, { scope, identifier, now = new Date() }) {
  const policy = RATE_LIMIT_POLICIES[scope];
  if (!policy) throw new Error(`unknown rate limit scope: ${scope}`);
  const bucketKey = sha256Hex(`${scope}:${identifier}`);
  const windowMs = policy.windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  await withPlatformContext(pool, (client) =>
    client.query(
      'DELETE FROM rate_limit_buckets WHERE bucket_key = $1 AND window_start = $2',
      [bucketKey, windowStart.toISOString()],
    ),
  );
}

export function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}
