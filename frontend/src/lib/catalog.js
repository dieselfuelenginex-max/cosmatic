// Defensive catalog shape helpers.
//
// The catalog endpoints are evolving (central catalog, shop listings
// and the public storefront) and rows mix camelCase DTO fields with
// snake_case DB columns. Pages read products through these helpers
// instead of assuming one exact spelling, so a field rename on the
// backend degrades to a missing chip/image rather than a crash.

import { asList, pick } from './shape.js';

const isObject = (v) => Boolean(v) && typeof v === 'object';

/** Display name of a brand/category-ish value (string or object). */
export function entityName(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (isObject(value)) {
    return pick(value, 'name_my', 'nameMy', 'name', 'label', 'title') || '';
  }
  return '';
}

/** Id of a brand/category-ish value (string id, or object with id). */
export function entityId(value) {
  if (!value) return null;
  if (typeof value === 'string') return null; // a bare string is a name
  if (isObject(value)) return pick(value, 'id', 'brandId', 'categoryId') ?? null;
  return null;
}

export function brandName(product) {
  if (!isObject(product)) return '';
  return entityName(product.brand)
    || pick(product, 'brandName', 'brand_name') || '';
}

export function brandIdOf(product) {
  if (!isObject(product)) return null;
  return pick(product, 'brandId', 'brand_id') ?? entityId(product.brand);
}

export function categoryName(product) {
  if (!isObject(product)) return '';
  return entityName(product.category)
    || pick(product, 'categoryName', 'category_name') || '';
}

export function categoryIdOf(product) {
  if (!isObject(product)) return null;
  return pick(product, 'categoryId', 'category_id') ?? entityId(product.category);
}

/** Raw category value when it is the legacy enum string (cleanser…). */
export function categoryEnum(product) {
  if (!isObject(product)) return '';
  return typeof product.category === 'string' ? product.category : '';
}

export function productDisplayName(product, fallback = '') {
  if (!isObject(product)) return fallback;
  return pick(
    product,
    'displayNameOverride', 'display_name_override',
    'customName', 'custom_name',
    'name_my', 'nameMy', 'name', 'centralName', 'central_name', 'title',
  ) || fallback;
}

export function productDescription(product) {
  if (!isObject(product)) return '';
  return pick(
    product,
    'descriptionOverride', 'description_override',
    'description_my', 'descriptionMy', 'description', 'details',
  ) || '';
}

export function productHowToUse(product) {
  if (!isObject(product)) return '';
  return pick(product, 'howToUse', 'how_to_use', 'usage', 'directions') || '';
}

export function productWarnings(product) {
  if (!isObject(product)) return '';
  return pick(product, 'avoidWarnings', 'avoid_warnings', 'warnings', 'caution') || '';
}

/** Key ingredients as a list of strings (array or comma string). */
export function productIngredients(product) {
  if (!isObject(product)) return [];
  const raw = pick(product, 'keyIngredients', 'key_ingredients', 'ingredients');
  if (Array.isArray(raw)) {
    return raw.map((i) => entityName(i) || String(i)).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function normalizeImage(image, index) {
  if (!image) return null;
  if (typeof image === 'string') {
    return { id: null, url: image, altText: '', isPrimary: index === 0, displayOrder: index };
  }
  if (!isObject(image)) return null;
  const url = pick(image, 'url', 'imageUrl', 'image_url', 'src', 'publicUrl', 'public_url');
  if (!url) return null;
  const order = pick(image, 'displayOrder', 'display_order', 'sortOrder', 'sort_order', 'position');
  return {
    id: pick(image, 'id', 'imageId') ?? null,
    url,
    altText: pick(image, 'altText', 'alt_text', 'alt') || '',
    isPrimary: Boolean(pick(image, 'isPrimary', 'is_primary', 'primary')),
    displayOrder: typeof order === 'number' ? order : index,
  };
}

/**
 * Normalized, display-ordered images for a product. Falls back to the
 * legacy single imageUrl/image_url field when no gallery is present.
 */
export function productImages(product) {
  if (!isObject(product)) return [];
  const raw = asList(product, 'images', 'gallery', 'photos');
  const images = raw.map(normalizeImage).filter(Boolean);
  if (images.length > 0) {
    return images
      .map((img, i) => ({ ...img, _i: i }))
      .sort((a, b) => (a.displayOrder - b.displayOrder) || (a._i - b._i))
      .map(({ _i, ...img }) => img);
  }
  const legacy = pick(product, 'imageUrl', 'image_url', 'primaryImageUrl', 'primary_image_url');
  if (typeof legacy === 'string' && legacy) {
    return [{ id: null, url: legacy, altText: '', isPrimary: true, displayOrder: 0, legacy: true }];
  }
  if (isObject(product.primaryImage)) {
    const img = normalizeImage(product.primaryImage, 0);
    if (img) return [{ ...img, isPrimary: true }];
  }
  return [];
}

/** Images from an image-CRUD response ({images} | {product} | array). */
export function imagesFromResponse(data) {
  if (Array.isArray(data)) return data.map(normalizeImage).filter(Boolean)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  if (!isObject(data)) return [];
  if (Array.isArray(data.images)) return productImages(data);
  if (isObject(data.product)) return productImages(data.product);
  if (isObject(data.image)) {
    const img = normalizeImage(data.image, 0);
    return img ? [img] : [];
  }
  return [];
}

export function primaryImageUrl(product) {
  const images = productImages(product);
  if (images.length === 0) return null;
  return (images.find((i) => i.isPrimary) || images[0]).url;
}

/** Product rows from any list response shape. */
export function productsFromResponse(data) {
  return asList(data, 'products', 'items', 'results', 'data');
}

/** Single product from a detail response ({product} | product). */
export function productFromResponse(data) {
  if (!isObject(data)) return null;
  if (isObject(data.product)) return data.product;
  if (isObject(data.item)) return data.item;
  return data;
}

export function alreadyAdded(product) {
  if (!isObject(product)) return false;
  return Boolean(pick(
    product, 'alreadyAdded', 'already_added', 'inShop', 'in_shop', 'selected',
  ));
}

/**
 * Storefront visibility. Explicit publish flags win; legacy rows
 * without the flag were visible whenever active, so default true
 * unless the listing status says otherwise.
 */
export function isPublished(product) {
  if (!isObject(product)) return true;
  const flag = pick(
    product,
    'isPublished', 'is_published', 'published',
    'storefrontVisible', 'storefront_visible', 'visible',
  );
  if (typeof flag === 'boolean') return flag;
  const status = String(pick(product, 'status') || '').toLowerCase();
  if (status === 'inactive' || status === 'archived' || status === 'draft') return false;
  return true;
}

function numericStock(...values) {
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

export function variantStock(variant) {
  if (!isObject(variant)) return null;
  return numericStock(
    variant.stock, variant.stockQuantity, variant.stock_quantity,
    variant.quantityOnHand, variant.quantity_on_hand,
    variant.inventory, variant.availableQuantity,
  );
}

export function variantPriceMinor(variant) {
  if (!isObject(variant)) return null;
  const value = pick(variant, 'priceMinor', 'price_minor', 'amountMinor', 'amount_minor');
  return typeof value === 'number' ? value : null;
}

export function variantDisplayName(variant) {
  if (!isObject(variant)) return '';
  const direct = pick(
    variant,
    'customVariantName', 'custom_variant_name',
    'variantName', 'variant_name', 'name_my', 'nameMy', 'name', 'label',
  );
  if (direct) return direct;
  const attrs = variant.attributes;
  if (isObject(attrs)) {
    const parts = Object.values(attrs).filter((v) => typeof v === 'string' && v);
    if (parts.length) return parts.join(' · ');
  }
  return pick(variant, 'sku') || '';
}

export function variantIdOf(variant) {
  if (!isObject(variant)) return null;
  return pick(variant, 'id', 'variantId', 'variant_id') ?? null;
}

/** Normalized variants of a product (never null entries). */
export function productVariants(product) {
  if (!isObject(product)) return [];
  return asList(product, 'variants', 'productVariants', 'options')
    .filter(isObject)
    .map((v) => ({
      raw: v,
      id: variantIdOf(v),
      name: variantDisplayName(v),
      sku: pick(v, 'sku') || '',
      priceMinor: variantPriceMinor(v),
      stock: variantStock(v),
      soldOut: isSoldOut(v),
    }));
}

/**
 * Sold-out state. An explicit availability field wins; otherwise a
 * known stock of 0 (product-level, or every variant) means sold out.
 * Unknown stock is treated as available (server still checks).
 */
export function isSoldOut(product) {
  if (!isObject(product)) return false;
  const availability = String(pick(product, 'availability', 'stockStatus', 'stock_status') || '')
    .toLowerCase().replace(/[\s-]/g, '_');
  if (['sold_out', 'out_of_stock', 'unavailable'].includes(availability)) return true;
  if (['in_stock', 'available'].includes(availability)) return false;
  const available = pick(product, 'available', 'inStock', 'in_stock');
  if (typeof available === 'boolean') return !available;
  const variants = productVariants(product);
  if (variants.length > 0 && variants.every((v) => v.stock !== null)) {
    return variants.every((v) => v.stock <= 0);
  }
  const stock = numericStock(
    product.stock, product.stockQuantity, product.stock_quantity,
    product.quantityOnHand, product.quantity_on_hand,
  );
  if (stock !== null) return stock <= 0;
  return false;
}

/** Explicit availability flag only (null when the payload has none). */
export function explicitSoldOut(product) {
  if (!isObject(product)) return null;
  const availability = String(pick(product, 'availability', 'stockStatus', 'stock_status') || '')
    .toLowerCase().replace(/[\s-]/g, '_');
  if (['sold_out', 'out_of_stock', 'unavailable'].includes(availability)) return true;
  if (['in_stock', 'available'].includes(availability)) return false;
  const available = pick(product, 'available', 'inStock', 'in_stock');
  if (typeof available === 'boolean') return !available;
  return null;
}

/** Product-level stock: own field, else summed variant stock. */
export function productStock(product) {
  if (!isObject(product)) return null;
  const own = numericStock(
    product.stock, product.stockQuantity, product.stock_quantity,
    product.quantityOnHand, product.quantity_on_hand,
  );
  if (own !== null) return own;
  const variants = productVariants(product);
  if (variants.length > 0 && variants.every((v) => v.stock !== null)) {
    return variants.reduce((sum, v) => sum + v.stock, 0);
  }
  return null;
}

/** Product-level price: own field, else first priced variant. */
export function productPriceMinor(product) {
  if (!isObject(product)) return null;
  const own = variantPriceMinor(product);
  if (own !== null) return own;
  const priced = productVariants(product).find((v) => v.priceMinor !== null);
  return priced ? priced.priceMinor : null;
}

/**
 * Filter options ({value, id, label}) derived from product rows.
 * value is the id when known, else `name:<label>` for client-side
 * filtering when the backend only sends display names.
 */
export function filterOptions(products, kind) {
  const seen = new Map();
  for (const p of products || []) {
    const label = kind === 'brand' ? brandName(p) : categoryName(p);
    if (!label) continue;
    const id = kind === 'brand' ? brandIdOf(p) : categoryIdOf(p);
    const value = id ? String(id) : `name:${label}`;
    if (!seen.has(value)) seen.set(value, { value, id: id ? String(id) : null, label });
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Merge option lists, keeping earlier labels (options must not
 *  disappear just because the current filter narrowed the results). */
export function mergeOptions(existing, incoming) {
  const seen = new Map((existing || []).map((o) => [o.value, o]));
  for (const option of incoming || []) {
    if (!seen.has(option.value)) seen.set(option.value, option);
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Does a product match a selected filter value (id or name:…)? */
export function matchesFilter(product, kind, value) {
  if (!value) return true;
  const id = kind === 'brand' ? brandIdOf(product) : categoryIdOf(product);
  if (id && String(id) === value) return true;
  if (value.startsWith('name:')) {
    const label = kind === 'brand' ? brandName(product) : categoryName(product);
    return label === value.slice(5);
  }
  // An id filter with no id on the row: the server already filtered,
  // so do not second-guess it client-side.
  return id === null;
}

/** Move an image one step; returns a new array (unchanged at edges). */
export function moveImage(images, index, direction) {
  const next = [...(images || [])];
  const target = index + direction;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next.map((img, i) => ({ ...img, displayOrder: i }));
}

/** Canvas target size: fit within maxSide, never upscale. */
export function scaledDimensions(width, height, maxSide = 1200) {
  const w = Math.max(1, Math.round(width) || 1);
  const h = Math.max(1, Math.round(height) || 1);
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** Split a data URL into the upload payload fields. */
export function uploadPayloadFromDataUrl(dataUrl, altText = '') {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(String(dataUrl || ''));
  if (!match) return null;
  return {
    contentType: match[1],
    dataBase64: match[2],
    ...(altText ? { altText } : {}),
  };
}

/** True for the duplicate-selection conflict, however it is coded. */
export function isAlreadyAddedError(err) {
  if (!err) return false;
  if (err.code === 'ALREADY_ADDED') return true;
  return err.status === 409 && /already|duplicate/i.test(`${err.code || ''} ${err.message || ''}`);
}

/** True when image storage (R2) is not configured on the backend. */
export function isStorageNotConfiguredError(err) {
  if (!err) return false;
  return err.code === 'STORAGE_NOT_CONFIGURED' || err.status === 503;
}

/** Resize an image file on canvas (max maxSide px) to WebP, JPEG
 *  fallback. Returns a data URL for uploadPayloadFromDataUrl. */
export function fileToResizedDataUrl(file, maxSide = 1200) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const { width, height } = scaledDimensions(img.naturalWidth, img.naturalHeight, maxSide);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/webp', 0.85);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        resolve(dataUrl);
      } catch (err) { reject(err); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
    img.src = url;
  });
}
