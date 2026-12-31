import { readFile } from 'node:fs/promises';
import {
  deriveCsrfToken,
  generateToken,
  sha256Hex,
  SESSION_ABSOLUTE_MS,
  SESSION_COOKIE_NAME,
} from '../../src/auth/session.js';

/**
 * Shared first-party-auth test helpers.
 *
 * seedUserSession(db, { email, verified, platformAdmin, displayName,
 * status, origin }) inserts a user + session directly (superuser
 * fixture insert, bypassing RLS like other test fixtures) and
 * returns { userId, email, rawToken, csrfToken, headers } where
 * headers = { Cookie, 'x-csrf-token', Origin } is directly usable
 * with supertest .set(headers). The session is real: the app
 * resolves it from user_sessions exactly as in production.
 */

export const ALL_MIGRATIONS = [
  '0001_db01_foundation.sql',
  '0002_db02_auth_tenancy.sql',
  '0003_db03_central_catalog.sql',
  '0004_rls_grants.sql',
  '0005_db04_shop_catalog_pricing.sql',
  '0006_db05_inventory.sql',
  '0007_db06_customers_orders_payments.sql',
  '0008_rls_grants_slice2.sql',
  '0009_db07_finance_subscription.sql',
  '0010_db08_audit_ops.sql',
  '0011_rls_grants_slice3.sql',
  '0012_product_metadata.sql',
  '0013_phase2a_storefront.sql',
  '0014_first_party_auth.sql',
  '0020_user_phone.sql', // additive; auth code selects users.phone
  '0021_shop_branding.sql',
  '0022_competitor_features.sql',
  '0023_full_payment_cod.sql', // additive; shop routes select logo/banner
  '0024_communication_core.sql', // additive; communication channel routes
];

export async function applyMigrations(db, files = ALL_MIGRATIONS) {
  for (const file of files) {
    const sql = await readFile(
      new URL(`../../migrations/${file}`, import.meta.url),
      'utf8',
    );
    await db.exec(sql);
  }
}

/**
 * PGlite is a single connection: adapt it to the pg Pool shape the
 * app expects, serializing transactions with a mutex and switching
 * to the app role inside each transaction.
 */
export function pglitePool(db) {
  let chain = Promise.resolve();
  return {
    connect() {
      let release;
      const acquired = new Promise((resolve) => {
        release = resolve;
      });
      const wait = chain;
      chain = chain.then(() => acquired);
      return wait.then(() => ({
        async query(sql, params) {
          const result = await db.query(sql, params);
          if (/^\s*BEGIN/i.test(sql)) {
            await db.exec('SET LOCAL ROLE cosmatic_app');
          }
          return result;
        },
        release: () => release(),
      }));
    },
  };
}

export async function seedUserSession(
  db,
  {
    email,
    verified = true,
    platformAdmin = false,
    displayName = null,
    status = 'active',
    origin = 'http://localhost:5173',
  } = {},
) {
  if (!email) throw new Error('seedUserSession requires an email');
  const normalized = email.trim().toLowerCase();
  const { rows } = await db.query(
    `INSERT INTO users (display_name, email, email_verified_at, status)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [
      displayName ?? normalized.split('@')[0],
      normalized,
      verified ? new Date().toISOString() : null,
      status,
    ],
  );
  const userId = rows[0].id;
  if (platformAdmin) {
    await db.query(
      `INSERT INTO platform_admins (user_id, role) VALUES ($1, 'catalog_admin')`,
      [userId],
    );
  }
  const rawToken = generateToken();
  const csrfToken = deriveCsrfToken(rawToken);
  const now = new Date();
  const { rows: sessionRows } = await db.query(
    `INSERT INTO user_sessions
       (user_id, token_hash, csrf_token_hash, created_at, last_seen_at, expires_at, user_agent)
     VALUES ($1, $2, $3, $4, $4, $5, 'vitest')
     RETURNING id`,
    [
      userId,
      sha256Hex(rawToken),
      sha256Hex(csrfToken),
      now.toISOString(),
      new Date(now.getTime() + SESSION_ABSOLUTE_MS).toISOString(),
    ],
  );
  return {
    userId,
    email: normalized,
    sessionId: sessionRows[0].id,
    rawToken,
    csrfToken,
    headers: {
      Cookie: `${SESSION_COOKIE_NAME}=${rawToken}`,
      'x-csrf-token': csrfToken,
      Origin: origin,
    },
  };
}

/** Extract the cosmatic_session value from a supertest response. */
export function sessionCookieFromResponse(res) {
  const setCookie = res.headers['set-cookie'] ?? [];
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  const found = list.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!found) return null;
  const value = found.split(';')[0].slice(SESSION_COOKIE_NAME.length + 1);
  return { rawToken: value, header: found };
}

export function headersForRawToken(rawToken, origin = 'http://localhost:5173') {
  return {
    Cookie: `${SESSION_COOKIE_NAME}=${rawToken}`,
    'x-csrf-token': deriveCsrfToken(rawToken),
    Origin: origin,
  };
}
