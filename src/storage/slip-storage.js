import { randomUUID } from 'node:crypto';
import { ServiceError } from '../services/errors.js';
import { presignR2GetUrl, signedR2Request } from './product-images.js';

/**
 * Payment-slip storage boundary (P0-1 / audit BE-01).
 *
 * Two adapters behind one contract:
 *
 *  - R2 slip bucket configured (R2_ACCOUNT_ID + R2_ACCESS_KEY_ID +
 *    R2_SECRET_ACCESS_KEY + R2_SLIP_BUCKET, distinct from the
 *    public image bucket R2_BUCKET): slips are PUT to a PRIVATE
 *    prefix, `private/payment-slips/{shopId}/{uuid}.{ext}`, in
 *    that dedicated private bucket only. There is NO fallback to
 *    R2_BUCKET (DeepSeek audit P1-1): a missing or identical
 *    R2_SLIP_BUCKET fails closed — in production with any R2 env
 *    present, checkout slip storage is a loud 503 instead of
 *    silently writing slips to a public bucket or the DB.
 *    No public URL is ever built or returned for
 *    a slip: orders.payment_slip_url stays NULL and only the
 *    object key is stored, in orders.payment_slip_storage_key
 *    (migration 0015 added that column for exactly this). Owners
 *    retrieve a slip through the authenticated order-detail route,
 *    which mints a short-lived presigned GET URL server-side
 *    (signedGetUrl below) only after shop-membership authz.
 *    IMPORTANT operator note: the private/ prefix must NOT be
 *    exposed by the bucket's public domain (R2_PUBLIC_BASE_URL).
 *    A public R2 bucket serves every key, so if the image bucket
 *    is public, set R2_SLIP_BUCKET to a separate private bucket.
 *    The presigned URL is the only read path this code creates.
 *
 *  - R2 not configured: the validated inline-base64 path
 *    (orders.payment_slip_url data URL), unchanged.
 *
 * Validation is identical either way and runs BEFORE any upload:
 * data-URL shape, decoded size <= 2MB, magic-byte verification —
 * the declared MIME type must match the file signature.
 *
 * Upload failure is a loud 503 (STORAGE_NOT_CONFIGURED) so the
 * checkout route refuses the order instead of silently storing
 * base64 contrary to the operator's configuration, or worse,
 * creating an order whose slip was lost. Never log slip contents.
 */

export const SLIP_MAX_DECODED_BYTES = 2 * 1024 * 1024;
export const SLIP_PRIVATE_PREFIX = 'private/payment-slips';
export const SLIP_SIGNED_URL_TTL_SECONDS = 300;

const SIGNATURES = {
  png: {
    contentType: 'image/png',
    ext: 'png',
    matches: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  },
  jpeg: {
    contentType: 'image/jpeg',
    ext: 'jpg',
    matches: (b) =>
      b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  webp: {
    contentType: 'image/webp',
    ext: 'webp',
    matches: (b) =>
      b.length >= 12 &&
      b.toString('ascii', 0, 4) === 'RIFF' &&
      b.toString('ascii', 8, 12) === 'WEBP',
  },
};
SIGNATURES.jpg = SIGNATURES.jpeg;

/**
 * Validate a slip data URL. Returns
 * { contentType, ext, byteLength, bytes } or throws ServiceError
 * VALIDATION. Check order is shape -> size -> magic bytes, so an
 * oversized payload reports the size problem first.
 */
export function validateSlipDataUrl(slip) {
  if (typeof slip !== 'string') {
    throw new ServiceError(
      'VALIDATION',
      'paymentSlip must be a png/jpeg/webp image data URL',
    );
  }
  const match =
    /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      slip,
    );
  if (!match) {
    throw new ServiceError(
      'VALIDATION',
      'paymentSlip must be a png/jpeg/webp image data URL',
    );
  }
  const [, declared, base64] = match;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const decodedBytes = Math.floor((base64.length * 3) / 4) - padding;
  if (decodedBytes > SLIP_MAX_DECODED_BYTES) {
    throw new ServiceError('VALIDATION', 'paymentSlip image must be at most 2MB');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > SLIP_MAX_DECODED_BYTES) {
    throw new ServiceError('VALIDATION', 'paymentSlip image must be at most 2MB');
  }
  const signature = SIGNATURES[declared];
  if (!signature.matches(bytes)) {
    throw new ServiceError(
      'VALIDATION',
      'paymentSlip content does not match its declared image type',
    );
  }
  return {
    contentType: signature.contentType,
    ext: signature.ext,
    byteLength: bytes.length,
    bytes,
  };
}

/**
 * Slip storage adapter contract:
 *   async store({ shopId, dataUrl })
 *     -> { storageKey: string|null,   // private R2 key when stored there
 *          inlineDataUrl: string|null,// base64 fallback (no R2)
 *          contentType, byteLength }
 *   async delete(storageKey) -> boolean  // best-effort, never throws;
 *                                        // compensating cleanup when
 *                                        // the order tx fails after upload
 *   signedGetUrl(storageKey) -> string|null // short-lived presigned GET,
 *                                        // null for inline storage
 * Exactly one of storageKey / inlineDataUrl is non-null from store().
 */
export class InlineBase64SlipStorage {
  constructor() {
    this.name = 'inline-base64';
  }

  async store({ dataUrl }) {
    const { contentType, byteLength } = validateSlipDataUrl(dataUrl);
    return { storageKey: null, inlineDataUrl: dataUrl, contentType, byteLength };
  }

  async delete() {
    return false;
  }

  signedGetUrl() {
    return null;
  }
}

/**
 * R2 slip config from env, or null when no dedicated private slip
 * bucket is configured. Unlike product images this needs no
 * R2_PUBLIC_BASE_URL — slips are private and must never get a
 * public URL. R2_SLIP_BUCKET is REQUIRED and must differ from the
 * public image bucket R2_BUCKET (fail closed, audit P1-1);
 * R2_ENDPOINT overrides the S3 endpoint.
 */
export function slipStorageConfig(env = process.env) {
  const {
    R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
    R2_BUCKET, R2_SLIP_BUCKET, R2_ENDPOINT,
  } = env;
  if (
    !R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY ||
    !R2_SLIP_BUCKET || R2_SLIP_BUCKET === R2_BUCKET
  ) {
    return null;
  }
  return {
    accountId: R2_ACCOUNT_ID,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    bucket: R2_SLIP_BUCKET,
    endpoint: (R2_ENDPOINT ||
      `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`).replace(/\/+$/, ''),
  };
}

/**
 * True when some R2 env is present but the slip bucket config is
 * missing/invalid — an operator misconfiguration that must fail
 * loud in production rather than fall back anywhere.
 */
export function isSlipStorageMisconfigured(env = process.env) {
  if (slipStorageConfig(env)) return false;
  return Boolean(
    env.R2_ACCOUNT_ID || env.R2_ACCESS_KEY_ID ||
    env.R2_SECRET_ACCESS_KEY || env.R2_BUCKET || env.R2_SLIP_BUCKET,
  );
}

/** Fail-closed adapter: slip checkout 503s, nothing is stored. */
export class UnconfiguredSlipStorage {
  constructor() {
    this.name = 'unconfigured';
  }

  async store({ dataUrl }) {
    validateSlipDataUrl(dataUrl);
    throw new ServiceError(
      'STORAGE_NOT_CONFIGURED',
      'payment slip storage is not configured; please try again later',
    );
  }

  async delete() {
    return false;
  }

  signedGetUrl() {
    return null;
  }
}

export function isR2Configured(env = process.env) {
  return slipStorageConfig(env) !== null;
}

/** Only keys this module minted may be signed or deleted. */
function isPrivateSlipKey(storageKey) {
  return (
    typeof storageKey === 'string' &&
    storageKey.startsWith(`${SLIP_PRIVATE_PREFIX}/`) &&
    !storageKey.includes('..')
  );
}

export class R2SlipStorage {
  constructor(config, fetchImpl = fetch) {
    this.name = 'r2-private';
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  async store({ shopId, dataUrl }) {
    // Validate first: junk is a 400 and never reaches R2.
    const { contentType, ext, byteLength, bytes } = validateSlipDataUrl(dataUrl);
    // Server-generated key; the uuid segment is unguessable and the
    // shopId segment scopes the object to its tenant.
    const storageKey = `${SLIP_PRIVATE_PREFIX}/${shopId}/${randomUUID()}.${ext}`;
    try {
      await signedR2Request(this.config, {
        method: 'PUT',
        key: storageKey,
        body: bytes,
        contentType,
        fetchImpl: this.fetchImpl,
      });
    } catch {
      // No detail leak (status/endpoint/credentials stay server-side);
      // the checkout route turns this into a clear 503 and creates
      // no order.
      throw new ServiceError(
        'STORAGE_NOT_CONFIGURED',
        'payment slip storage is unavailable; please try again',
      );
    }
    return { storageKey, inlineDataUrl: null, contentType, byteLength };
  }

  /** Best-effort compensating delete; never throws. */
  async delete(storageKey) {
    if (!isPrivateSlipKey(storageKey)) return false;
    try {
      await signedR2Request(this.config, {
        method: 'DELETE',
        key: storageKey,
        fetchImpl: this.fetchImpl,
      });
      return true;
    } catch (err) {
      console.error('payment slip object delete failed', err?.message);
      return false;
    }
  }

  /**
   * Short-lived presigned GET for an authorized shop member.
   * Returns null for keys outside the private slip prefix so a
   * tampered/foreign key can never be signed through this path.
   */
  signedGetUrl(storageKey, { expiresSeconds = SLIP_SIGNED_URL_TTL_SECONDS } = {}) {
    if (!isPrivateSlipKey(storageKey)) return null;
    return presignR2GetUrl(this.config, storageKey, { expiresSeconds });
  }
}

export function getSlipStorage(env = process.env, fetchImpl = fetch) {
  const config = slipStorageConfig(env);
  if (config) return new R2SlipStorage(config, fetchImpl);
  // Production with partial R2 config: fail closed (503 at slip
  // checkout). Inline base64 remains only for no-R2/dev/test mode.
  if (env.NODE_ENV === 'production' && isSlipStorageMisconfigured(env)) {
    return new UnconfiguredSlipStorage();
  }
  return new InlineBase64SlipStorage();
}

/**
 * Order-detail slip view. `row` carries payment_slip_url (inline
 * data URL, legacy/no-R2) and payment_slip_storage_key (private R2
 * key). The raw storage key is NEVER returned to clients: inline
 * slips pass through as before, R2 slips become a presigned URL
 * that expires in SLIP_SIGNED_URL_TTL_SECONDS. Callers must have
 * already authorized the requester as a member of the order's
 * shop (shopRoute + shop-scoped query) — this helper does no authz.
 * If R2 config has been removed since the slip was stored, the
 * slip is reported present but unavailable (url null) instead of
 * leaking the key or failing the whole order detail.
 */
export function slipViewForOrder(row, env = process.env, fetchImpl = fetch) {
  const inline = row?.payment_slip_url ?? null;
  const storageKey = row?.payment_slip_storage_key ?? null;
  if (inline) {
    return {
      has_payment_slip: true,
      payment_slip_url: inline,
      payment_slip_url_expires_at: null,
    };
  }
  if (!storageKey) {
    return {
      has_payment_slip: false,
      payment_slip_url: null,
      payment_slip_url_expires_at: null,
    };
  }
  const storage = getSlipStorage(env, fetchImpl);
  const url = storage.signedGetUrl(storageKey);
  return {
    has_payment_slip: true,
    payment_slip_url: url,
    payment_slip_url_expires_at: url
      ? new Date(Date.now() + SLIP_SIGNED_URL_TTL_SECONDS * 1000).toISOString()
      : null,
  };
}
