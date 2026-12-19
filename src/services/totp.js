import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { ServiceError } from './errors.js';

/**
 * TOTP (RFC 6238, HMAC-SHA1, 30s step, 6 digits) for platform
 * admin MFA (spec §3.4), plus secret storage encryption.
 *
 * Secret storage: a TOTP secret must be recoverable server-side to
 * verify codes, so it cannot be hashed like a password/token.
 * Production enrollment therefore REQUIRES MFA_ENCRYPTION_KEY
 * (32 bytes, base64 or 64-char hex) and stores AES-256-GCM
 * ciphertext in platform_admins.mfa_secret_encrypted. Without the
 * key, enrollment is refused in production. In non-production the
 * secret may be stored with a `plain:` prefix for local dev only.
 * BLOCKER (documented): no KMS/HSM is available in this stack, so
 * the encryption key lives in the server environment; a DB dump
 * alone does not reveal secrets, but env+DB compromise does.
 * Rotate by re-enrolling admins after changing the key.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new ServiceError('VALIDATION', 'invalid base32 secret');
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 160-bit secret, base32 (authenticator-app compatible). */
export function generateTotpSecret() {
  return base32Encode(randomBytes(20));
}

export function hotp(secretBase32, counter, digits = 6) {
  const key = base32Decode(secretBase32);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totp(secretBase32, { time = Date.now(), digits = 6, period = 30 } = {}) {
  const counter = Math.floor(time / 1000 / period);
  return hotp(secretBase32, counter, digits);
}

/**
 * Verify a code with a ±window step tolerance.
 * Returns the matched counter (for replay tracking) or null.
 */
export function verifyTotp(
  secretBase32,
  code,
  { time = Date.now(), digits = 6, period = 30, window = 1 } = {},
) {
  const normalized = String(code ?? '').replace(/\s/g, '');
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return null;
  const current = Math.floor(time / 1000 / period);
  for (let drift = -window; drift <= window; drift += 1) {
    const counter = current + drift;
    const expected = hotp(secretBase32, counter, digits);
    if (
      timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))
    ) {
      return counter;
    }
  }
  return null;
}

export function otpauthUrl({ secret, account, issuer = 'COSMATIC' }) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ---------------------------------------------------- secret storage

function encryptionKey(env = process.env) {
  const raw = env.MFA_ENCRYPTION_KEY;
  if (!raw) return null;
  const key = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, 'hex')
    : Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new ServiceError(
      'AUTH_NOT_CONFIGURED',
      'MFA_ENCRYPTION_KEY must be 32 bytes (base64 or 64-char hex)',
    );
  }
  return key;
}

export function encryptTotpSecret(secret, env = process.env) {
  const key = encryptionKey(env);
  if (!key) {
    if (env.NODE_ENV === 'production') {
      throw new ServiceError(
        'AUTH_NOT_CONFIGURED',
        'MFA_ENCRYPTION_KEY is required to enroll MFA in production',
      );
    }
    return `plain:${secret}`;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(secret, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    'enc:v1',
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

export function decryptTotpSecret(stored, env = process.env) {
  if (!stored) return null;
  if (stored.startsWith('plain:')) {
    if (env.NODE_ENV === 'production') {
      throw new ServiceError(
        'AUTH_NOT_CONFIGURED',
        'plaintext MFA secret found in production; re-enroll with MFA_ENCRYPTION_KEY set',
      );
    }
    return stored.slice('plain:'.length);
  }
  const [scheme, version, iv, tag, ciphertext] = stored.split(':');
  if (scheme !== 'enc' || version !== 'v1' || !iv || !tag || !ciphertext) {
    throw new ServiceError('VALIDATION', 'unrecognized MFA secret format');
  }
  const key = encryptionKey(env);
  if (!key) {
    throw new ServiceError(
      'AUTH_NOT_CONFIGURED',
      'MFA_ENCRYPTION_KEY is required to verify MFA',
    );
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

/** Key material for signing the short-lived MFA challenge cookie. */
export function mfaCookieKey(storedSecret, env = process.env) {
  const key = encryptionKey(env);
  if (key) return key;
  if (env.NODE_ENV === 'production') {
    throw new ServiceError(
      'AUTH_NOT_CONFIGURED',
      'MFA_ENCRYPTION_KEY is required in production',
    );
  }
  // Dev only: derive from the stored secret representation.
  return createHmac('sha256', 'cosmatic-mfa-dev')
    .update(String(storedSecret ?? ''))
    .digest();
}
