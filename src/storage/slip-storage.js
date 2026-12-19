import { ServiceError } from '../services/errors.js';

/**
 * Payment-slip storage boundary (spec §8, hardening brief §7 P1).
 *
 * BLOCKER (documented, owner decision): Cloudflare R2 is the
 * approved object store but no R2 credentials are configured, so
 * slips currently stay as base64 data URLs in PostgreSQL
 * (orders.payment_slip_url). To keep that safe until R2 lands:
 *  - strict validation: data-URL shape, decoded size <= 2MB, and
 *    MAGIC-BYTE verification — the declared MIME type must match
 *    the actual file signature (browser-supplied type is never
 *    trusted on its own);
 *  - the adapter interface below is the only path slips take, so
 *    switching to R2 (private objects, signed access, storage key
 *    in orders.payment_slip_storage_key) is a one-file change;
 *  - if R2 env vars ARE set but no R2 client is implemented yet,
 *    store() fails loudly instead of silently falling back to
 *    base64 contrary to the operator's configuration.
 *
 * R2 configuration (read from process.env; not yet in the env
 * schema): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
 * R2_BUCKET. Never log slip contents.
 */

export const SLIP_MAX_DECODED_BYTES = 2 * 1024 * 1024;

const SIGNATURES = {
  png: {
    contentType: 'image/png',
    matches: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  },
  jpeg: {
    contentType: 'image/jpeg',
    matches: (b) =>
      b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  webp: {
    contentType: 'image/webp',
    matches: (b) =>
      b.length >= 12 &&
      b.toString('ascii', 0, 4) === 'RIFF' &&
      b.toString('ascii', 8, 12) === 'WEBP',
  },
};
SIGNATURES.jpg = SIGNATURES.jpeg;

/**
 * Validate a slip data URL. Returns
 * { contentType, byteLength, bytes } or throws ServiceError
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
  return { contentType: signature.contentType, byteLength: bytes.length, bytes };
}

/**
 * Slip storage adapter contract:
 *   async store({ shopId, dataUrl })
 *     -> { storageKey: string|null,   // R2 object key when stored there
 *          inlineDataUrl: string|null,// base64 fallback (current)
 *          contentType, byteLength }
 * Exactly one of storageKey / inlineDataUrl is non-null.
 */
export class InlineBase64SlipStorage {
  constructor() {
    this.name = 'inline-base64';
  }

  async store({ dataUrl }) {
    const { contentType, byteLength } = validateSlipDataUrl(dataUrl);
    // BLOCKER: R2 not configured — validated base64 stays in
    // orders.payment_slip_url (see file header).
    return { storageKey: null, inlineDataUrl: dataUrl, contentType, byteLength };
  }
}

class UnimplementedR2SlipStorage {
  constructor() {
    this.name = 'r2-unimplemented';
  }

  async store() {
    throw new ServiceError(
      'STORAGE_NOT_CONFIGURED',
      'R2 slip storage is configured but not implemented yet; ' +
        'refusing to silently store slips as base64',
    );
  }
}

export function isR2Configured(env = process.env) {
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET,
  );
}

export function getSlipStorage(env = process.env) {
  return isR2Configured(env)
    ? new UnimplementedR2SlipStorage()
    : new InlineBase64SlipStorage();
}
