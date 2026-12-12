import { ServiceError } from './errors.js';

const MOVEMENT_TYPES = [
  'opening',
  'purchase',
  'sale',
  'return',
  'adjustment',
  'reversal',
];

/**
 * Apply one inventory movement and update the balance atomically.
 * Caller must run inside a tenant-context transaction
 * (withTenantContext). The balance row is locked FOR UPDATE so
 * concurrent movements serialize; stock can never go negative (OD-05).
 */
export async function applyInventoryMovement(client, input) {
  const {
    shopId,
    variantId,
    movementType,
    quantityDelta,
    reason = null,
    referenceType = null,
    referenceId = null,
    reversalOfMovementId = null,
    createdByUserId,
  } = input;

  if (!MOVEMENT_TYPES.includes(movementType)) {
    throw new ServiceError('VALIDATION', `unknown movement_type ${movementType}`);
  }
  if (!Number.isSafeInteger(quantityDelta) || quantityDelta === 0) {
    throw new ServiceError('VALIDATION', 'quantityDelta must be a non-zero integer');
  }
  if (movementType === 'adjustment' && !reason) {
    throw new ServiceError('VALIDATION', 'adjustment movement requires a reason');
  }

  // Ensure a balance row exists, then lock it.
  await client.query(
    `INSERT INTO inventory_balances (shop_id, shop_product_variant_id)
     VALUES ($1, $2)
     ON CONFLICT (shop_id, shop_product_variant_id) DO NOTHING`,
    [shopId, variantId],
  );
  const { rows } = await client.query(
    `SELECT quantity_on_hand::bigint AS quantity_on_hand
       FROM inventory_balances
      WHERE shop_id = $1 AND shop_product_variant_id = $2
      FOR UPDATE`,
    [shopId, variantId],
  );
  if (rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'inventory balance not visible in this shop');
  }
  const current = Number(rows[0].quantity_on_hand);
  const next = current + quantityDelta;
  if (next < 0) {
    throw new ServiceError(
      'INSUFFICIENT_STOCK',
      `insufficient stock: on hand ${current}, delta ${quantityDelta}`,
    );
  }

  const inserted = await client.query(
    `INSERT INTO inventory_movements
       (shop_id, shop_product_variant_id, movement_type, quantity_delta,
        reason, reference_type, reference_id, reversal_of_movement_id,
        created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      shopId,
      variantId,
      movementType,
      quantityDelta,
      reason,
      referenceType,
      referenceId,
      reversalOfMovementId,
      createdByUserId,
    ],
  );

  await client.query(
    `UPDATE inventory_balances
        SET quantity_on_hand = $3, updated_at = now()
      WHERE shop_id = $1 AND shop_product_variant_id = $2`,
    [shopId, variantId, next],
  );

  return { movementId: inserted.rows[0].id, quantityOnHand: next };
}

export async function getQuantityOnHand(client, { shopId, variantId }) {
  const { rows } = await client.query(
    `SELECT quantity_on_hand::bigint AS quantity_on_hand
       FROM inventory_balances
      WHERE shop_id = $1 AND shop_product_variant_id = $2`,
    [shopId, variantId],
  );
  return rows.length ? Number(rows[0].quantity_on_hand) : 0;
}
