import { ServiceError, assertNonNegativeInt } from './errors.js';

/**
 * Set the current price for a shop variant and append price_history
 * in the same transaction. Currency is taken from the shop (the DB
 * trigger also enforces price currency = shop currency).
 * Caller must run inside a tenant-context transaction.
 */
export async function setPrice(client, input) {
  const { shopId, variantId, amountMinor, changedByUserId, reason = null } = input;
  assertNonNegativeInt(amountMinor, 'amountMinor');

  const shop = await client.query(
    'SELECT currency_code FROM shops WHERE id = $1',
    [shopId],
  );
  if (shop.rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'shop not visible in this context');
  }
  const currencyCode = shop.rows[0].currency_code;

  // Lock the variant row so concurrent price changes serialize.
  const variant = await client.query(
    `SELECT id FROM shop_product_variants
      WHERE shop_id = $1 AND id = $2 FOR UPDATE`,
    [shopId, variantId],
  );
  if (variant.rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'variant not visible in this shop');
  }

  const existing = await client.query(
    `SELECT amount_minor::bigint AS amount_minor FROM product_prices
      WHERE shop_id = $1 AND shop_product_variant_id = $2 FOR UPDATE`,
    [shopId, variantId],
  );
  const oldAmount = existing.rows.length
    ? Number(existing.rows[0].amount_minor)
    : null;

  if (oldAmount === null) {
    await client.query(
      `INSERT INTO product_prices
         (shop_id, shop_product_variant_id, amount_minor, currency_code,
          created_by_user_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [shopId, variantId, amountMinor, currencyCode, changedByUserId],
    );
  } else {
    await client.query(
      `UPDATE product_prices
          SET amount_minor = $3, updated_at = now()
        WHERE shop_id = $1 AND shop_product_variant_id = $2`,
      [shopId, variantId, amountMinor],
    );
  }

  await client.query(
    `INSERT INTO price_history
       (shop_id, shop_product_variant_id, old_amount_minor, new_amount_minor,
        currency_code, changed_by_user_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [shopId, variantId, oldAmount, amountMinor, currencyCode, changedByUserId, reason],
  );

  return { oldAmountMinor: oldAmount, newAmountMinor: amountMinor, currencyCode };
}
