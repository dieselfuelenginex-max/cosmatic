import { ServiceError } from './errors.js';

/**
 * Idempotency keys (PLATFORM class — callers run in platform
 * context; scope must include tenant/actor/operation, e.g.
 * "shop:<shopId>:user:<userId>:order.create").
 *
 * Flow: claim -> do work -> complete. A replay with the same
 * request hash returns the stored response; a different hash for
 * the same key is a conflict. Expired keys may be reclaimed.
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
