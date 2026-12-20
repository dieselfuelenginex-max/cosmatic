#!/usr/bin/env node
/**
 * Seed clearly-marked TEST pilot data for manual / journey testing.
 *
 * Usage:
 *   node scripts/seed-pilot-test-data.js
 *     Dry-run (default): prints the plan only. No database is read
 *     or written and no passwords are required.
 *
 *   PILOT_ADMIN_PASSWORD=... PILOT_OWNER_A_PASSWORD=... \
 *   PILOT_OWNER_B_PASSWORD=... PILOT_STAFF_PASSWORD=... \
 *   PILOT_STAGING_BRANCH=staging \
 *   node scripts/seed-pilot-test-data.js --apply --i-understand-staging
 *     Apply to the Neon staging branch named by
 *     DATABASE_MIGRATION_URL (fallback DATABASE_URL; either may be
 *     supplied via .env, passwords are environment-only). Talks to
 *     Neon over its HTTPS SQL endpoint, like
 *     scripts/seed-central-from-shop.js.
 *
 * Safety:
 *   - --apply to any non-local host requires BOTH
 *     --i-understand-staging AND PILOT_STAGING_BRANCH=staging.
 *     That includes the production Neon endpoint
 *     ep-divine-frost-biyqfylj (pooled "-pooler" and direct
 *     forms): without both acknowledgements it is refused.
 *     Operators must still point DATABASE_MIGRATION_URL at the
 *     staging branch endpoint — the flags are an acknowledgement,
 *     not proof of which branch a URL targets.
 *   - Shop slugs moon / moonb / cosmic are always refused.
 *   - If pilot-a / pilot-b already exist but are not the planned
 *     TEST shops (name marker + planned owner), seeding refuses
 *     instead of taking them over.
 *   - Apply refuses before any network/database work when a pilot
 *     password env var is missing or outside the 12-128 policy.
 *     Passwords are hashed with src/auth/password.js (Argon2id)
 *     and never printed or stored in plaintext.
 *
 * Data (all names/notes/SKUs/references carry a TEST marker):
 *   - 1 platform admin (super_admin), 2 shops pilot-a / pilot-b
 *     with distinct owners and distinct MANAGER staff (the only
 *     staff role in the shop_members enum is OWNER / MANAGER;
 *     both staff users share PILOT_STAFF_PASSWORD).
 *   - 1 central brand/category/product/variant/ingredient, listed
 *     in both shops at different prices, plus 1 custom product per
 *     shop; prices, price history, inventory balances + movements.
 *   - 2 customers per shop (primary has a default address).
 *   - Per shop: a confirmed COD order (cod_pending), a completed
 *     paid COD order with a recorded cash payment + allocation,
 *     and a KBZPay order pending slip verification with an inline
 *     TEST slip. Subscriptions: pilot-a pro (paid invoice +
 *     subscription payment), pilot-b basic (issued invoice).
 *
 * Idempotent: every row is found by a stable natural key (email,
 * slug, SKU, shop+phone, shop+order_number, external reference,
 * movement/price-history reason marker, ...) before inserting.
 * Re-running creates no duplicates; it re-asserts TEST user/shop/
 * listing fields and prices, rotates a password hash only when
 * the env password changed, and leaves existing order rows and
 * inventory balances untouched (so pilot activity is not reset).
 * The Neon HTTPS endpoint is one statement per request, so apply
 * is not a single transaction — a partial failure is safe to
 * re-run for the same reason.
 *
 * Programmatic use (tests): planSeed(), assertSafeTarget() and
 * seedWithQuery(query, { passwords }) are exported. `query` is
 * (sql, params) => Promise<rows[]> (a { rows } result is also
 * accepted), which lets tests drive the seed against PGlite.
 * The query function must run with platform RLS context (or a
 * BYPASSRLS migration role): the CLI's Neon transport sends each
 * statement as a two-query batch whose first statement is
 * set_config('app.is_platform_admin', 'true', true), so FORCE RLS
 * passes even for the NOBYPASSRLS migrator role.
 * Importing this module never runs the CLI.
 */
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  hashPassword,
  verifyPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../src/auth/password.js';

export const PROD_NEON_ENDPOINT = 'ep-divine-frost-biyqfylj';
export const FORBIDDEN_SHOP_SLUGS = Object.freeze(['moon', 'moonb', 'cosmic']);
export const PILOT_PASSWORD_ENV = Object.freeze({
  admin: 'PILOT_ADMIN_PASSWORD',
  ownerA: 'PILOT_OWNER_A_PASSWORD',
  ownerB: 'PILOT_OWNER_B_PASSWORD',
  staff: 'PILOT_STAFF_PASSWORD',
});

// 1x1 transparent PNG, the same TEST slip shape the storefront
// tests use; magic bytes match the declared image/png type.
export const TEST_SLIP_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';

const mmk = (major) => major * 100; // MMK minor units, exponent 2.
const DAY_MS = 24 * 60 * 60 * 1000;

/** Pure description of everything the seed creates. No secrets. */
export function planSeed() {
  return {
    marker: 'TEST',
    passwordEnv: { ...PILOT_PASSWORD_ENV },
    users: [
      {
        key: 'admin',
        email: 'pilot-admin@test.example.com',
        displayName: 'TEST Pilot Admin',
        passwordKey: 'admin',
        platformRole: 'super_admin',
      },
      {
        key: 'ownerA',
        email: 'pilot-owner-a@test.example.com',
        displayName: 'TEST Pilot Owner A',
        passwordKey: 'ownerA',
      },
      {
        key: 'ownerB',
        email: 'pilot-owner-b@test.example.com',
        displayName: 'TEST Pilot Owner B',
        passwordKey: 'ownerB',
      },
      {
        key: 'staffA',
        email: 'pilot-staff-a@test.example.com',
        displayName: 'TEST Pilot Staff A',
        passwordKey: 'staff',
        shopRole: 'MANAGER',
      },
      {
        key: 'staffB',
        email: 'pilot-staff-b@test.example.com',
        displayName: 'TEST Pilot Staff B',
        passwordKey: 'staff',
        shopRole: 'MANAGER',
      },
    ],
    central: {
      brand: {
        name: 'TEST Pilot Brand',
        slug: 'test-pilot-brand',
        description: 'TEST brand for pilot journeys. Not a real brand.',
      },
      category: {
        name: 'TEST Pilot Serum',
        nameMy: 'TEST စီရမ်',
        slug: 'test-pilot-serum',
        description: 'TEST category for pilot journeys.',
      },
      product: {
        name: 'TEST Pilot Central Serum',
        nameMy: 'TEST Pilot စီရမ်',
        description:
          'TEST central-catalog product for pilot journeys. Not for sale.',
        descriptionMy: 'TEST ပစ္စည်းဖြစ်ပါသည်။ အမှန်တကယ် မရောင်းပါ။',
      },
      variant: {
        name: 'TEST 30ml',
        sku: 'TEST-PILOT-CENTRAL-30',
        attributes: { test: true, volume: '30ml' },
      },
      ingredient: {
        name: 'TEST Pilot Niacinamide',
        description: 'TEST ingredient for pilot journeys.',
      },
      imageUrl: 'https://example.com/test-pilot-central-serum.png',
    },
    shops: [
      {
        key: 'a',
        slug: 'pilot-a',
        name: 'TEST Pilot A',
        ownerKey: 'ownerA',
        staffKey: 'staffA',
        currencyCode: 'MMK',
        paymentInfo: {
          kbzpay: { name: 'TEST Pilot A', phone: '09000000001' },
          wavepay: { name: 'TEST Pilot A', phone: '09000000001' },
        },
        subscription: {
          planCode: 'pro',
          invoiceNumber: 'TEST-PILOT-A-SUB-001',
          invoiceStatus: 'paid',
          payment: {
            method: 'kbzpay',
            externalReference: 'TEST-PILOT-A-SUB-PAY-001',
          },
        },
        centralListing: { priceMinor: mmk(25000), stock: 20 },
        custom: {
          name: 'TEST Pilot A Custom Cleanser',
          description: 'TEST custom product for pilot-a. Not for sale.',
          category: 'cleanser',
          variantName: 'TEST 100ml',
          sku: 'TEST-PILOT-A-CLEANSER-100',
          priceMinor: mmk(18000),
          stock: 15,
          imageUrl: 'https://example.com/test-pilot-a-cleanser.png',
        },
        customers: [
          {
            key: 'primary',
            name: 'TEST Pilot A Customer',
            phone: '09000000101',
            email: 'pilot-a-customer@test.example.com',
            notes: 'TEST customer for pilot-a journeys.',
            address: {
              label: 'TEST Home',
              recipientName: 'TEST Pilot A Customer',
              phone: '09000000101',
              addressText: 'TEST No. 1, Pilot Road, Yangon',
            },
          },
          {
            key: 'secondary',
            name: 'TEST Pilot A Second Customer',
            phone: '09000000102',
            email: 'pilot-a-customer-2@test.example.com',
            notes: 'TEST second customer for pilot-a journeys.',
            address: null,
          },
        ],
        orders: [
          {
            key: 'codPending',
            orderNumber: 'TEST-PILOT-A-COD-001',
            customerKey: 'primary',
            variantKind: 'central',
            quantity: 2,
            status: 'confirmed',
            paymentStatus: 'cod_pending',
            paymentMethod: 'cod',
            slip: false,
            paymentRecord: null,
          },
          {
            key: 'codPaid',
            orderNumber: 'TEST-PILOT-A-COD-002',
            customerKey: 'secondary',
            variantKind: 'custom',
            quantity: 1,
            status: 'completed',
            paymentStatus: 'paid',
            paymentMethod: 'cod',
            slip: false,
            paymentRecord: {
              method: 'cash',
              externalReference: 'TEST-PILOT-A-PAY-001',
            },
          },
          {
            key: 'transferSlip',
            orderNumber: 'TEST-PILOT-A-KBZ-001',
            customerKey: 'primary',
            variantKind: 'central',
            quantity: 1,
            status: 'pending_verification',
            paymentStatus: 'pending_verification',
            paymentMethod: 'kbzpay',
            slip: true,
            paymentRecord: null,
          },
        ],
      },
      {
        key: 'b',
        slug: 'pilot-b',
        name: 'TEST Pilot B',
        ownerKey: 'ownerB',
        staffKey: 'staffB',
        currencyCode: 'MMK',
        paymentInfo: {
          kbzpay: { name: 'TEST Pilot B', phone: '09000000002' },
          wavepay: { name: 'TEST Pilot B', phone: '09000000002' },
        },
        subscription: {
          planCode: 'basic',
          invoiceNumber: 'TEST-PILOT-B-SUB-001',
          invoiceStatus: 'issued',
          payment: null,
        },
        centralListing: { priceMinor: mmk(26000), stock: 18 },
        custom: {
          name: 'TEST Pilot B Custom Cleanser',
          description: 'TEST custom product for pilot-b. Not for sale.',
          category: 'cleanser',
          variantName: 'TEST 100ml',
          sku: 'TEST-PILOT-B-CLEANSER-100',
          priceMinor: mmk(19000),
          stock: 12,
          imageUrl: 'https://example.com/test-pilot-b-cleanser.png',
        },
        customers: [
          {
            key: 'primary',
            name: 'TEST Pilot B Customer',
            phone: '09000000201',
            email: 'pilot-b-customer@test.example.com',
            notes: 'TEST customer for pilot-b journeys.',
            address: {
              label: 'TEST Home',
              recipientName: 'TEST Pilot B Customer',
              phone: '09000000201',
              addressText: 'TEST No. 2, Pilot Road, Yangon',
            },
          },
          {
            key: 'secondary',
            name: 'TEST Pilot B Second Customer',
            phone: '09000000202',
            email: 'pilot-b-customer-2@test.example.com',
            notes: 'TEST second customer for pilot-b journeys.',
            address: null,
          },
        ],
        orders: [
          {
            key: 'codPending',
            orderNumber: 'TEST-PILOT-B-COD-001',
            customerKey: 'primary',
            variantKind: 'central',
            quantity: 1,
            status: 'confirmed',
            paymentStatus: 'cod_pending',
            paymentMethod: 'cod',
            slip: false,
            paymentRecord: null,
          },
          {
            key: 'codPaid',
            orderNumber: 'TEST-PILOT-B-COD-002',
            customerKey: 'secondary',
            variantKind: 'custom',
            quantity: 1,
            status: 'completed',
            paymentStatus: 'paid',
            paymentMethod: 'cod',
            slip: false,
            paymentRecord: {
              method: 'cash',
              externalReference: 'TEST-PILOT-B-PAY-001',
            },
          },
          {
            key: 'transferSlip',
            orderNumber: 'TEST-PILOT-B-KBZ-001',
            customerKey: 'primary',
            variantKind: 'central',
            quantity: 1,
            status: 'pending_verification',
            paymentStatus: 'pending_verification',
            paymentMethod: 'kbzpay',
            slip: true,
            paymentRecord: null,
          },
        ],
      },
    ],
  };
}

function assertSlugsAllowed(slugs) {
  for (const slug of slugs ?? []) {
    const normalized = String(slug).trim().toLowerCase();
    if (FORBIDDEN_SHOP_SLUGS.includes(normalized)) {
      throw new Error(
        `Refusing to seed forbidden shop slug "${normalized}" ` +
          `(forbidden: ${FORBIDDEN_SHOP_SLUGS.join(', ')}).`,
      );
    }
  }
}

/**
 * Guard the apply target. Local hosts pass; every non-local host
 * (including the production Neon endpoint, pooled and direct)
 * requires iUnderstandStaging === true AND
 * env.PILOT_STAGING_BRANCH === 'staging'. Forbidden slugs refuse
 * unconditionally. Returns { host, isLocal, isProdEndpoint,
 * stagingAck } or throws with the reason.
 */
export function assertSafeTarget(databaseUrl, options = {}) {
  const slugs = options.slugs ?? planSeed().shops.map((s) => s.slug);
  assertSlugsAllowed(slugs);
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_MIGRATION_URL is required for --apply ' +
        '(in the environment or .env).',
    );
  }
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('Database URL is not a valid URL; refusing to seed.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error(
      `Database URL protocol "${url.protocol}" is not postgres; refusing to seed.`,
    );
  }
  const host = url.hostname.toLowerCase();
  const isLocal =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local');
  const isProdEndpoint =
    host === PROD_NEON_ENDPOINT ||
    host.startsWith(`${PROD_NEON_ENDPOINT}.`) ||
    host.startsWith(`${PROD_NEON_ENDPOINT}-pooler.`);
  const env = options.env ?? process.env;
  const stagingAck =
    options.iUnderstandStaging === true &&
    env?.PILOT_STAGING_BRANCH === 'staging';
  if (!isLocal && !stagingAck) {
    throw new Error(
      isProdEndpoint
        ? `Refusing to seed the production Neon endpoint ${host} ` +
            'without --i-understand-staging AND PILOT_STAGING_BRANCH=staging. ' +
            'Point DATABASE_MIGRATION_URL at the staging branch instead.'
        : `Refusing to seed non-local database host ${host} ` +
            'without --i-understand-staging AND PILOT_STAGING_BRANCH=staging.',
    );
  }
  return { host, isLocal, isProdEndpoint, stagingAck };
}

/**
 * Resolve + validate pilot passwords from { passwords } (friendly
 * keys admin/ownerA/ownerB/staff or env names) or { env }.
 * Throws listing env names only — never values — when a password
 * is missing or outside the 12-128 character policy.
 */
export function resolvePilotPasswords(options = {}) {
  const passwords = options.passwords ?? {};
  const env = options.env ?? {};
  const resolved = {};
  const problems = [];
  for (const [key, envName] of Object.entries(PILOT_PASSWORD_ENV)) {
    const value = passwords[key] ?? passwords[envName] ?? env[envName];
    if (typeof value !== 'string' || value.length === 0) {
      problems.push(`${envName} is missing`);
    } else if (
      value.length < PASSWORD_MIN_LENGTH ||
      value.length > PASSWORD_MAX_LENGTH
    ) {
      problems.push(
        `${envName} must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`,
      );
    } else {
      resolved[key] = value;
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Refusing to seed TEST pilot data: ${problems.join('; ')}.`,
    );
  }
  return resolved;
}

const REQUIRED_COLUMNS = {
  users: ['email', 'password_hash', 'email_verified_at'],
  shops: ['payment_info'],
  shop_products: ['is_published', 'category'],
  orders: ['payment_status', 'payment_method', 'payment_slip_url'],
  product_images: ['url', 'status'],
  platform_admins: ['mfa_enabled'],
};

/**
 * Seed via an injected query function. Validates passwords before
 * the first query. Returns ids + created/existing/updated counts.
 */
export async function seedWithQuery(query, options = {}) {
  if (typeof query !== 'function') {
    throw new Error('seedWithQuery requires a query(sql, params) function.');
  }
  const passwords = resolvePilotPasswords(options);
  const plan = options.plan ?? planSeed();
  assertSlugsAllowed(plan.shops.map((s) => s.slug));
  const now = options.now ? new Date(options.now) : new Date();
  if (Number.isNaN(now.getTime())) {
    throw new Error('seedWithQuery: options.now is not a valid date.');
  }
  const nowIso = now.toISOString();
  const counts = { created: {}, existing: {}, updated: {} };
  const bump = (bucket, kind) => {
    counts[bucket][kind] = (counts[bucket][kind] ?? 0) + 1;
  };
  const q = async (sql, params = []) => {
    const result = await query(sql, params);
    const rows = Array.isArray(result) ? result : result?.rows;
    if (!Array.isArray(rows)) {
      throw new Error('seedWithQuery: query must return rows[] or { rows }.');
    }
    return rows;
  };
  const one = async (sql, params = []) => (await q(sql, params))[0] ?? null;
  // text[] from a JSON string param: scalar params only, so the
  // same SQL works over the Neon HTTPS endpoint and PGlite.
  const textArray = (values) => JSON.stringify(values ?? []);
  const TEXT_ARRAY_SQL = (placeholder) =>
    `ARRAY(SELECT jsonb_array_elements_text(${placeholder}::jsonb))`;

  // -- prerequisites: current migrations + reference data --------
  const tables = Object.keys(REQUIRED_COLUMNS);
  const columns = await q(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN (${tables.map((t) => `'${t}'`).join(', ')})`,
  );
  const present = new Set(columns.map((r) => `${r.table_name}.${r.column_name}`));
  const missing = [];
  for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
    for (const col of cols) {
      if (!present.has(`${table}.${col}`)) missing.push(`${table}.${col}`);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Refusing to seed: schema is missing ${missing.join(', ')}. ` +
        'Apply all migrations to the staging branch first.',
    );
  }
  const currency = await one(
    `SELECT code FROM currencies WHERE code = 'MMK'`,
  );
  if (!currency) {
    throw new Error('Refusing to seed: MMK currency row missing (migrations?).');
  }

  // -- users ------------------------------------------------------
  async function ensureUser(spec) {
    const password = passwords[spec.passwordKey];
    const existing = await one(
      `SELECT id, password_hash FROM users WHERE lower(email) = $1`,
      [spec.email],
    );
    if (existing) {
      bump('existing', 'users');
      const passwordMatches =
        existing.password_hash &&
        (await verifyPassword(password, existing.password_hash));
      if (passwordMatches) {
        await q(
          `UPDATE users
              SET display_name = $2, status = 'active',
                  email_verified_at = COALESCE(email_verified_at, $3),
                  updated_at = now()
            WHERE id = $1`,
          [existing.id, spec.displayName, nowIso],
        );
      } else {
        bump('updated', 'userPasswords');
        await q(
          `UPDATE users
              SET display_name = $2, status = 'active',
                  email_verified_at = COALESCE(email_verified_at, $3),
                  password_hash = $4, password_changed_at = $3,
                  updated_at = now()
            WHERE id = $1`,
          [existing.id, spec.displayName, nowIso, await hashPassword(password)],
        );
      }
      return existing.id;
    }
    bump('created', 'users');
    const row = await one(
      `INSERT INTO users
         (display_name, email, email_verified_at, password_hash,
          password_changed_at, status)
       VALUES ($1, $2, $3, $4, $3, 'active')
       RETURNING id`,
      [spec.displayName, spec.email, nowIso, await hashPassword(password)],
    );
    return row.id;
  }

  const userIds = {};
  for (const spec of plan.users) {
    userIds[spec.key] = await ensureUser(spec);
  }

  // -- platform admin ---------------------------------------------
  const adminSpec = plan.users.find((u) => u.platformRole);
  {
    const existing = await one(
      `SELECT id, role, status FROM platform_admins
        WHERE user_id = $1
        ORDER BY (status = 'active') DESC, created_at DESC
        LIMIT 1`,
      [userIds[adminSpec.key]],
    );
    if (existing) {
      bump('existing', 'platformAdmins');
      if (existing.role !== adminSpec.platformRole || existing.status !== 'active') {
        bump('updated', 'platformAdmins');
        await q(
          `UPDATE platform_admins SET role = $2, status = 'active' WHERE id = $1`,
          [existing.id, adminSpec.platformRole],
        );
      }
    } else {
      bump('created', 'platformAdmins');
      await q(
        `INSERT INTO platform_admins (user_id, role, status, created_by_user_id)
         VALUES ($1, $2, 'active', $1)`,
        [userIds[adminSpec.key], adminSpec.platformRole],
      );
    }
  }

  // -- central catalog ---------------------------------------------
  async function ensureBrand(spec) {
    const existing = await one(`SELECT id FROM brands WHERE slug = $1`, [spec.slug]);
    if (existing) {
      bump('existing', 'brands');
      await q(
        `UPDATE brands SET name = $2, description = $3, status = 'active',
                updated_at = now()
          WHERE id = $1`,
        [existing.id, spec.name, spec.description],
      );
      return existing.id;
    }
    bump('created', 'brands');
    const row = await one(
      `INSERT INTO brands (name, slug, description, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [spec.name, spec.slug, spec.description],
    );
    return row.id;
  }

  async function ensureCategory(spec) {
    const existing = await one(
      `SELECT id FROM categories WHERE slug = $1 AND parent_id IS NULL`,
      [spec.slug],
    );
    if (existing) {
      bump('existing', 'categories');
      await q(
        `UPDATE categories
            SET name = $2, name_my = $3, description = $4,
                status = 'active', updated_at = now()
          WHERE id = $1`,
        [existing.id, spec.name, spec.nameMy, spec.description],
      );
      return existing.id;
    }
    bump('created', 'categories');
    const row = await one(
      `INSERT INTO categories (name, name_my, slug, description, status)
       VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [spec.name, spec.nameMy, spec.slug, spec.description],
    );
    return row.id;
  }

  const brandId = await ensureBrand(plan.central.brand);
  const categoryId = await ensureCategory(plan.central.category);

  let centralProductId;
  {
    const bySku = await one(
      `SELECT product_id FROM product_variants WHERE sku = $1`,
      [plan.central.variant.sku],
    );
    const existing = bySku
      ? await one(`SELECT id, name FROM products WHERE id = $1`, [bySku.product_id])
      : await one(`SELECT id, name FROM products WHERE name = $1`, [
          plan.central.product.name,
        ]);
    if (existing && existing.name !== plan.central.product.name) {
      throw new Error(
        `Refusing to seed: central SKU ${plan.central.variant.sku} ` +
          `already belongs to a different product ("${existing.name}").`,
      );
    }
    if (existing) {
      bump('existing', 'centralProducts');
      centralProductId = existing.id;
      await q(
        `UPDATE products
            SET category_id = $2, brand_id = $3, name_my = $4,
                description = $5, description_my = $6,
                status = 'active', updated_at = now()
          WHERE id = $1`,
        [
          centralProductId,
          categoryId,
          brandId,
          plan.central.product.nameMy,
          plan.central.product.description,
          plan.central.product.descriptionMy,
        ],
      );
    } else {
      bump('created', 'centralProducts');
      const row = await one(
        `INSERT INTO products
           (category_id, brand_id, name, name_my, description,
            description_my, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'active')
         RETURNING id`,
        [
          categoryId,
          brandId,
          plan.central.product.name,
          plan.central.product.nameMy,
          plan.central.product.description,
          plan.central.product.descriptionMy,
        ],
      );
      centralProductId = row.id;
    }
  }

  let centralVariantId;
  {
    const existing = await one(
      `SELECT id, product_id FROM product_variants WHERE sku = $1`,
      [plan.central.variant.sku],
    );
    if (existing && existing.product_id !== centralProductId) {
      throw new Error(
        `Refusing to seed: central SKU ${plan.central.variant.sku} ` +
          'already belongs to a different product.',
      );
    }
    if (existing) {
      bump('existing', 'centralVariants');
      centralVariantId = existing.id;
      await q(
        `UPDATE product_variants
            SET name = $2, attributes = $3::jsonb, status = 'active',
                updated_at = now()
          WHERE id = $1`,
        [
          centralVariantId,
          plan.central.variant.name,
          JSON.stringify(plan.central.variant.attributes),
        ],
      );
    } else {
      bump('created', 'centralVariants');
      const row = await one(
        `INSERT INTO product_variants (product_id, sku, name, attributes, status)
         VALUES ($1, $2, $3, $4::jsonb, 'active') RETURNING id`,
        [
          centralProductId,
          plan.central.variant.sku,
          plan.central.variant.name,
          JSON.stringify(plan.central.variant.attributes),
        ],
      );
      centralVariantId = row.id;
    }
  }

  let ingredientId;
  {
    const existing = await one(
      `SELECT id FROM ingredients WHERE name = $1`,
      [plan.central.ingredient.name],
    );
    if (existing) {
      bump('existing', 'ingredients');
      ingredientId = existing.id;
      await q(
        `UPDATE ingredients SET description = $2, status = 'active',
                updated_at = now()
          WHERE id = $1`,
        [ingredientId, plan.central.ingredient.description],
      );
    } else {
      bump('created', 'ingredients');
      const row = await one(
        `INSERT INTO ingredients (name, description, status)
         VALUES ($1, $2, 'active') RETURNING id`,
        [plan.central.ingredient.name, plan.central.ingredient.description],
      );
      ingredientId = row.id;
    }
    const link = await one(
      `SELECT product_id FROM product_ingredients
        WHERE product_id = $1 AND ingredient_id = $2`,
      [centralProductId, ingredientId],
    );
    if (link) {
      bump('existing', 'productIngredients');
    } else {
      bump('created', 'productIngredients');
      await q(
        `INSERT INTO product_ingredients
           (product_id, ingredient_id, display_order, notes)
         VALUES ($1, $2, 0, 'TEST pilot seed')`,
        [centralProductId, ingredientId],
      );
    }
    const image = await one(
      `SELECT id FROM product_images WHERE product_id = $1 AND url = $2`,
      [centralProductId, plan.central.imageUrl],
    );
    if (image) {
      bump('existing', 'centralImages');
    } else {
      bump('created', 'centralImages');
      await q(
        `INSERT INTO product_images
           (product_id, url, alt_text, is_primary, status)
         VALUES ($1, $2, $3, true, 'published')`,
        [centralProductId, plan.central.imageUrl, plan.central.product.name],
      );
    }
  }

  // -- per-shop helpers ---------------------------------------------
  async function ensureMember(shopId, userId, role) {
    const existing = await one(
      `SELECT id, role, status FROM shop_members
        WHERE shop_id = $1 AND user_id = $2`,
      [shopId, userId],
    );
    if (existing) {
      bump('existing', 'shopMembers');
      if (existing.role !== role || existing.status !== 'active') {
        bump('updated', 'shopMembers');
        await q(
          `UPDATE shop_members
              SET role = $3, status = 'active',
                  joined_at = COALESCE(joined_at, $4)
            WHERE shop_id = $1 AND user_id = $2`,
          [shopId, userId, role, nowIso],
        );
      }
      return;
    }
    bump('created', 'shopMembers');
    await q(
      `INSERT INTO shop_members (shop_id, user_id, role, status, joined_at)
       VALUES ($1, $2, $3, 'active', $4)`,
      [shopId, userId, role, nowIso],
    );
  }

  async function ensureSubscription(shop, shopId, ownerId) {
    const spec = shop.subscription;
    const planRow = await one(
      `SELECT id, code, price_minor::bigint AS price_minor, currency_code
         FROM subscription_plans WHERE code = $1`,
      [spec.planCode],
    );
    if (!planRow) {
      throw new Error(
        `Refusing to seed: subscription plan "${spec.planCode}" missing (migrations?).`,
      );
    }
    const amountMinor = Number(planRow.price_minor);
    const periodEnd = new Date(now.getTime() + 30 * DAY_MS).toISOString();
    let subscription = await one(
      `SELECT id, plan_id, status, current_period_end FROM subscriptions
        WHERE shop_id = $1 AND status IN ('trialing', 'active', 'past_due')
        ORDER BY created_at DESC LIMIT 1`,
      [shopId],
    );
    if (subscription) {
      bump('existing', 'subscriptions');
      const expired = new Date(subscription.current_period_end) <= now;
      if (
        subscription.plan_id !== planRow.id ||
        subscription.status !== 'active' ||
        expired
      ) {
        bump('updated', 'subscriptions');
        await q(
          `UPDATE subscriptions
              SET plan_id = $2, status = 'active',
                  current_period_start = $3, current_period_end = $4,
                  cancelled_at = NULL, updated_at = now()
            WHERE id = $1`,
          [subscription.id, planRow.id, nowIso, periodEnd],
        );
      }
    } else {
      bump('created', 'subscriptions');
      subscription = await one(
        `INSERT INTO subscriptions
           (shop_id, plan_id, status, started_at,
            current_period_start, current_period_end)
         VALUES ($1, $2, 'active', $3, $3, $4)
         RETURNING id`,
        [shopId, planRow.id, nowIso, periodEnd],
      );
    }

    const dueAt = new Date(now.getTime() + 7 * DAY_MS).toISOString();
    const paidAt = spec.invoiceStatus === 'paid' ? nowIso : null;
    let invoice = await one(
      `SELECT id FROM subscription_invoices
        WHERE shop_id = $1 AND invoice_number = $2`,
      [shopId, spec.invoiceNumber],
    );
    if (invoice) {
      bump('existing', 'subscriptionInvoices');
      await q(
        `UPDATE subscription_invoices
            SET subscription_id = $2, amount_minor = $3,
                currency_code = $4, status = $5,
                paid_at = COALESCE(paid_at, $6), updated_at = now()
          WHERE id = $1`,
        [
          invoice.id,
          subscription.id,
          amountMinor,
          planRow.currency_code,
          spec.invoiceStatus,
          paidAt,
        ],
      );
    } else {
      bump('created', 'subscriptionInvoices');
      invoice = await one(
        `INSERT INTO subscription_invoices
           (shop_id, subscription_id, invoice_number, amount_minor,
            currency_code, status, issued_at, due_at, paid_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          shopId,
          subscription.id,
          spec.invoiceNumber,
          amountMinor,
          planRow.currency_code,
          spec.invoiceStatus,
          nowIso,
          dueAt,
          paidAt,
        ],
      );
    }

    let paymentId = null;
    if (spec.payment) {
      const existing = await one(
        `SELECT id FROM subscription_payments
          WHERE shop_id = $1 AND external_reference = $2`,
        [shopId, spec.payment.externalReference],
      );
      if (existing) {
        bump('existing', 'subscriptionPayments');
        paymentId = existing.id;
      } else {
        bump('created', 'subscriptionPayments');
        const row = await one(
          `INSERT INTO subscription_payments
             (shop_id, subscription_invoice_id, amount_minor,
              currency_code, payment_method, external_reference,
              recorded_by_user_id, recorded_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            shopId,
            invoice.id,
            amountMinor,
            planRow.currency_code,
            spec.payment.method,
            spec.payment.externalReference,
            ownerId,
            nowIso,
          ],
        );
        paymentId = row.id;
      }
    }
    return {
      id: subscription.id,
      planCode: spec.planCode,
      invoiceId: invoice.id,
      invoiceNumber: spec.invoiceNumber,
      paymentId,
    };
  }

  async function ensurePrice(shop, shopId, variantId, amountMinor, ownerId) {
    const existing = await one(
      `SELECT id, amount_minor::bigint AS amount_minor FROM product_prices
        WHERE shop_id = $1 AND shop_product_variant_id = $2`,
      [shopId, variantId],
    );
    if (existing && Number(existing.amount_minor) === amountMinor) {
      bump('existing', 'prices');
      return;
    }
    if (existing) {
      bump('updated', 'prices');
      await q(
        `UPDATE product_prices
            SET amount_minor = $3, currency_code = $4, updated_at = now()
          WHERE shop_id = $1 AND shop_product_variant_id = $2`,
        [shopId, variantId, amountMinor, shop.currencyCode],
      );
    } else {
      bump('created', 'prices');
      await q(
        `INSERT INTO product_prices
           (shop_id, shop_product_variant_id, amount_minor,
            currency_code, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [shopId, variantId, amountMinor, shop.currencyCode, ownerId],
      );
    }
    bump('created', 'priceHistory');
    await q(
      `INSERT INTO price_history
         (shop_id, shop_product_variant_id, old_amount_minor,
          new_amount_minor, currency_code, changed_by_user_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6, 'TEST pilot seed')`,
      [
        shopId,
        variantId,
        existing ? Number(existing.amount_minor) : null,
        amountMinor,
        shop.currencyCode,
        ownerId,
      ],
    );
  }

  async function ensureListing(shop, shopId, ownerId, kind) {
    const isCentral = kind === 'central';
    const spec = isCentral ? shop.centralListing : shop.custom;
    let listing = isCentral
      ? await one(
          `SELECT id FROM shop_products
            WHERE shop_id = $1 AND central_product_id = $2`,
          [shopId, centralProductId],
        )
      : await one(
          `SELECT id FROM shop_products
            WHERE shop_id = $1 AND custom_name = $2
            ORDER BY created_at LIMIT 1`,
          [shopId, spec.name],
        );
    const meta = {
      category: isCentral ? 'serum' : spec.category,
      imageUrl: isCentral ? null : spec.imageUrl,
      skinTypes: ['normal', 'combination'],
      targetConcerns: ['TEST pilot journey'],
      keyIngredients: ['TEST pilot ingredient'],
      howToUse: 'TEST only: use for pilot journey checks.',
      avoidWarnings: 'TEST product. Not for real use.',
    };
    if (listing) {
      bump('existing', 'shopProducts');
      await q(
        `UPDATE shop_products
            SET status = 'active', is_published = true, category = $3,
                image_url = $4, skin_types = ${TEXT_ARRAY_SQL('$5')},
                target_concerns = ${TEXT_ARRAY_SQL('$6')},
                key_ingredients = ${TEXT_ARRAY_SQL('$7')},
                how_to_use = $8, avoid_warnings = $9,
                custom_description = CASE WHEN central_product_id IS NULL
                                          THEN $10 ELSE custom_description END,
                updated_at = now()
          WHERE shop_id = $1 AND id = $2`,
        [
          shopId,
          listing.id,
          meta.category,
          meta.imageUrl,
          textArray(meta.skinTypes),
          textArray(meta.targetConcerns),
          textArray(meta.keyIngredients),
          meta.howToUse,
          meta.avoidWarnings,
          isCentral ? null : spec.description,
        ],
      );
    } else {
      bump('created', 'shopProducts');
      listing = await one(
        `INSERT INTO shop_products
           (shop_id, central_product_id, custom_name, custom_description,
            status, is_published, category, image_url, skin_types,
            target_concerns, key_ingredients, how_to_use,
            avoid_warnings, created_by_user_id)
         VALUES ($1, $2, $3, $4, 'active', true, $5, $6,
                 ${TEXT_ARRAY_SQL('$7')}, ${TEXT_ARRAY_SQL('$8')},
                 ${TEXT_ARRAY_SQL('$9')}, $10, $11, $12)
         RETURNING id`,
        [
          shopId,
          isCentral ? centralProductId : null,
          isCentral ? null : spec.name,
          isCentral ? null : spec.description,
          meta.category,
          meta.imageUrl,
          textArray(meta.skinTypes),
          textArray(meta.targetConcerns),
          textArray(meta.keyIngredients),
          meta.howToUse,
          meta.avoidWarnings,
          ownerId,
        ],
      );
    }

    let variant = isCentral
      ? await one(
          `SELECT id, shop_product_id FROM shop_product_variants
            WHERE shop_id = $1 AND central_variant_id = $2`,
          [shopId, centralVariantId],
        )
      : await one(
          `SELECT id, shop_product_id FROM shop_product_variants
            WHERE shop_id = $1 AND sku = $2`,
          [shopId, spec.sku],
        );
    if (variant && variant.shop_product_id !== listing.id) {
      throw new Error(
        `Refusing to seed: variant for ${shop.slug} ${kind} listing ` +
          'already belongs to a different shop product.',
      );
    }
    if (variant) {
      bump('existing', 'shopVariants');
      await q(
        `UPDATE shop_product_variants
            SET status = 'active', sku = $3,
                attributes_override = $4::jsonb, updated_at = now()
          WHERE shop_id = $1 AND id = $2`,
        [
          shopId,
          variant.id,
          isCentral ? null : spec.sku,
          JSON.stringify({ test: true }),
        ],
      );
    } else {
      bump('created', 'shopVariants');
      variant = await one(
        `INSERT INTO shop_product_variants
           (shop_id, shop_product_id, central_variant_id,
            custom_variant_name, sku, attributes_override, status)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'active')
         RETURNING id`,
        [
          shopId,
          listing.id,
          isCentral ? centralVariantId : null,
          isCentral ? null : spec.variantName,
          isCentral ? null : spec.sku,
          JSON.stringify({ test: true }),
        ],
      );
    }

    await ensurePrice(shop, shopId, variant.id, spec.priceMinor, ownerId);
    return {
      shopProductId: listing.id,
      shopVariantId: variant.id,
      priceMinor: spec.priceMinor,
      stock: spec.stock,
      name: isCentral ? plan.central.product.name : spec.name,
      variantName: isCentral ? plan.central.variant.name : spec.variantName,
      sku: isCentral ? plan.central.variant.sku : spec.sku,
    };
  }

  async function ensureCustomer(shop, shopId, spec) {
    let customer = await one(
      `SELECT id FROM customers WHERE shop_id = $1 AND phone = $2
        ORDER BY created_at LIMIT 1`,
      [shopId, spec.phone],
    );
    if (customer) {
      bump('existing', 'customers');
      await q(
        `UPDATE customers
            SET name = $3, email = $4, notes = $5, status = 'active',
                updated_at = now()
          WHERE shop_id = $1 AND id = $2`,
        [shopId, customer.id, spec.name, spec.email, spec.notes],
      );
    } else {
      bump('created', 'customers');
      customer = await one(
        `INSERT INTO customers (shop_id, name, phone, email, notes, status)
         VALUES ($1, $2, $3, $4, $5, 'active') RETURNING id`,
        [shopId, spec.name, spec.phone, spec.email, spec.notes],
      );
    }
    if (spec.address) {
      // One default per customer: clear others in this TEST shop
      // customer before asserting the seeded default.
      await q(
        `UPDATE customer_addresses SET is_default = false, updated_at = now()
          WHERE shop_id = $1 AND customer_id = $2 AND label <> $3`,
        [shopId, customer.id, spec.address.label],
      );
      const address = await one(
        `SELECT id FROM customer_addresses
          WHERE shop_id = $1 AND customer_id = $2 AND label = $3
          ORDER BY created_at LIMIT 1`,
        [shopId, customer.id, spec.address.label],
      );
      if (address) {
        bump('existing', 'customerAddresses');
        await q(
          `UPDATE customer_addresses
              SET recipient_name = $3, phone = $4, address_text = $5,
                  is_default = true, updated_at = now()
            WHERE shop_id = $1 AND id = $2`,
          [
            shopId,
            address.id,
            spec.address.recipientName,
            spec.address.phone,
            spec.address.addressText,
          ],
        );
      } else {
        bump('created', 'customerAddresses');
        await q(
          `INSERT INTO customer_addresses
             (shop_id, customer_id, label, recipient_name, phone,
              address_text, is_default)
           VALUES ($1, $2, $3, $4, $5, $6, true)`,
          [
            shopId,
            customer.id,
            spec.address.label,
            spec.address.recipientName,
            spec.address.phone,
            spec.address.addressText,
          ],
        );
      }
    }
    return customer.id;
  }

  async function ensureOrder(shop, shopId, ownerId, spec, customer, listing) {
    const totalMinor = listing.priceMinor * spec.quantity;
    let order = await one(
      `SELECT id FROM orders WHERE shop_id = $1 AND order_number = $2`,
      [shopId, spec.orderNumber],
    );
    if (order) {
      // Leave pilot activity on the order untouched; only repair a
      // missing slip / reservation on the seeded transfer order.
      bump('existing', 'orders');
      if (spec.slip) {
        await q(
          `UPDATE orders
              SET payment_slip_url = COALESCE(payment_slip_url, $3),
                  reserved_until = COALESCE(reserved_until, $4)
            WHERE shop_id = $1 AND id = $2`,
          [
            shopId,
            order.id,
            TEST_SLIP_DATA_URL,
            new Date(now.getTime() + 2 * DAY_MS).toISOString(),
          ],
        );
      }
    } else {
      bump('created', 'orders');
      const reservedUntil =
        spec.status === 'completed'
          ? null
          : new Date(
              now.getTime() + (spec.paymentMethod === 'cod' ? 7 : 2) * DAY_MS,
            ).toISOString();
      order = await one(
        `INSERT INTO orders
           (shop_id, order_number, customer_id, status, payment_status,
            currency_code, subtotal_minor, discount_minor, total_minor,
            notes, customer_name, customer_phone, shipping_address,
            customer_note, payment_method, payment_slip_url,
            reserved_until, confirmed_at, completed_at,
            created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $7,
                 'TEST pilot seed order. Not a real order.',
                 $8, $9, $10, 'TEST pilot seed', $11, $12, $13,
                 CASE WHEN $4 IN ('confirmed', 'completed')
                      THEN $14::timestamptz ELSE NULL END,
                 CASE WHEN $4 = 'completed'
                      THEN $14::timestamptz ELSE NULL END,
                 NULL)
         RETURNING id`,
        [
          shopId,
          spec.orderNumber,
          customer.id,
          spec.status,
          spec.paymentStatus,
          shop.currencyCode,
          totalMinor,
          customer.spec.name,
          customer.spec.phone,
          customer.spec.address?.addressText ??
            `TEST address for ${shop.slug}`,
          spec.paymentMethod,
          spec.slip ? TEST_SLIP_DATA_URL : null,
          reservedUntil,
          nowIso,
        ],
      );
    }

    const item = await one(
      `SELECT id FROM order_items
        WHERE shop_id = $1 AND order_id = $2
          AND shop_product_variant_id = $3`,
      [shopId, order.id, listing.shopVariantId],
    );
    if (item) {
      bump('existing', 'orderItems');
    } else {
      bump('created', 'orderItems');
      await q(
        `INSERT INTO order_items
           (shop_id, order_id, shop_product_variant_id,
            product_name_snapshot, variant_name_snapshot, sku_snapshot,
            quantity, unit_price_minor, discount_minor, line_total_minor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9)`,
        [
          shopId,
          order.id,
          listing.shopVariantId,
          listing.name,
          listing.variantName,
          listing.sku,
          spec.quantity,
          listing.priceMinor,
          totalMinor,
        ],
      );
    }

    const historySteps =
      spec.status === 'completed'
        ? [
            [null, 'confirmed'],
            ['confirmed', 'completed'],
          ]
        : [[null, spec.status]];
    for (const [fromStatus, toStatus] of historySteps) {
      const reason = `TEST pilot seed: ${spec.orderNumber} -> ${toStatus}`;
      const history = await one(
        `SELECT id FROM order_status_history
          WHERE shop_id = $1 AND order_id = $2 AND reason = $3`,
        [shopId, order.id, reason],
      );
      if (history) {
        bump('existing', 'orderHistory');
      } else {
        bump('created', 'orderHistory');
        await q(
          `INSERT INTO order_status_history
             (shop_id, order_id, from_status, to_status,
              changed_by_user_id, reason)
           VALUES ($1, $2, $3, $4, NULL, $5)`,
          [shopId, order.id, fromStatus, toStatus, reason],
        );
      }
    }

    let paymentId = null;
    if (spec.paymentRecord) {
      const payment = await one(
        `SELECT id FROM payments
          WHERE shop_id = $1 AND external_reference = $2`,
        [shopId, spec.paymentRecord.externalReference],
      );
      if (payment) {
        bump('existing', 'payments');
        paymentId = payment.id;
      } else {
        bump('created', 'payments');
        const row = await one(
          `INSERT INTO payments
             (shop_id, payment_method, amount_minor, currency_code,
              external_reference, status, notes, recorded_by_user_id,
              recorded_at)
           VALUES ($1, $2, $3, $4, $5, 'recorded',
                   'TEST pilot seed payment. Not real money.', $6, $7)
           RETURNING id`,
          [
            shopId,
            spec.paymentRecord.method,
            totalMinor,
            shop.currencyCode,
            spec.paymentRecord.externalReference,
            ownerId,
            nowIso,
          ],
        );
        paymentId = row.id;
      }
      const allocation = await one(
        `SELECT id FROM payment_allocations
          WHERE shop_id = $1 AND payment_id = $2 AND order_id = $3`,
        [shopId, paymentId, order.id],
      );
      if (allocation) {
        bump('existing', 'paymentAllocations');
      } else {
        bump('created', 'paymentAllocations');
        await q(
          `INSERT INTO payment_allocations
             (shop_id, payment_id, order_id, amount_minor)
           VALUES ($1, $2, $3, $4)`,
          [shopId, paymentId, order.id, totalMinor],
        );
      }
    }
    return { id: order.id, orderNumber: spec.orderNumber, totalMinor, paymentId };
  }

  async function ensureInventory(shop, shopId, kind, listing, orders) {
    const sold = orders
      .filter((o) => o.spec.variantKind === kind)
      .reduce((sum, o) => sum + o.spec.quantity, 0);
    const movements = [
      {
        type: 'opening',
        delta: listing.stock + sold,
        reason: `TEST pilot seed opening: ${shop.slug} ${kind}`,
        referenceId: null,
      },
      ...orders
        .filter((o) => o.spec.variantKind === kind)
        .map((o) => ({
          type: 'sale',
          delta: -o.spec.quantity,
          reason: `TEST pilot seed sale: ${o.spec.orderNumber}`,
          referenceId: o.result.id,
        })),
    ];
    for (const movement of movements) {
      const existing = await one(
        `SELECT id FROM inventory_movements
          WHERE shop_id = $1 AND shop_product_variant_id = $2 AND reason = $3`,
        [shopId, listing.shopVariantId, movement.reason],
      );
      if (existing) {
        bump('existing', 'inventoryMovements');
      } else {
        bump('created', 'inventoryMovements');
        await q(
          `INSERT INTO inventory_movements
             (shop_id, shop_product_variant_id, movement_type,
              quantity_delta, reason, reference_type, reference_id,
              created_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)`,
          [
            shopId,
            listing.shopVariantId,
            movement.type,
            movement.delta,
            movement.reason,
            movement.referenceId ? 'order' : 'test_pilot_seed',
            movement.referenceId,
          ],
        );
      }
    }
    const balance = await one(
      `SELECT id FROM inventory_balances
        WHERE shop_id = $1 AND shop_product_variant_id = $2`,
      [shopId, listing.shopVariantId],
    );
    if (balance) {
      // Never reset pilot stock on re-seed.
      bump('existing', 'inventoryBalances');
    } else {
      bump('created', 'inventoryBalances');
      await q(
        `INSERT INTO inventory_balances
           (shop_id, shop_product_variant_id, quantity_on_hand)
         VALUES ($1, $2, $3)`,
        [shopId, listing.shopVariantId, listing.stock],
      );
    }
  }

  // -- shops ---------------------------------------------------------
  const shops = {};
  for (const shop of plan.shops) {
    const ownerId = userIds[shop.ownerKey];
    const staffId = userIds[shop.staffKey];
    let shopRow = await one(
      `SELECT id, name, created_by_user_id FROM shops WHERE slug = $1`,
      [shop.slug],
    );
    if (shopRow) {
      if (
        !shopRow.name.startsWith('TEST ') ||
        shopRow.created_by_user_id !== ownerId
      ) {
        throw new Error(
          `Refusing to seed: shop slug "${shop.slug}" already exists ` +
            'and is not the planned TEST pilot shop for the planned owner.',
        );
      }
      const activeOwner = await one(
        `SELECT user_id FROM shop_members
          WHERE shop_id = $1 AND role = 'OWNER' AND status = 'active'`,
        [shopRow.id],
      );
      if (activeOwner && activeOwner.user_id !== ownerId) {
        throw new Error(
          `Refusing to seed: shop "${shop.slug}" has a different active owner.`,
        );
      }
      bump('existing', 'shops');
      await q(
        `UPDATE shops
            SET name = $2, currency_code = $3, status = 'active',
                payment_info = $4::jsonb, updated_at = now()
          WHERE id = $1`,
        [shopRow.id, shop.name, shop.currencyCode, JSON.stringify(shop.paymentInfo)],
      );
    } else {
      bump('created', 'shops');
      shopRow = await one(
        `INSERT INTO shops
           (name, slug, currency_code, status, payment_info,
            created_by_user_id)
         VALUES ($1, $2, $3, 'active', $4::jsonb, $5)
         RETURNING id`,
        [
          shop.name,
          shop.slug,
          shop.currencyCode,
          JSON.stringify(shop.paymentInfo),
          ownerId,
        ],
      );
    }
    const shopId = shopRow.id;

    await ensureMember(shopId, ownerId, 'OWNER');
    await ensureMember(shopId, staffId, 'MANAGER');

    const settings = await one(
      `SELECT id FROM shop_settings WHERE shop_id = $1`,
      [shopId],
    );
    if (settings) {
      bump('existing', 'shopSettings');
    } else {
      bump('created', 'shopSettings');
      await q(
        `INSERT INTO shop_settings (shop_id, settings, updated_by_user_id)
         VALUES ($1, $2::jsonb, $3)`,
        [shopId, JSON.stringify({ testPilotSeed: true }), ownerId],
      );
    }
    const aiSettings = await one(
      `SELECT shop_id FROM shop_ai_settings WHERE shop_id = $1`,
      [shopId],
    );
    if (aiSettings) {
      bump('existing', 'shopAiSettings');
    } else {
      bump('created', 'shopAiSettings');
      await q(
        `INSERT INTO shop_ai_settings (shop_id, enabled, updated_by_user_id)
         VALUES ($1, false, $2)`,
        [shopId, ownerId],
      );
    }

    const subscription = await ensureSubscription(shop, shopId, ownerId);
    const listings = {
      central: await ensureListing(shop, shopId, ownerId, 'central'),
      custom: await ensureListing(shop, shopId, ownerId, 'custom'),
    };
    const customers = {};
    for (const spec of shop.customers) {
      customers[spec.key] = {
        id: await ensureCustomer(shop, shopId, spec),
        spec,
      };
    }
    const orderResults = [];
    const orders = {};
    const payments = {};
    for (const spec of shop.orders) {
      const result = await ensureOrder(
        shop,
        shopId,
        ownerId,
        spec,
        customers[spec.customerKey],
        listings[spec.variantKind],
      );
      orderResults.push({ spec, result });
      orders[spec.key] = result.id;
      if (result.paymentId) payments[spec.key] = result.paymentId;
    }
    await ensureInventory(shop, shopId, 'central', listings.central, orderResults);
    await ensureInventory(shop, shopId, 'custom', listings.custom, orderResults);

    const auditRequestId = `TEST-pilot-seed-v1:${shop.slug}`;
    const audit = await one(
      `SELECT id FROM audit_logs WHERE request_id = $1`,
      [auditRequestId],
    );
    if (audit) {
      bump('existing', 'auditLogs');
    } else {
      bump('created', 'auditLogs');
      await q(
        `INSERT INTO audit_logs
           (shop_id, actor_user_id, action, entity_type, entity_id,
            after_data, request_id)
         VALUES ($1, $2, 'test.pilot_seed', 'shop', $1, $3::jsonb, $4)`,
        [
          shopId,
          ownerId,
          JSON.stringify({ marker: 'TEST', slug: shop.slug }),
          auditRequestId,
        ],
      );
    }

    shops[shop.key] = {
      id: shopId,
      slug: shop.slug,
      name: shop.name,
      ownerId,
      staffId,
      subscription,
      listings,
      customers: Object.fromEntries(
        Object.entries(customers).map(([key, value]) => [key, value.id]),
      ),
      orders,
      payments,
    };
  }

  return {
    users: Object.fromEntries(
      plan.users.map((spec) => [
        spec.key,
        { id: userIds[spec.key], email: spec.email, displayName: spec.displayName },
      ]),
    ),
    central: {
      brandId,
      categoryId,
      productId: centralProductId,
      variantId: centralVariantId,
      ingredientId,
      sku: plan.central.variant.sku,
    },
    shops,
    counts,
  };
}

// -- CLI ------------------------------------------------------------

function loadEnvFile() {
  // .env fallback for connection settings only (like
  // seed-central-from-shop.js). Pilot passwords deliberately come
  // from the process environment, never from a file.
  const env = { ...process.env };
  const fileKeys = new Set([
    'DATABASE_MIGRATION_URL',
    'DATABASE_URL',
    'PILOT_STAGING_BRANCH',
  ]);
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const i = line.indexOf('=');
      if (i <= 0) continue;
      const key = line.slice(0, i).trim();
      if (fileKeys.has(key) && !env[key]) {
        env[key] = line.slice(i + 1).trim();
      }
    }
  }
  return env;
}

/**
 * Neon HTTPS SQL transport. Each seed statement is sent as a
 * two-query batch (one transaction on one connection): first
 * set the transaction-local platform RLS context, then run the
 * statement. Batch responses are { results: [{ rows }, ...] }.
 */
export function createNeonQuery(databaseUrl, host, fetchImpl = fetch) {
  return async (sql, params = []) => {
    const res = await fetchImpl(`https://${host}/sql`, {
      method: 'POST',
      headers: {
        'Neon-Connection-String': databaseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        queries: [
          {
            query: "SELECT set_config('app.is_platform_admin', 'true', true)",
            params: [],
          },
          { query: sql, params },
        ],
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.message) {
      throw new Error(
        `Neon SQL request failed (${res.status}): ${json.message ?? 'unknown error'}`,
      );
    }
    const rows = json.results?.[1]?.rows;
    if (!Array.isArray(rows)) {
      throw new Error('Neon SQL request failed: unexpected batch response shape.');
    }
    return rows;
  };
}

async function main(argv) {
  const known = new Set(['--apply', '--i-understand-staging', '--help', '-h']);
  const unknown = argv.filter((arg) => !known.has(arg));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown argument(s): ${unknown.join(', ')}. ` +
        'Usage: node scripts/seed-pilot-test-data.js [--apply --i-understand-staging]',
    );
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      'Usage:\n' +
        '  node scripts/seed-pilot-test-data.js\n' +
        '    Dry-run (default): print the TEST pilot plan, no writes.\n' +
        '  PILOT_ADMIN_PASSWORD=... PILOT_OWNER_A_PASSWORD=... \\\n' +
        '  PILOT_OWNER_B_PASSWORD=... PILOT_STAFF_PASSWORD=... \\\n' +
        '  PILOT_STAGING_BRANCH=staging \\\n' +
        '  node scripts/seed-pilot-test-data.js --apply --i-understand-staging\n' +
        '    Apply to the Neon staging branch in DATABASE_MIGRATION_URL.',
    );
    return;
  }

  const apply = argv.includes('--apply');
  if (!apply) {
    console.log(
      JSON.stringify(
        {
          mode: 'dry-run',
          writes: false,
          note:
            'No database was read or written. Pass --apply ' +
            '--i-understand-staging with PILOT_STAGING_BRANCH=staging ' +
            'and the pilot password env vars to seed the staging branch.',
          requiredPasswordEnv: Object.values(PILOT_PASSWORD_ENV),
          plan: planSeed(),
        },
        null,
        2,
      ),
    );
    return;
  }

  const env = loadEnvFile();
  const databaseUrl = env.DATABASE_MIGRATION_URL ?? env.DATABASE_URL;
  const target = assertSafeTarget(databaseUrl, {
    iUnderstandStaging: argv.includes('--i-understand-staging'),
    env,
  });
  // Password refusal happens before any network work.
  const passwords = resolvePilotPasswords({ env: process.env });
  if (!target.host.endsWith('.neon.tech')) {
    throw new Error(
      `CLI --apply supports the Neon HTTPS SQL endpoint only; ` +
        `host ${target.host} is not a Neon host. ` +
        'Use seedWithQuery() programmatically for local databases.',
    );
  }
  if (target.isProdEndpoint) {
    console.error(
      `WARNING: ${target.host} is the production Neon endpoint name; ` +
        'continuing only because --i-understand-staging and ' +
        'PILOT_STAGING_BRANCH=staging were both supplied.',
    );
  }
  console.error(`APPLY mode — seeding TEST pilot data into ${target.host}.`);
  const result = await seedWithQuery(
    createNeonQuery(databaseUrl, target.host),
    { passwords },
  );
  console.log(JSON.stringify({ mode: 'apply', host: target.host, ...result }, null, 2));
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err?.message ?? String(err));
    process.exitCode = 1;
  });
}
