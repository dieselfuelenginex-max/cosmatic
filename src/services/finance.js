import { ServiceError, assertPositiveInt } from './errors.js';
import { FINANCIAL_DIRECTIONS } from '../db/schema/finance.js';

/**
 * Basic income/expense register (OD-13). Not double-entry; order
 * payments are never copied automatically. All functions assume a
 * tenant-context transaction.
 */

function assertDirection(direction) {
  if (!FINANCIAL_DIRECTIONS.includes(direction)) {
    throw new ServiceError(
      'VALIDATION',
      `direction must be one of ${FINANCIAL_DIRECTIONS.join(', ')}`,
    );
  }
}

export async function createFinancialCategory(client, input) {
  const { shopId, name, direction } = input;
  assertDirection(direction);
  if (!name || typeof name !== 'string') {
    throw new ServiceError('VALIDATION', 'name is required');
  }
  const { rows } = await client.query(
    `INSERT INTO financial_categories (shop_id, name, direction)
     VALUES ($1, $2, $3) RETURNING *`,
    [shopId, name, direction],
  );
  return rows[0];
}

export async function recordFinancialTransaction(client, input) {
  const {
    shopId,
    categoryId = null,
    direction,
    amountMinor,
    currencyCode,
    description = null,
    sourceType = null,
    sourceId = null,
    occurredAt = null,
    createdByUserId,
  } = input;
  assertDirection(direction);
  assertPositiveInt(amountMinor, 'amountMinor');

  // One currency per shop (OD-04): finance records use shop currency.
  const { rows: shops } = await client.query(
    `SELECT currency_code FROM shops WHERE id = $1`,
    [shopId],
  );
  if (shops.length === 0) {
    throw new ServiceError('NOT_FOUND', 'shop not visible');
  }
  if (currencyCode !== shops[0].currency_code) {
    throw new ServiceError(
      'CURRENCY_MISMATCH',
      `currency ${currencyCode} != shop currency ${shops[0].currency_code}`,
    );
  }

  if (categoryId) {
    const { rows: cats } = await client.query(
      `SELECT direction, status FROM financial_categories
        WHERE shop_id = $1 AND id = $2 FOR UPDATE`,
      [shopId, categoryId],
    );
    if (cats.length === 0) {
      throw new ServiceError('NOT_FOUND', 'financial category not visible in this shop');
    }
    if (cats[0].status !== 'active') {
      throw new ServiceError('INVALID_TRANSITION', 'financial category is archived');
    }
    if (cats[0].direction !== direction) {
      throw new ServiceError(
        'VALIDATION',
        `direction ${direction} does not match category direction ${cats[0].direction}`,
      );
    }
  }

  const { rows } = await client.query(
    `INSERT INTO financial_transactions
       (shop_id, category_id, direction, amount_minor, currency_code,
        description, source_type, source_id, occurred_at, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             COALESCE($9::timestamptz, now()), $10)
     RETURNING *, amount_minor::bigint AS amount_minor`,
    [
      shopId,
      categoryId,
      direction,
      amountMinor,
      currencyCode,
      description,
      sourceType,
      sourceId,
      occurredAt,
      createdByUserId,
    ],
  );
  return { ...rows[0], amount_minor: Number(rows[0].amount_minor) };
}
