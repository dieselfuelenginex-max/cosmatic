// Platform admin form payload builders (FE-03).
//
// The backend schemas are strict per kind, so each builder emits
// EXACTLY the fields that kind/mode accepts — nothing else:
//   create categories  POST /platform/categories
//     { name, nameMy?, slug (required), parentId?, description? }
//   create brands      POST /platform/brands
//     { name, nameMy?, slug (required), description? }
//   create products    POST /platform/products
//     { name, nameMy?, description?, categoryId?, brandId?,
//       variants: [{ name, sku?, barcode? }] }   (variants min 1)
//   create ingredients POST /platform/ingredients (strict)
//     { name, nameMy?, description? }
//   patch categories   { name?, nameMy?, slug?, parentId?,
//                        description?, descriptionMy?, status? }
//   patch brands       { name?, nameMy?, slug?, description?, status? }
//   patch products     { name?, nameMy?, description?, descriptionMy?,
//                        categoryId?, brandId?, status? }  (no slug)
//   patch ingredients  { name?, nameMy?, description?, status? }
//                        (no slug)
//   patch plans        { name?, priceMinor?, billingPeriod?, status?,
//                        limits? }  (no code/currency/description)
//
// Validation failures throw FormValidationError whose message is a
// Burmese source string, so the UI can run it through t() for EN.
import { parseMajorToMinor } from './money.js';
import { isValidSlug, slugify } from './slug.js';

export class FormValidationError extends Error {
  constructor(messageKey) {
    super(messageKey);
    this.name = 'FormValidationError';
    this.messageKey = messageKey;
  }
}

const fail = (messageKey) => {
  throw new FormValidationError(messageKey);
};

export const CATALOG_STATUSES = {
  categories: ['active', 'archived'],
  brands: ['active', 'archived'],
  products: ['draft', 'active', 'archived'],
  ingredients: ['active', 'archived'],
};

export const PLAN_LIMIT_KEYS = [
  'managers',
  'products',
  'orders_per_month',
  'trial_days',
  'grace_days',
];

const text = (value) => String(value ?? '').trim();

function requireName(form) {
  const name = text(form.name);
  if (!name) fail('နာမည် ထည့်ပါ');
  if (name.length > 200) fail('နာမည် ရှည်လွန်းပါတယ် (အများဆုံး စာလုံး ၂၀၀)');
  return name;
}

function optionalText(form, key, max, messageKey) {
  const value = text(form[key]);
  if (!value) return undefined;
  if (value.length > max) fail(messageKey);
  return value;
}

/**
 * Slug for category/brand: use the typed slug when present
 * (validated against the backend kebab-case rule, 2–80 chars),
 * otherwise auto-slugify the name. A Burmese-only name slugifies
 * to '' — then the admin must type a slug manually.
 */
export function resolveSlug(kind, form) {
  const typed = text(form.slug).toLowerCase();
  if (typed) {
    if (typed.length < 2 || typed.length > 80 || !isValidSlug(typed)) {
      fail('Slug က အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ ဖြစ်ရမယ် (စာလုံး ၂–၈၀)');
    }
    return typed;
  }
  const fromName = slugify(text(form.name));
  if (!fromName) {
    fail('Slug ထည့်ပါ (နာမည်က မြန်မာလိုဖြစ်လို့ အလိုအလျောက် မလုပ်နိုင်ပါ)');
  }
  // Backend slug minimum is 2 chars ("A" -> "a" is too short).
  const slug = fromName.length >= 2
    ? fromName
    : `${fromName}-${kind === 'brands' ? 'brand' : 'category'}`;
  return slug.slice(0, 80).replace(/-+$/, '');
}

function buildVariants(form, productName) {
  const rows = Array.isArray(form.variants) ? form.variants : [];
  const variants = rows
    .map((row) => ({
      name: text(row?.name),
      sku: text(row?.sku),
      barcode: text(row?.barcode),
    }))
    .filter((row) => row.name || row.sku || row.barcode);
  // One untouched row = a single-variant product named after it.
  if (variants.length === 0) return [{ name: productName }];
  if (variants.length > 50) fail('Variant အများဆုံး ၅၀ ခုသာ ထည့်နိုင်ပါတယ်');
  return variants.map((row) => {
    if (!row.name) fail('Variant နာမည် ထည့်ပါ');
    if (row.name.length > 200) fail('Variant နာမည် ရှည်လွန်းပါတယ် (အများဆုံး စာလုံး ၂၀၀)');
    if (row.sku.length > 100 || row.barcode.length > 100) {
      fail('SKU / barcode ရှည်လွန်းပါတယ် (အများဆုံး စာလုံး ၁၀၀)');
    }
    const variant = { name: row.name };
    if (row.sku) variant.sku = row.sku;
    if (row.barcode) variant.barcode = row.barcode;
    return variant;
  });
}

export function buildCatalogCreatePayload(kind, form) {
  const name = requireName(form);
  const body = { name };
  const nameMy = optionalText(form, 'nameMy', 200, 'မြန်မာနာမည် ရှည်လွန်းပါတယ် (အများဆုံး စာလုံး ၂၀၀)');
  if (nameMy) body.nameMy = nameMy;
  const descriptionMax = kind === 'products' ? 5000 : 2000;
  const description = optionalText(form, 'description', descriptionMax, 'ဖော်ပြချက် ရှည်လွန်းပါတယ်');
  if (description) body.description = description;

  if (kind === 'categories') {
    body.slug = resolveSlug(kind, form);
    if (text(form.parentId)) body.parentId = text(form.parentId);
  } else if (kind === 'brands') {
    body.slug = resolveSlug(kind, form);
  } else if (kind === 'products') {
    if (text(form.categoryId)) body.categoryId = text(form.categoryId);
    if (text(form.brandId)) body.brandId = text(form.brandId);
    body.variants = buildVariants(form, name);
  } else if (kind !== 'ingredients') {
    fail('အမျိုးအစား မမှန်ပါ');
  }
  return body;
}

export function buildCatalogPatchPayload(kind, form) {
  const body = { name: requireName(form) };
  // Nullable text fields: blank clears the stored value.
  const nullable = (key, max, messageKey) => {
    const value = optionalText(form, key, max, messageKey);
    body[key] = value ?? null;
  };
  nullable('nameMy', 200, 'မြန်မာနာမည် ရှည်လွန်းပါတယ် (အများဆုံး စာလုံး ၂၀၀)');
  nullable(
    'description',
    kind === 'products' ? 5000 : 2000,
    'ဖော်ပြချက် ရှည်လွန်းပါတယ်',
  );

  if (kind === 'categories') {
    body.slug = resolveSlug(kind, form);
    body.parentId = text(form.parentId) || null;
    nullable('descriptionMy', 2000, 'မြန်မာဖော်ပြချက် ရှည်လွန်းပါတယ်');
  } else if (kind === 'brands') {
    body.slug = resolveSlug(kind, form);
  } else if (kind === 'products') {
    nullable('descriptionMy', 5000, 'မြန်မာဖော်ပြချက် ရှည်လွန်းပါတယ်');
    body.categoryId = text(form.categoryId) || null;
    body.brandId = text(form.brandId) || null;
  } else if (kind !== 'ingredients') {
    fail('အမျိုးအစား မမှန်ပါ');
  }

  const status = text(form.status);
  if (status) {
    if (!CATALOG_STATUSES[kind].includes(status)) fail('အခြေအနေ မမှန်ပါ');
    body.status = status;
  }
  return body;
}

/**
 * Plan edit payload. `form.price` is a major-unit string typed by
 * the admin; it is converted to integer minor units with the
 * plan's own currency (currency itself is not editable). Blank
 * limit = null (unlimited) for that key.
 */
export function buildPlanPatchPayload(form, currencyCode = 'MMK') {
  const body = { name: requireName(form) };
  const priceMinor = parseMajorToMinor(text(form.price), currencyCode);
  if (priceMinor === null) fail('ဈေးနှုန်း မမှန်ပါ');
  body.priceMinor = priceMinor;

  const billingPeriod = text(form.billingPeriod) || 'monthly';
  if (!['monthly', 'yearly'].includes(billingPeriod)) fail('သက်တမ်း မမှန်ပါ');
  body.billingPeriod = billingPeriod;

  const status = text(form.status) || 'active';
  if (!['active', 'archived'].includes(status)) fail('အခြေအနေ မမှန်ပါ');
  body.status = status;

  const limits = {};
  for (const key of PLAN_LIMIT_KEYS) {
    const raw = text(form.limits?.[key]);
    if (raw === '') {
      limits[key] = null;
      continue;
    }
    if (!/^\d+$/.test(raw)) fail('Limit က ဂဏန်းသာ ဖြစ်ရမယ် (ဗလာထားရင် အကန့်အသတ်မရှိ)');
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) fail('Limit က ဂဏန်းသာ ဖြစ်ရမယ် (ဗလာထားရင် အကန့်အသတ်မရှိ)');
    limits[key] = value;
  }
  body.limits = limits;
  return body;
}
