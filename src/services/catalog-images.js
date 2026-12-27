import { randomUUID } from 'node:crypto';
import { ServiceError } from './errors.js';
import {
  PRODUCT_IMAGES_PER_PRODUCT_MAX,
  validateProductImage,
  assertProductImageStorageConfigured,
  uploadProductImage,
  deleteProductImageObject,
  platformImageKey,
  shopImageKey,
} from '../storage/product-images.js';

/**
 * Catalog image galleries (migration 0017).
 *
 * Two owners, same shape:
 *  - shop images   -> shop_product_images (tenant-isolated)
 *  - central images -> product_images (platform-write, global-read)
 *
 * Rules: max 8 images per product, at most one primary (partial
 * unique index backstops the service), first image becomes primary,
 * deleting the primary promotes the next by display_order.
 * Cross-tenant / wrong-product access is 404 (existence not leaked).
 *
 * Image resolution for storefront/detail (single source of truth):
 * shop published images -> central published images -> legacy
 * shop_products.image_url -> none. See resolveProductImages().
 */

export function serializeImage(row, { includeObjectKey = false } = {}) {
  if (!row) return null;
  const image = {
    id: row.id,
    url: row.url ?? null,
    altText: row.alt_text ?? null,
    displayOrder: row.display_order,
    isPrimary: row.is_primary,
    width: row.width ?? null,
    height: row.height ?? null,
    contentType: row.content_type ?? null,
    byteSize: row.byte_size === null || row.byte_size === undefined
      ? null
      : Number(row.byte_size),
    status: row.status ?? 'published',
  };
  if (includeObjectKey) image.objectKey = row.object_key ?? null;
  return image;
}

/**
 * Resolve the public gallery for one shop listing.
 * shopImages / centralImages: serialized-or-raw rows already
 * filtered to published and ordered; legacyImageUrl fallback.
 * Returns an array of { id, url, altText, isPrimary, displayOrder }
 * (id null for the legacy single-URL fallback).
 */
export function resolveProductImages({ shopImages, centralImages, legacyImageUrl }) {
  const pick = (rows) =>
    (rows ?? [])
      .filter((r) => (r.url ?? null) !== null)
      .map((r) => ({
        id: r.id ?? null,
        url: r.url,
        altText: r.altText ?? r.alt_text ?? null,
        displayOrder: r.displayOrder ?? r.display_order ?? 0,
        isPrimary: r.isPrimary ?? r.is_primary ?? false,
        width: r.width ?? null,
        height: r.height ?? null,
      }));
  const shop = pick(shopImages);
  if (shop.length > 0) return shop;
  const central = pick(centralImages);
  if (central.length > 0) return central;
  if (legacyImageUrl) {
    return [{
      id: null, url: legacyImageUrl, altText: null,
      displayOrder: 0, isPrimary: true, width: null, height: null,
    }];
  }
  return [];
}

export function primaryImageUrl(images) {
  if (!images || images.length === 0) return null;
  return (images.find((i) => i.isPrimary) ?? images[0]).url;
}

// ------------------------------------------------------------ shared

const CONFIGS = {
  shop: {
    table: 'shop_product_images',
    scopeWhere: 'shop_id = $1 AND shop_product_id = $2',
    scopeParams: ({ shopId, productId }) => [shopId, productId],
    insertColumns:
      '(id, shop_id, shop_product_id, object_key, url, alt_text, ' +
      'display_order, is_primary, width, height, content_type, byte_size, status)',
    insertValues: (scope, img) => [
      img.id, scope.shopId, scope.productId, img.objectKey, img.url,
      img.altText, img.displayOrder, img.isPrimary, img.width, img.height,
      img.contentType, img.byteSize, img.status,
    ],
    placeholders: '$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13',
    notFound: 'product not found in this shop',
  },
  platform: {
    table: 'product_images',
    scopeWhere: 'product_id = $1',
    scopeParams: ({ productId }) => [productId],
    insertColumns:
      '(id, product_id, object_key, url, alt_text, display_order, ' +
      'is_primary, width, height, content_type, byte_size, status)',
    insertValues: (scope, img) => [
      img.id, scope.productId, img.objectKey, img.url, img.altText,
      img.displayOrder, img.isPrimary, img.width, img.height,
      img.contentType, img.byteSize, img.status,
    ],
    placeholders: '$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12',
    notFound: 'product not found',
  },
};

async function assertParentExists(client, kind, scope) {
  if (kind === 'shop') {
    const { rows } = await client.query(
      'SELECT id FROM shop_products WHERE shop_id = $1 AND id = $2',
      [scope.shopId, scope.productId],
    );
    if (rows.length === 0) throw new ServiceError('NOT_FOUND', CONFIGS.shop.notFound);
  } else {
    const { rows } = await client.query(
      'SELECT id FROM products WHERE id = $1',
      [scope.productId],
    );
    if (rows.length === 0) throw new ServiceError('NOT_FOUND', CONFIGS.platform.notFound);
  }
}

async function listImageRows(client, kind, scope) {
  const cfg = CONFIGS[kind];
  const { rows } = await client.query(
    `SELECT * FROM ${cfg.table} WHERE ${cfg.scopeWhere}
      ORDER BY display_order, created_at`,
    cfg.scopeParams(scope),
  );
  return rows;
}

export async function listImages(client, kind, scope) {
  await assertParentExists(client, kind, scope);
  const rows = await listImageRows(client, kind, scope);
  return rows.map((r) =>
    serializeImage(r, { includeObjectKey: kind === 'platform' }));
}

async function insertImage(client, kind, scope, input) {
  const cfg = CONFIGS[kind];
  await assertParentExists(client, kind, scope);
  const existing = await listImageRows(client, kind, scope);
  if (existing.length >= PRODUCT_IMAGES_PER_PRODUCT_MAX) {
    throw new ServiceError(
      'IMAGE_LIMIT_EXCEEDED',
      `a product can have at most ${PRODUCT_IMAGES_PER_PRODUCT_MAX} images`,
    );
  }
  const isPrimary = input.isPrimary ?? existing.length === 0;
  if (isPrimary && existing.some((r) => r.is_primary)) {
    await client.query(
      `UPDATE ${cfg.table} SET is_primary = false, updated_at = now()
        WHERE ${cfg.scopeWhere} AND is_primary`,
      cfg.scopeParams(scope),
    );
  }
  const displayOrder = input.displayOrder ??
    (existing.length === 0
      ? 0
      : Math.max(...existing.map((r) => r.display_order)) + 1);
  const img = {
    id: input.id ?? randomUUID(),
    objectKey: input.objectKey ?? null,
    url: input.url,
    altText: input.altText ?? null,
    displayOrder,
    isPrimary,
    width: input.width ?? null,
    height: input.height ?? null,
    contentType: input.contentType ?? null,
    byteSize: input.byteSize ?? null,
    status: input.status ?? 'published',
  };
  const { rows } = await client.query(
    `INSERT INTO ${cfg.table} ${cfg.insertColumns}
     VALUES (${cfg.placeholders}) RETURNING *`,
    cfg.insertValues(scope, img),
  );
  return serializeImage(rows[0], { includeObjectKey: kind === 'platform' });
}

/** Add an image by URL (always works, no storage needed). */
export async function addImageByUrl(client, kind, scope, body) {
  return insertImage(client, kind, scope, {
    url: body.url,
    altText: body.altText,
    isPrimary: body.isPrimary,
    displayOrder: body.displayOrder,
    status: body.status,
  });
}

/**
 * Upload an image: validate (400) -> storage configured? (503) ->
 * PUT to R2 -> insert row. The image id is generated first so the
 * object key embeds it; if the DB insert fails the object is
 * deleted best-effort (compensating action).
 */
export async function uploadImage(client, kind, scope, body, env = process.env) {
  const validated = validateProductImage(body);
  assertProductImageStorageConfigured(env);
  await assertParentExists(client, kind, scope);
  const existing = await listImageRows(client, kind, scope);
  if (existing.length >= PRODUCT_IMAGES_PER_PRODUCT_MAX) {
    throw new ServiceError(
      'IMAGE_LIMIT_EXCEEDED',
      `a product can have at most ${PRODUCT_IMAGES_PER_PRODUCT_MAX} images`,
    );
  }
  const imageId = randomUUID();
  const key = kind === 'shop'
    ? shopImageKey(scope.shopId, scope.productId, imageId, validated.ext)
    : platformImageKey(scope.productId, imageId, validated.ext);
  const { objectKey, url } = await uploadProductImage(
    { key, bytes: validated.bytes, contentType: validated.contentType },
    env,
  );
  try {
    return await insertImage(client, kind, scope, {
      id: imageId,
      objectKey,
      url,
      altText: body.altText,
      isPrimary: body.isPrimary,
      displayOrder: body.displayOrder,
      status: body.status,
      width: validated.width,
      height: validated.height,
      contentType: validated.contentType,
      byteSize: validated.byteSize,
    });
  } catch (err) {
    await deleteProductImageObject(objectKey, env);
    throw err;
  }
}

export async function updateImage(client, kind, scope, imageId, patch) {
  const cfg = CONFIGS[kind];
  await assertParentExists(client, kind, scope);
  const params = cfg.scopeParams(scope);
  const { rows: found } = await client.query(
    `SELECT * FROM ${cfg.table} WHERE ${cfg.scopeWhere} AND id = $${params.length + 1}`,
    [...params, imageId],
  );
  if (found.length === 0) throw new ServiceError('NOT_FOUND', 'image not found');

  if (patch.isPrimary === true && !found[0].is_primary) {
    await client.query(
      `UPDATE ${cfg.table} SET is_primary = false, updated_at = now()
        WHERE ${cfg.scopeWhere} AND is_primary`,
      params,
    );
  }
  const fields = {
    altText: 'alt_text',
    displayOrder: 'display_order',
    isPrimary: 'is_primary',
    status: 'status',
  };
  const entries = Object.entries(patch).filter(
    ([key, value]) => value !== undefined && fields[key],
  );
  if (entries.length === 0) {
    throw new ServiceError('VALIDATION', 'no updatable fields provided');
  }
  const sets = entries.map(([key], i) => `${fields[key]} = $${params.length + 2 + i}`);
  const { rows } = await client.query(
    `UPDATE ${cfg.table}
        SET ${sets.join(', ')}, updated_at = now()
      WHERE ${cfg.scopeWhere} AND id = $${params.length + 1}
      RETURNING *`,
    [...params, imageId, ...entries.map(([, value]) => value)],
  );
  return serializeImage(rows[0], { includeObjectKey: kind === 'platform' });
}

/** Bulk reorder: order = image ids in desired display order. */
export async function reorderImages(client, kind, scope, order) {
  const cfg = CONFIGS[kind];
  await assertParentExists(client, kind, scope);
  const existing = await listImageRows(client, kind, scope);
  const known = new Set(existing.map((r) => r.id));
  if (
    !Array.isArray(order) || order.length === 0 ||
    order.some((id) => !known.has(id)) ||
    new Set(order).size !== order.length
  ) {
    throw new ServiceError(
      'VALIDATION',
      'order must list image ids belonging to this product, without duplicates',
    );
  }
  const params = cfg.scopeParams(scope);
  for (const [index, imageId] of order.entries()) {
    await client.query(
      `UPDATE ${cfg.table} SET display_order = $${params.length + 2}, updated_at = now()
        WHERE ${cfg.scopeWhere} AND id = $${params.length + 1}`,
      [...params, imageId, index],
    );
  }
  return listImages(client, kind, scope);
}

export async function deleteImage(client, kind, scope, imageId, env = process.env) {
  const cfg = CONFIGS[kind];
  await assertParentExists(client, kind, scope);
  const params = cfg.scopeParams(scope);
  const { rows } = await client.query(
    `DELETE FROM ${cfg.table}
      WHERE ${cfg.scopeWhere} AND id = $${params.length + 1}
      RETURNING *`,
    [...params, imageId],
  );
  if (rows.length === 0) throw new ServiceError('NOT_FOUND', 'image not found');
  const deleted = rows[0];
  if (deleted.is_primary) {
    const remaining = await listImageRows(client, kind, scope);
    if (remaining.length > 0 && !remaining.some((r) => r.is_primary)) {
      await client.query(
        `UPDATE ${cfg.table} SET is_primary = true, updated_at = now()
          WHERE id = $1`,
        [remaining[0].id],
      );
    }
  }
  // Object cleanup after the row is gone; best-effort only.
  await deleteProductImageObject(deleted.object_key, env);
  return { deleted: true, imageId };
}
