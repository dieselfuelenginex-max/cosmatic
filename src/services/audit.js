import { ServiceError } from './errors.js';

/**
 * Append-only audit writes (DATABASE-SECURITY.md §5.3, §7).
 * Payloads must never contain credentials/tokens/secrets; obvious
 * secret-bearing keys are rejected recursively before insert.
 * Shop-scope inserts run in tenant context; platform rows
 * (shopId null) require platform context (RLS enforces both).
 */

const SECRET_KEY_PATTERN =
  /(password|passwd|secret|token|api[_-]?key|authorization|credential|private[_-]?key|access[_-]?key|session[_-]?key)/i;

export function assertNoSecrets(value, path = 'payload') {
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoSecrets(item, `${path}[${i}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        throw new ServiceError(
          'VALIDATION',
          `audit payload must not contain secret key: ${path}.${key}`,
        );
      }
      assertNoSecrets(child, `${path}.${key}`);
    }
  }
}

export async function writeAuditLog(client, input) {
  const {
    shopId = null,
    actorUserId = null,
    action,
    entityType,
    entityId = null,
    beforeData = null,
    afterData = null,
    requestId = null,
  } = input;
  if (!action || !entityType) {
    throw new ServiceError('VALIDATION', 'action and entityType are required');
  }
  assertNoSecrets(beforeData, 'beforeData');
  assertNoSecrets(afterData, 'afterData');
  const { rows } = await client.query(
    `INSERT INTO audit_logs
       (shop_id, actor_user_id, action, entity_type, entity_id,
        before_data, after_data, request_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
     RETURNING *`,
    [
      shopId,
      actorUserId,
      action,
      entityType,
      entityId,
      beforeData === null ? null : JSON.stringify(beforeData),
      afterData === null ? null : JSON.stringify(afterData),
      requestId,
    ],
  );
  return rows[0];
}
