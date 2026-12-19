import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AuthError } from './errors.js';

/**
 * Password hashing.
 *
 * Primary: Argon2id via the `argon2` package (prebuilt binaries;
 * verified installable/runnable in this environment and Node >= 20).
 * Parameters are the OWASP-recommended minimum profile:
 *   memoryCost 19456 KiB (19 MiB), timeCost 2, parallelism 1.
 * The 19 MiB profile is deliberate for the 512 MB free-tier instance:
 * concurrent logins are additionally bounded by the PG rate limiter.
 * Stored form is the standard PHC string ($argon2id$v=19$m=...,t=...,p=...).
 *
 * Fallback: if the native argon2 module cannot load at runtime
 * (e.g. a platform without a prebuild), hashing falls back to Node
 * crypto.scrypt with N=32768, r=8, p=1, 64-byte key, 16-byte salt,
 * stored as $scrypt$N=32768,r=8,p=1$<salt-b64>$<hash-b64>.
 * verifyPassword dispatches on the stored prefix, so hashes made by
 * either path keep verifying after the other becomes available.
 *
 * Policy: 12..128 characters, no composition rules.
 */

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const ARGON2_PARAMS = Object.freeze({
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
});

export const SCRYPT_PARAMS = Object.freeze({ N: 32768, r: 8, p: 1, keylen: 64 });

const scryptAsync = promisify(scrypt);

let argon2Promise = null;
function loadArgon2() {
  if (!argon2Promise) {
    argon2Promise = import('argon2')
      .then((mod) => mod.default ?? mod)
      .catch(() => null);
  }
  return argon2Promise;
}

/** Which hasher new hashes will use: 'argon2id' or 'scrypt'. */
export async function activePasswordHasher() {
  return (await loadArgon2()) ? 'argon2id' : 'scrypt';
}

export function assertPasswordPolicy(password) {
  if (
    typeof password !== 'string' ||
    password.length < PASSWORD_MIN_LENGTH ||
    password.length > PASSWORD_MAX_LENGTH
  ) {
    throw new AuthError(
      'VALIDATION',
      `password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`,
    );
  }
}

async function hashWithScrypt(password) {
  const { N, r, p, keylen } = SCRYPT_PARAMS;
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, keylen, {
    N,
    r,
    p,
    maxmem: 128 * N * r * p + 1024 * 1024,
  });
  return `$scrypt$N=${N},r=${r},p=${p}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

async function verifyScrypt(password, encoded) {
  const parts = encoded.split('$'); // ['', 'scrypt', 'N=..,r=..,p=..', salt, hash]
  if (parts.length !== 5) return false;
  const params = Object.fromEntries(
    parts[2].split(',').map((kv) => {
      const [k, v] = kv.split('=');
      return [k, Number(v)];
    }),
  );
  const { N, r, p } = params;
  if (![N, r, p].every((n) => Number.isSafeInteger(n) && n > 0)) return false;
  const salt = Buffer.from(parts[3], 'base64');
  const expected = Buffer.from(parts[4], 'base64');
  if (salt.length === 0 || expected.length === 0) return false;
  const derived = await scryptAsync(password, salt, expected.length, {
    N,
    r,
    p,
    maxmem: 128 * N * r * p + 1024 * 1024,
  });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export async function hashPassword(password) {
  assertPasswordPolicy(password);
  const argon2 = await loadArgon2();
  if (argon2) {
    return argon2.hash(password, { type: argon2.argon2id, ...ARGON2_PARAMS });
  }
  return hashWithScrypt(password);
}

/** Constant-shape verify; false (never throws) for malformed hashes. */
export async function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || typeof encoded !== 'string') return false;
  try {
    if (encoded.startsWith('$argon2')) {
      const argon2 = await loadArgon2();
      if (!argon2) return false;
      return await argon2.verify(encoded, password);
    }
    if (encoded.startsWith('$scrypt$')) {
      return await verifyScrypt(password, encoded);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Precomputed dummy hash verified on unknown-email / no-password
 * logins so response timing does not reveal whether an account
 * exists. Generated lazily once per process with the active hasher.
 */
let dummyHashPromise = null;
export function dummyPasswordHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('dummy-password-for-timing-only');
  }
  return dummyHashPromise;
}
