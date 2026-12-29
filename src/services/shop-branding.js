import { randomUUID } from 'node:crypto';
import { ServiceError } from './errors.js';
import {
  assertProductImageStorageConfigured,
  deleteProductImageObject,
  uploadProductImage,
  validateProductImage,
} from '../storage/product-images.js';

/**
 * Shop branding images (migration 0021): one logo + one banner per
 * shop. Uploads reuse the product-image pipeline (magic-byte +
 * dimension validation, SigV4 PUT to the public R2 bucket, only the
 * URL + object key stored in PostgreSQL — never base64). Owners can
 * also set an http(s) URL directly (the fallback when R2 is not
 * configured, e.g. staging) or clear the image back to NULL, in
 * which case the UI shows the shop initial letter.
 */

export const BRANDING_KINDS = {
  logo: { urlColumn: 'logo_url', keyColumn: 'logo_object_key' },
  banner: { urlColumn: 'banner_url', keyColumn: 'banner_object_key' },
};

export function brandingKindOr404(kind) {
  const cfg = BRANDING_KINDS[kind];
  if (!cfg) throw new ServiceError('NOT_FOUND', 'branding image not found');
  return cfg;
}

/** Server-generated object key (never client-chosen). */
export function shopBrandingKey(shopId, kind, imageId, ext) {
  return `shops/${shopId}/branding/${kind}-${imageId}.${ext}`;
}

/** Public/owner view of a shop row's branding (no object keys). */
export function brandingView(row = {}) {
  return {
    logoUrl: row.logo_url ?? row.logoUrl ?? null,
    bannerUrl: row.banner_url ?? row.bannerUrl ?? null,
  };
}

/**
 * Upload a logo/banner: validate (400) -> storage configured?
 * (503 STORAGE_NOT_CONFIGURED, URL fallback still works) -> PUT to
 * R2 -> point the shop row at it. Returns { kind, url,
 * previousObjectKey }; the caller deletes the previous object
 * best-effort after auditing. If the DB update fails the new
 * object is deleted (compensating action).
 */
export async function uploadShopBrandingImage(
  client,
  { shopId, kind, body },
  env = process.env,
) {
  const cfg = brandingKindOr404(kind);
  const validated = validateProductImage(body);
  assertProductImageStorageConfigured(env);
  const current = await client.query(
    `SELECT ${cfg.keyColumn} AS object_key FROM shops WHERE id = $1`,
    [shopId],
  );
  if (current.rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'shop not found');
  }
  const key = shopBrandingKey(shopId, kind, randomUUID(), validated.ext);
  const { objectKey, url } = await uploadProductImage(
    { key, bytes: validated.bytes, contentType: validated.contentType },
    env,
  );
  try {
    await client.query(
      `UPDATE shops
          SET ${cfg.urlColumn} = $2, ${cfg.keyColumn} = $3, updated_at = now()
        WHERE id = $1`,
      [shopId, url, objectKey],
    );
  } catch (err) {
    await deleteProductImageObject(objectKey, env);
    throw err;
  }
  return { kind, url, previousObjectKey: current.rows[0].object_key ?? null };
}

/**
 * Clear a logo/banner back to NULL. Returns the previous object
 * key (or null) so the caller can delete the R2 object.
 */
export async function clearShopBrandingImage(client, { shopId, kind }) {
  const cfg = brandingKindOr404(kind);
  const current = await client.query(
    `SELECT ${cfg.keyColumn} AS object_key FROM shops WHERE id = $1`,
    [shopId],
  );
  if (current.rows.length === 0) {
    throw new ServiceError('NOT_FOUND', 'shop not found');
  }
  await client.query(
    `UPDATE shops
        SET ${cfg.urlColumn} = NULL, ${cfg.keyColumn} = NULL, updated_at = now()
      WHERE id = $1`,
    [shopId],
  );
  return current.rows[0].object_key ?? null;
}
