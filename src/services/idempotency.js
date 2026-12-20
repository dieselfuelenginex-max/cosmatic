import { createHash } from 'node:crypto';
import { ServiceError } from './errors.js';
import { withTenantContext } from '../db/tenant-context.js';

/**
 * Idempotency keys (PLATFORM class — callers run in platform
 * context; scope must include tenant/actor/operation, e.g.
 * "shop:<shopId>:user:<userId>:order.create").
 *
 * Flow: claim -> do work -> complete. A replay with the same
 * request hash returns the stored response; a different hash for
 * the same key is a conflict. Expired keys may be reclaimed.
 *
 * Public checkout (hardening §7 P0) has no authenticated user, so
 * its scope is shop + operation:
 * "shop:<shopId>:public:public_order.create" — see
 * beginPublicCheckoutIdempotency below. Claim, order creation and
 * completion run in ONE transaction: a concurrent duplicate blocks
 * on the unique (scope, idempotency_key) index until the first
 * transaction commits, then replays its stored response (or
 * conflicts on a different request hash); if the first rolls back,
 * the duplicate claims the key and proceeds. Stock can therefore
 * never be deducted twice for one key.
 */

export async function claimIdempotencyKey(client, input) {
  const {
    scope,
    key,
    requestHash,
    ttlMs = 24 * 60 * 60 * 1000,
    now = new Date(),
  } = input;
  if (!scope || !key || !requestHash) {
    throw new ServiceError('VALIDATION', 'scope, key and requestHash are required');
  }
  const expiresAt = new Date(now.getTime() + ttlMs);

  const inserted = await client.query(
    `INSERT INTO idempotency_keys (scope, idempotency_key, request_hash, expires_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (scope, idempotency_key) DO NOTHING
     RETURNING id`,
    [scope, key, requestHash, expiresAt.toISOString()],
  );
  if (inserted.rows.length > 0) return { state: 'claimed' };

  const { rows } = await client.query(
    `SELECT request_hash, response_status, response_body, expires_at
       FROM idempotency_keys
      WHERE scope = $1 AND idempotency_key = $2
      FOR UPDATE`,
    [scope, key],
  );
  const existing = rows[0];

  if (new Date(existing.expires_at).getTime() <= now.getTime()) {
    // Expired: reclaim for this request.
    await client.query(
      `UPDATE idempotency_keys
          SET request_hash = $3, response_status = NULL,
              response_body = NULL, created_at = now(), expires_at = $4
        WHERE scope = $1 AND idempotency_key = $2`,
      [scope, key, requestHash, expiresAt.toISOString()],
    );
    return { state: 'claimed', reclaimedExpired: true };
  }

  if (existing.request_hash !== requestHash) {
    throw new ServiceError(
      'IDEMPOTENCY_CONFLICT',
      'idempotency key already used with a different request',
    );
  }
  if (existing.response_status === null) {
    return { state: 'in_progress' };
  }
  return {
    state: 'replay',
    responseStatus: existing.response_status,
    responseBody: existing.response_body,
  };
}

export async function completeIdempotencyKey(client, input) {
  const { scope, key, responseStatus, responseBody = null } = input;
  const { rows } = await client.query(
    `UPDATE idempotency_keys
        SET response_status = $3, response_body = $4::jsonb
      WHERE scope = $1 AND idempotency_key = $2
      RETURNING id`,
    [
      scope,
      key,
      responseStatus,
      responseBody === null ? null : JSON.stringify(responseBody),
    ],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'idempotency key not claimed');
  }
  return { state: 'completed' };
}

/** Canonical JSON (sorted object keys) so hash input is stable. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const entries = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`);
  return `{${entries.join(',')}}`;
}

export function hashRequestBody(body) {
  return createHash('sha256').update(stableStringify(body ?? {})).digest('hex');
}

/**
 * idempotency_keys is PLATFORM-class RLS. Public checkout runs in
 * the shop's tenant transaction, so toggle the transaction-local
 * platform flag around key access only and always restore it —
 * the same pattern as context.js beginIdempotency. The flag never
 * leaks into the order queries themselves.
 */
async function withPlatformFlag(client, fn) {
  await client.query(`SELECT set_config('app.is_platform_admin', 'true', true)`);
  try {
    return await fn();
  } finally {
    await client.query(`SELECT set_config('app.is_platform_admin', 'false', true)`);
  }
}

export const PUBLIC_ORDER_OPERATION = 'public_order.create';

/**
 * Begin idempotent public checkout inside the caller's tenant
 * transaction. `key` is the optional Idempotency-Key header
 * (optional-but-supported: absent key = plain non-idempotent
 * checkout, as before). Returns { replay, complete } like
 * context.js beginIdempotency: replay is { status, body } for a
 * same-key/same-request retry; same key with a different request
 * throws IDEMPOTENCY_CONFLICT (409).
 */
export async function beginPublicCheckoutIdempotency(client, { shopId, key, body }) {
  if (!key) return { replay: null, complete: async () => {} };
  if (typeof key !== 'string' || key.length > 200) {
    throw new ServiceError('VALIDATION', 'Idempotency-Key too long');
  }
  const scope = `shop:${shopId}:public:${PUBLIC_ORDER_OPERATION}`;
  const requestHash = hashRequestBody(body);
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
    throw new ServiceError(
      'IDEMPOTENCY_CONFLICT',
      'a request with this Idempotency-Key is already in progress',
    );
  }
  return {
    replay: null,
    complete: async (status, responseBody) => {
      await withPlatformFlag(client, () =>
        completeIdempotencyKey(client, {
          scope,
          key,
          responseStatus: status,
          responseBody,
        }),
      );
    },
  };
}

/**
 * Read-only replay check for public checkout, run BEFORE the
 * payment slip is uploaded to R2 so a duplicate retry does not
 * create an orphan object. This is an optimization only: the
 * authoritative claim still happens inside the order transaction
 * (beginPublicCheckoutIdempotency), and the route compensating-
 * deletes its upload if that claim turns out to be a replay.
 * Returns { status, body } for a completed same-request retry,
 * null when there is nothing to replay; a same-key/different-
 * request retry is a 409 here too, before any upload.
 */
export async function peekPublicCheckoutIdempotency(pool, { shopId, key, body }) {
  if (!key) return null;
  if (typeof key !== 'string' || key.length > 200) {
    throw new ServiceError('VALIDATION', 'Idempotency-Key too long');
  }
  const scope = `shop:${shopId}:public:${PUBLIC_ORDER_OPERATION}`;
  const requestHash = hashRequestBody(body);
  return withTenantContext(pool, { isPlatformAdmin: true }, async (client) => {
    const { rows } = await client.query(
      `SELECT request_hash, response_status, response_body, expires_at
         FROM idempotency_keys
        WHERE scope = $1 AND idempotency_key = $2`,
      [scope, key],
    );
    const existing = rows[0];
    if (!existing) return null;
    if (new Date(existing.expires_at).getTime() <= Date.now()) return null;
    if (existing.request_hash !== requestHash) {
      throw new ServiceError(
        'IDEMPOTENCY_CONFLICT',
        'idempotency key already used with a different request',
      );
    }
    if (existing.response_status === null) return null;
    return { status: existing.response_status, body: existing.response_body };
  });
}
