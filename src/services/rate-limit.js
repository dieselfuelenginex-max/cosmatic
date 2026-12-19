import { createHash } from 'node:crypto';
import { ServiceError } from './errors.js';
import { withTenantContext } from '../db/tenant-context.js';

/**
 * Public-endpoint rate limiting (hardening brief §7 P1 — shared
 * rate limiting).
 *
 * PostgreSQL-backed fixed-window limiter over the shared
 * rate_limit_buckets table (migration 0014, workstream A): one
 * atomic upsert per hit, bucket_key = SHA-256(scope + IP) so IPs
 * are never stored in clear, expired buckets cleaned up
 * opportunistically. Safe across instances; counts attempts
 * including rejected ones, so validation probing is throttled.
 *
 * INTEGRATION POINT: workstream A's src/auth/rate-limit.js
 * checkRateLimit(pool, { scope, identifier }) only defines auth
 * scopes (login/register/...) and throws on unknown scopes, so
 * public scopes cannot delegate to it yet. This module mirrors
 * its exact bucket pattern for the two public scopes; if A adds
 * publicOrders/publicAssistant to RATE_LIMIT_POLICIES, replace
 * checkPublicRateLimit's body with a checkRateLimit call.
 *
 * Fallback: if rate_limit_buckets does not exist yet (0014 not
 * applied — e.g. older test fixtures), warn once and use the
 * process-local sliding window. That fallback is NOT distributed
 * protection; production must apply 0014.
 */

export const PUBLIC_RATE_LIMIT_POLICIES = Object.freeze({
  publicOrders: { limit: 20, windowSeconds: 10 * 60 },
  publicAssistant: { limit: 60, windowSeconds: 10 * 60 },
});

// ------------------------------------------------ in-memory fallback
const fallbackBuckets = new Map();
const MAX_FALLBACK_BUCKETS = 10_000;
let warnedMissingTable = false;

/**
 * Test/compat hook. Without arguments clears only the in-memory
 * fallback buckets; pass the pool to also clear the shared
 * PostgreSQL buckets (bucket keys are hashed, so this deletes all
 * rate-limit buckets — test fixtures only, never production).
 */
export async function resetPublicRateLimits(pool = null) {
  fallbackBuckets.clear();
  if (pool) {
    await withTenantContext(pool, { isPlatformAdmin: true }, (client) =>
      client.query('DELETE FROM rate_limit_buckets'),
    );
  }
}

function checkInMemory(key, limit, windowMs, nowMs) {
  if (fallbackBuckets.size > MAX_FALLBACK_BUCKETS) {
    for (const [k, hits] of fallbackBuckets) {
      const fresh = hits.filter((t) => nowMs - t < windowMs);
      if (fresh.length === 0) fallbackBuckets.delete(k);
      else fallbackBuckets.set(k, fresh);
    }
  }
  const hits = (fallbackBuckets.get(key) ?? []).filter(
    (t) => nowMs - t < windowMs,
  );
  hits.push(nowMs);
  fallbackBuckets.set(key, hits);
  return hits.length <= limit;
}

// ------------------------------------------------------- PG limiter
async function checkPostgres(pool, scope, identifier, policy, now) {
  const bucketKey = createHash('sha256')
    .update(`${scope}:${identifier}`)
    .digest('hex');
  const windowMs = policy.windowSeconds * 1000;
  const windowStart = new Date(
    Math.floor(now.getTime() / windowMs) * windowMs,
  );
  const expiresAt = new Date(windowStart.getTime() + windowMs);
  // rate_limit_buckets is platform-only RLS (0014).
  const hitCount = await withTenantContext(
    pool,
    { isPlatformAdmin: true },
    async (client) => {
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
        `INSERT INTO rate_limit_buckets
           (bucket_key, window_start, hit_count, expires_at)
         VALUES ($1, $2, 1, $3)
         ON CONFLICT (bucket_key, window_start)
         DO UPDATE SET hit_count = rate_limit_buckets.hit_count + 1,
                       updated_at = now()
         RETURNING hit_count`,
        [bucketKey, windowStart.toISOString(), expiresAt.toISOString()],
      );
      return rows[0].hit_count;
    },
  );
  return hitCount <= policy.limit;
}

/**
 * Record one hit for a public scope + identifier (IP) and throw
 * RATE_LIMITED when over the policy limit.
 */
export async function checkPublicRateLimit(
  pool,
  { scope, identifier, now = new Date() },
) {
  const policy = PUBLIC_RATE_LIMIT_POLICIES[scope];
  if (!policy) throw new Error(`unknown public rate limit scope: ${scope}`);
  let allowed;
  try {
    allowed = await checkPostgres(pool, scope, identifier, policy, now);
  } catch (err) {
    if (err?.code !== '42P01') throw err; // undefined_table only
    if (!warnedMissingTable) {
      warnedMissingTable = true;
      console.warn(
        'rate_limit_buckets missing (migration 0014 not applied); ' +
          'public rate limiting falls back to process-local memory',
      );
    }
    allowed = checkInMemory(
      `${scope}:${identifier}`,
      policy.limit,
      policy.windowSeconds * 1000,
      now.getTime(),
    );
  }
  if (!allowed) {
    throw new ServiceError(
      'RATE_LIMITED',
      'too many requests, please try again later',
    );
  }
}

/** Per-IP public bucket check used by the storefront routes. */
export async function assertPublicRateLimit(pool, req, scope) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  await checkPublicRateLimit(pool, { scope, identifier: ip });
}
