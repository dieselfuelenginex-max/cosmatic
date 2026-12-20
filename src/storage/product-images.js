import { createHash, createHmac } from 'node:crypto';
import { ServiceError } from '../services/errors.js';

/**
 * Product-image storage adapter (catalog images, migration 0017).
 *
 * Upload path (chosen over presigned browser PUTs): the client
 * POSTs { contentType, dataBase64, altText } to the API; the server
 * validates magic bytes + size + dimensions, then PUTs the bytes to
 * Cloudflare R2 with an AWS SigV4 signed request (node:crypto only,
 * no new dependency) and stores only metadata + public URL in
 * PostgreSQL. Base64 is never stored in the DB.
 *
 * Configuration (all required for uploads; URL-added images always
 * work without it):
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
 *   R2_BUCKET, R2_PUBLIC_BASE_URL (public domain / r2.dev URL the
 *   stored `url` is built from), optional R2_ENDPOINT override
 *   (defaults to https://<account>.r2.cloudflarestorage.com).
 *
 * Unconfigured upload -> ServiceError STORAGE_NOT_CONFIGURED (503).
 * Validation runs BEFORE the configuration check in the routes, so
 * an invalid image is a 400 even when storage is unconfigured.
 */

export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_MAX_DIMENSION = 12000;
export const PRODUCT_IMAGES_PER_PRODUCT_MAX = 8;

const TYPES = {
  'image/jpeg': { ext: 'jpg' },
  'image/png': { ext: 'png' },
  'image/webp': { ext: 'webp' },
};

function sniffContentType(b) {
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  ) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    b.length >= 12 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP'
  ) return 'image/webp';
  return null;
}

function pngDimensions(b) {
  // IHDR is the first chunk: width/height BE uint32 at 16/20.
  if (b.length < 24 || b.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function jpegDimensions(b) {
  // Walk markers until a Start-Of-Frame (C0/C1/C2) segment.
  let offset = 2;
  while (offset + 9 < b.length) {
    if (b[offset] !== 0xff) return null;
    const marker = b[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: b.readUInt16BE(offset + 5), width: b.readUInt16BE(offset + 7) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = b.readUInt16BE(offset + 2);
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

function webpDimensions(b) {
  if (b.length < 30) return null;
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return {
      width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)),
      height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)),
    };
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  if (chunk === 'VP8 ') {
    // Lossy: frame tag (3) + magic 9d 01 2a, then 14-bit dims.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return {
      width: b.readUInt16LE(26) & 0x3fff,
      height: b.readUInt16LE(28) & 0x3fff,
    };
  }
  return null;
}

const DIMENSIONS = {
  'image/png': pngDimensions,
  'image/jpeg': jpegDimensions,
  'image/webp': webpDimensions,
};

/**
 * Validate an uploaded product image. `dataBase64` may be raw base64
 * or a data: URL. Returns { bytes, contentType, ext, width, height,
 * byteSize } or throws ServiceError VALIDATION (400).
 */
export function validateProductImage({ contentType, dataBase64 } = {}) {
  const declared = contentType === 'image/jpg' ? 'image/jpeg' : contentType;
  if (!TYPES[declared]) {
    throw new ServiceError(
      'VALIDATION',
      'contentType must be image/jpeg, image/png or image/webp',
    );
  }
  if (typeof dataBase64 !== 'string' || dataBase64.length === 0) {
    throw new ServiceError('VALIDATION', 'dataBase64 is required');
  }
  let base64 = dataBase64;
  const dataUrl = /^data:([^;,]+);base64,(.*)$/s.exec(base64);
  if (dataUrl) base64 = dataUrl[2];
  base64 = base64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) {
    throw new ServiceError('VALIDATION', 'dataBase64 is not valid base64');
  }
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const decodedBytes = Math.floor((base64.length * 3) / 4) - padding;
  if (decodedBytes > PRODUCT_IMAGE_MAX_BYTES) {
    throw new ServiceError('VALIDATION', 'product image must be at most 5MB');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length === 0 || bytes.length > PRODUCT_IMAGE_MAX_BYTES) {
    throw new ServiceError('VALIDATION', 'product image must be at most 5MB');
  }
  const sniffed = sniffContentType(bytes);
  if (!sniffed) {
    throw new ServiceError(
      'VALIDATION',
      'image content is not a jpeg/png/webp file',
    );
  }
  if (sniffed !== declared) {
    throw new ServiceError(
      'VALIDATION',
      'image content does not match its declared contentType',
    );
  }
  const dims = DIMENSIONS[sniffed](bytes);
  if (
    !dims ||
    !Number.isInteger(dims.width) || !Number.isInteger(dims.height) ||
    dims.width <= 0 || dims.height <= 0 ||
    dims.width > PRODUCT_IMAGE_MAX_DIMENSION ||
    dims.height > PRODUCT_IMAGE_MAX_DIMENSION
  ) {
    throw new ServiceError(
      'VALIDATION',
      'image dimensions could not be read or are out of range',
    );
  }
  return {
    bytes,
    contentType: sniffed,
    ext: TYPES[sniffed].ext,
    width: dims.width,
    height: dims.height,
    byteSize: bytes.length,
  };
}

/** R2 config from env, or null when uploads are not configured. */
export function productImageStorageConfig(env = process.env) {
  const {
    R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
    R2_BUCKET, R2_PUBLIC_BASE_URL, R2_ENDPOINT,
  } = env;
  if (
    !R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY ||
    !R2_BUCKET || !R2_PUBLIC_BASE_URL
  ) {
    return null;
  }
  return {
    accountId: R2_ACCOUNT_ID,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    bucket: R2_BUCKET,
    publicBaseUrl: R2_PUBLIC_BASE_URL.replace(/\/+$/, ''),
    endpoint: (R2_ENDPOINT ||
      `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`).replace(/\/+$/, ''),
  };
}

export function isProductImageStorageConfigured(env = process.env) {
  return productImageStorageConfig(env) !== null;
}

export function assertProductImageStorageConfigured(env = process.env) {
  const config = productImageStorageConfig(env);
  if (!config) {
    throw new ServiceError(
      'STORAGE_NOT_CONFIGURED',
      'image upload storage (R2) is not configured; add the image by URL instead',
    );
  }
  return config;
}

/**
 * Server-generated object keys (never client-chosen). Extension
 * matches the validated content type.
 */
export function platformImageKey(productId, imageId, ext) {
  return `platform/catalog/${productId}/${imageId}.${ext}`;
}
export function shopImageKey(shopId, shopProductId, imageId, ext) {
  return `shops/${shopId}/products/${shopProductId}/${imageId}.${ext}`;
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}
function hmac(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

/** AWS SigV4 signed request to R2 (S3 API, region "auto").
 * Exported for reuse by private slip storage (slip-storage.js) so
 * there is exactly one SigV4 implementation. `config` needs
 * { accessKeyId, secretAccessKey, bucket, endpoint }. */
export async function signedR2Request(config, { method, key, body, contentType, fetchImpl }) {
  const url = new URL(`${config.endpoint}/${config.bucket}/${key}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body ?? '');
  const headers = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['content-type'] = contentType;
  const signedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders =
    signedHeaderNames.map((n) => `${n}:${headers[n]}\n`).join('');
  const canonicalRequest = [
    method,
    url.pathname,
    '',
    canonicalHeaders,
    signedHeaderNames.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest),
  ].join('\n');
  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning)
    .update(stringToSign)
    .digest('hex');
  headers.authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaderNames.join(';')}, Signature=${signature}`;

  const response = await fetchImpl(url, { method, headers, body });
  if (!response.ok) {
    throw new ServiceError(
      'STORAGE_NOT_CONFIGURED',
      `object storage request failed (${response.status})`,
    );
  }
  return response;
}

/**
 * Upload validated bytes to R2. Returns { objectKey, url }.
 * Throws STORAGE_NOT_CONFIGURED when R2 env is missing.
 */
export async function uploadProductImage(
  { key, bytes, contentType },
  env = process.env,
  fetchImpl = fetch,
) {
  const config = assertProductImageStorageConfigured(env);
  await signedR2Request(config, {
    method: 'PUT', key, body: bytes, contentType, fetchImpl,
  });
  return { objectKey: key, url: `${config.publicBaseUrl}/${key}` };
}

/** Best-effort object delete; never throws (orphan is preferable to
 * failing the DB delete the user asked for). */
export async function deleteProductImageObject(
  objectKey,
  env = process.env,
  fetchImpl = fetch,
) {
  if (!objectKey) return false;
  const config = productImageStorageConfig(env);
  if (!config) return false;
  try {
    await signedR2Request(config, {
      method: 'DELETE', key: objectKey, fetchImpl,
    });
    return true;
  } catch (err) {
    console.error('product image object delete failed', objectKey, err?.message);
    return false;
  }
}

/**
 * Presigned SigV4 GET URL for a PRIVATE object (payment slips).
 * Query-string auth, host-only signed header, UNSIGNED-PAYLOAD.
 * Callers must only mint these server-side after authorizing the
 * requester; the URL is a bearer credential until it expires, so
 * keep expiresSeconds short (default 5 minutes, hard cap 15).
 */
export function presignR2GetUrl(config, key, { expiresSeconds = 300, now = new Date() } = {}) {
  const expires = Math.min(Math.max(1, Math.floor(expiresSeconds)), 900);
  const url = new URL(`${config.endpoint}/${config.bucket}/${key}`);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  });
  const canonicalQuery = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const canonicalRequest = [
    'GET',
    url.pathname,
    canonicalQuery,
    `host:${url.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest),
  ].join('\n');
  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning)
    .update(stringToSign)
    .digest('hex');
  return `${url.origin}${url.pathname}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
