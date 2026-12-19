#!/usr/bin/env node
/**
 * Seed the central catalog from a shop's custom products.
 *
 * Usage:
 *   node scripts/seed-central-from-shop.js --shop-slug moon          # dry-run
 *   node scripts/seed-central-from-shop.js --shop-slug moon --apply  # write
 *
 * Reads DATABASE_MIGRATION_URL from .env (or the environment) and talks to
 * Neon over its HTTPS SQL endpoint (direct 5432 is blocked from some VMs).
 * Idempotent: brands/categories by slug, central products by variant SKU
 * (fallback: exact name), variants by SKU. The source shop's listings are
 * left untouched — shops select central products explicitly afterwards.
 * Brand is parsed from the "Brand — Name" custom-name convention used by
 * the Moon 100-product import; category from the shop_products enum.
 */
import { readFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const slugIdx = args.indexOf('--shop-slug');
const shopSlug = slugIdx >= 0 ? args[slugIdx + 1] : 'moon';

function loadEnv() {
  const env = { ...process.env };
  if (!env.DATABASE_MIGRATION_URL && existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return env;
}

const env = loadEnv();
const url = env.DATABASE_MIGRATION_URL;
if (!url) {
  console.error('DATABASE_MIGRATION_URL is required (in .env or environment).');
  process.exit(1);
}
const host = new URL(url).host;

async function sql(query, params = []) {
  const res = await fetch(`https://${host}/sql`, {
    method: 'POST',
    headers: { 'Neon-Connection-String': url, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, params }),
  });
  const json = await res.json();
  if (json.message) throw new Error(json.message);
  return json.rows;
}

const slugify = (s) => s.toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';

const CATEGORY_NAMES = {
  cleanser: ['Cleanser', 'မျက်နှာသစ်'],
  serum: ['Serum', 'စီရမ်'],
  moisturizer: ['Moisturizer', 'အစိုဓာတ်ခရင်မ်'],
  sunscreen: ['Sunscreen', 'နေကာခရင်မ်'],
  makeup: ['Makeup', 'မိတ်ကပ်'],
  other: ['Other', 'အခြား'],
};

async function ensureBrand(name) {
  const slug = slugify(name);
  const found = await sql('SELECT id FROM brands WHERE slug = $1', [slug]);
  if (found[0]) return { id: found[0].id, created: false };
  if (!apply) return { id: null, created: true };
  const rows = await sql(
    'INSERT INTO brands (name, slug) VALUES ($1, $2) RETURNING id', [name, slug]);
  return { id: rows[0].id, created: true };
}

async function ensureCategory(key) {
  const [name, nameMy] = CATEGORY_NAMES[key] || CATEGORY_NAMES.other;
  const slug = slugify(name);
  const found = await sql(
    'SELECT id FROM categories WHERE slug = $1 AND parent_id IS NULL', [slug]);
  if (found[0]) return { id: found[0].id, created: false };
  if (!apply) return { id: null, created: true };
  const rows = await sql(
    'INSERT INTO categories (name, name_my, slug) VALUES ($1, $2, $3) RETURNING id',
    [name, nameMy, slug]);
  return { id: rows[0].id, created: true };
}

const shops = await sql('SELECT id, name FROM shops WHERE slug = $1', [shopSlug]);
if (!shops[0]) {
  console.error(`Shop slug "${shopSlug}" not found.`);
  process.exit(1);
}
const shop = shops[0];

const items = await sql(
  `SELECT sp.custom_name, sp.custom_description, sp.category, sp.image_url,
          v.custom_variant_name, v.sku
     FROM shop_products sp
     JOIN shop_product_variants v
       ON v.shop_id = sp.shop_id AND v.shop_product_id = sp.id
    WHERE sp.shop_id = $1 AND sp.central_product_id IS NULL
      AND sp.status = 'active'
    ORDER BY sp.created_at`, [shop.id]);

console.log(`Shop "${shop.name}" (${shopSlug}): ${items.length} custom variants`);
console.log(apply ? 'APPLY mode — writing central catalog.' : 'DRY-RUN — no writes. Pass --apply to write.');

let createdProducts = 0;
let skipped = 0;
const brandsSeen = new Set();
const categoriesSeen = new Set();

for (const item of items) {
  const sep = item.custom_name.indexOf(' — ');
  const brandName = sep > 0 ? item.custom_name.slice(0, sep).trim() : null;
  const productName = sep > 0 ? item.custom_name.slice(sep + 3).trim() : item.custom_name;

  // Idempotency: SKU first, exact name fallback.
  let existing = [];
  if (item.sku) {
    existing = await sql(
      'SELECT product_id FROM product_variants WHERE sku = $1', [item.sku]);
  }
  if (!existing[0]) {
    existing = await sql(
      'SELECT id AS product_id FROM products WHERE name = $1', [productName]);
  }
  if (existing[0]) {
    skipped += 1;
    continue;
  }

  const brand = brandName ? await ensureBrand(brandName) : { id: null };
  if (brandName) brandsSeen.add(brandName);
  const category = await ensureCategory(item.category || 'other');
  categoriesSeen.add(item.category || 'other');

  if (apply) {
    const product = await sql(
      `INSERT INTO products (category_id, brand_id, name, description_my, status)
       VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [category.id, brand.id, productName, item.custom_description]);
    await sql(
      `INSERT INTO product_variants (product_id, sku, name, status)
       VALUES ($1, $2, $3, 'active')`,
      [product[0].id, item.sku, item.custom_variant_name || 'Default']);
    if (item.image_url) {
      await sql(
        `INSERT INTO product_images (product_id, url, alt_text, is_primary)
         VALUES ($1, $2, $3, true)`,
        [product[0].id, item.image_url, productName]).catch(() => {
          // Requires migration 0017 (url column). Image seeding is
          // best-effort; product/variant seeding must not fail on it.
        });
    }
  }
  createdProducts += 1;
}

console.log(JSON.stringify({
  mode: apply ? 'apply' : 'dry-run',
  sourceVariants: items.length,
  centralProductsCreated: createdProducts,
  skippedExisting: skipped,
  brands: [...brandsSeen].length,
  categories: [...categoriesSeen],
}, null, 2));
