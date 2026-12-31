import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ServiceError } from '../services/errors.js';

/**
 * AES-256-GCM encryption for provider secrets at rest (Messenger
 * Page tokens), same pattern as src/services/totp.js but with a
 * separate COMMUNICATION_ENCRYPTION_KEY and NO plaintext fallback:
 * a missing/invalid key fails closed in every environment, so a
 * token can never be stored or read back unencrypted by accident.
 * Key: 32 bytes as 64 hex chars or base64.
 * Format: enc:v1:<iv>:<tag>:<ciphertext> (base64url parts).
 */

function encryptionKey(env = process.env) {
  const raw = env.COMMUNICATION_ENCRYPTION_KEY;
  if (!raw) {
    throw new ServiceError(
      'AUTH_NOT_CONFIGURED',
      'COMMUNICATION_ENCRYPTION_KEY is required for communication secrets',
    );
  }
  const key = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, 'hex')
    : Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new ServiceError(
      'AUTH_NOT_CONFIGURED',
      'COMMUNICATION_ENCRYPTION_KEY must be 32 bytes (base64 or 64-char hex)',
    );
  }
  return key;
}

export function encryptCommunicationSecret(plaintext, env = process.env) {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new ServiceError('VALIDATION', 'secret to encrypt must be a non-empty string');
  }
  const key = encryptionKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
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

export function decryptCommunicationSecret(stored, env = process.env) {
  if (!stored) return null;
  const [scheme, version, iv, tag, ciphertext] = String(stored).split(':');
  if (scheme !== 'enc' || version !== 'v1' || !iv || !tag || !ciphertext) {
    throw new ServiceError('VALIDATION', 'unrecognized communication secret format');
  }
  const key = encryptionKey(env);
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
