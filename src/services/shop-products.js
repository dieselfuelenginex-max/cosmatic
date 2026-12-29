import { setPrice } from './pricing.js';
import { applyInventoryMovement } from './inventory.js';

/**
 * Create one shop product (central-linked or custom) with variants,
 * optional per-variant price + opening stock, and optional product
 * metadata (migration 0012). Caller runs inside a tenant-context
 * transaction, so product + variants + price + stock are atomic.
 */
export async function createShopProduct(client, input) {
  const {
    shopId, userId, centralProductId = null, customName = null,
    customDescription = null, displayNameOverride = null,
    category = null, imageUrl = null, skinTypes = null,
    targetConcerns = null, keyIngredients = null, howToUse = null,
    avoidWarnings = null, isPublished = true, variants,
  } = input;

  const product = await client.query(
    `INSERT INTO shop_products
       (shop_id, central_product_id, display_name_override,
        custom_name, custom_description, created_by_user_id,
        category, image_url, skin_types, target_concerns,
        key_ingredients, how_to_use, avoid_warnings, is_published)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING id, central_product_id, custom_name, status,
               category, image_url, skin_types, target_concerns,
               key_ingredients, how_to_use, avoid_warnings, is_published`,
    [
      shopId, centralProductId, displayNameOverride, customName,
      customDescription, userId, category, imageUrl, skinTypes,
      targetConcerns, keyIngredients, howToUse, avoidWarnings, isPublished,
    ],
  );
  const productId = product.rows[0].id;

  const createdVariants = [];
  for (const v of variants) {
    const inserted = await client.query(
      `INSERT INTO shop_product_variants
         (shop_id, shop_product_id, central_variant_id,
          custom_variant_name, sku, expiry_date, barcode)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, central_variant_id, custom_variant_name, sku, expiry_date, barcode`,
      [shopId, productId, v.centralVariantId ?? null,
       v.customVariantName ?? null, v.sku ?? null,
       v.expiryDate ?? null, v.barcode ?? null],
    );
    const variant = inserted.rows[0];
    if (v.priceMinor !== undefined && v.priceMinor !== null) {
      await setPrice(client, {
        shopId, variantId: variant.id, amountMinor: v.priceMinor,
        changedByUserId: userId, reason: 'initial price',
      });
    }
    if (v.stockQuantity) {
      await applyInventoryMovement(client, {
        shopId, variantId: variant.id, movementType: 'opening',
        quantityDelta: v.stockQuantity, reason: 'opening stock',
        createdByUserId: userId,
      });
    }
    createdVariants.push({
      ...variant,
      priceMinor: v.priceMinor ?? null,
      quantityOnHand: v.stockQuantity ?? 0,
    });
  }
  return { product: product.rows[0], variants: createdVariants };
}
