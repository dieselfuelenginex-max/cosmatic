import { describe, expect, it } from 'vitest';
import {
  alreadyAdded, brandName, categoryName, filterOptions, imagesFromResponse,
  isAlreadyAddedError, isPublished, isSoldOut, isStorageNotConfiguredError,
  matchesFilter, mergeOptions, moveImage, primaryImageUrl, productImages,
  productPriceMinor, productStock, productVariants, scaledDimensions,
  uploadPayloadFromDataUrl,
} from './catalog.js';

describe('catalog shape helpers', () => {
  it('reads brand/category as objects, names, or snake_case', () => {
    expect(brandName({ brand: { id: 'b1', name: 'COSRX' } })).toBe('COSRX');
    expect(brandName({ brand: 'Anua' })).toBe('Anua');
    expect(brandName({ brand_name: 'Skin1004' })).toBe('Skin1004');
    expect(categoryName({ category: { name_my: 'စီရမ်', name: 'Serum' } })).toBe('စီရမ်');
    expect(categoryName({ categoryName: 'Toner' })).toBe('Toner');
    expect(categoryName({ category: 'serum' })).toBe('serum');
  });

  it('normalizes gallery images, order, primary and legacy URL', () => {
    const images = productImages({
      images: [
        { id: 'i2', url: 'https://x/2.jpg', display_order: 1 },
        { id: 'i1', imageUrl: 'https://x/1.jpg', alt_text: 'front', is_primary: true, displayOrder: 0 },
        { id: 'bad' },
      ],
    });
    expect(images.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(images[0]).toMatchObject({ altText: 'front', isPrimary: true });
    expect(primaryImageUrl({ image_url: 'https://x/legacy.jpg' }))
      .toBe('https://x/legacy.jpg');
    expect(productImages({})).toEqual([]);
    expect(imagesFromResponse({ images: [{ id: 'a', url: 'u' }] })).toHaveLength(1);
    expect(imagesFromResponse([{ id: 'a', url: 'u' }])).toHaveLength(1);
    expect(imagesFromResponse(null)).toEqual([]);
  });

  it('reads publish flags tolerantly with legacy default', () => {
    expect(isPublished({ isPublished: false })).toBe(false);
    expect(isPublished({ is_published: true })).toBe(true);
    expect(isPublished({ storefront_visible: false })).toBe(false);
    expect(isPublished({ status: 'active' })).toBe(true);
    expect(isPublished({ status: 'archived' })).toBe(false);
    expect(isPublished({})).toBe(true);
  });

  it('detects sold out from availability, stock, or variants', () => {
    expect(isSoldOut({ availability: 'sold_out', stock: 5 })).toBe(true);
    expect(isSoldOut({ availability: 'in_stock', stock: 0 })).toBe(false);
    expect(isSoldOut({ stockQuantity: 0 })).toBe(true);
    expect(isSoldOut({ stock: 3 })).toBe(false);
    expect(isSoldOut({ variants: [{ stock: 0 }, { quantityOnHand: 0 }] })).toBe(true);
    expect(isSoldOut({ variants: [{ stock: 0 }, { stock: 2 }] })).toBe(false);
    expect(isSoldOut({})).toBe(false);
  });

  it('derives stock and price from variants when row fields absent', () => {
    const p = { variants: [
      { id: 'v1', name: '30ml', price_minor: 100, quantity_on_hand: 2 },
      { id: 'v2', name: '50ml', priceMinor: 150, stock: 3 },
    ] };
    expect(productStock(p)).toBe(5);
    expect(productPriceMinor(p)).toBe(100);
    expect(productVariants(p)[0]).toMatchObject({ id: 'v1', name: '30ml', stock: 2 });
  });

  it('builds and merges filter options without losing earlier ones', () => {
    const first = filterOptions([
      { brand: { id: 'b1', name: 'COSRX' } },
      { brand: 'Anua' },
      { brand: { id: 'b1', name: 'COSRX' } },
    ], 'brand');
    expect(first).toEqual([
      { value: 'name:Anua', id: null, label: 'Anua' },
      { value: 'b1', id: 'b1', label: 'COSRX' },
    ]);
    const merged = mergeOptions(first, filterOptions([{ brand: 'Anua' }], 'brand'));
    expect(merged).toHaveLength(2);
    expect(matchesFilter({ brand: 'Anua' }, 'brand', 'name:Anua')).toBe(true);
    expect(matchesFilter({ brand: 'COSRX' }, 'brand', 'name:Anua')).toBe(false);
    // Id filter already applied server-side: rows without ids pass.
    expect(matchesFilter({ name: 'x' }, 'brand', 'b1')).toBe(true);
  });

  it('reorders images and clamps at edges', () => {
    const images = [
      { id: 'a', displayOrder: 0 }, { id: 'b', displayOrder: 1 }, { id: 'c', displayOrder: 2 },
    ];
    expect(moveImage(images, 0, 1).map((i) => i.id)).toEqual(['b', 'a', 'c']);
    expect(moveImage(images, 0, -1).map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(moveImage(images, 2, 1)[2].displayOrder).toBe(2);
  });

  it('scales dimensions to max 1200px without upscaling', () => {
    expect(scaledDimensions(2400, 1200)).toEqual({ width: 1200, height: 600 });
    expect(scaledDimensions(800, 600)).toEqual({ width: 800, height: 600 });
    expect(scaledDimensions(0, 0)).toEqual({ width: 1, height: 1 });
  });

  it('splits data URLs into upload payloads', () => {
    expect(uploadPayloadFromDataUrl('data:image/webp;base64,AAAA', 'front'))
      .toEqual({ contentType: 'image/webp', dataBase64: 'AAAA', altText: 'front' });
    expect(uploadPayloadFromDataUrl('https://x/y.jpg')).toBeNull();
  });

  it('recognizes duplicate and storage errors', () => {
    expect(alreadyAdded({ already_added: true })).toBe(true);
    expect(isAlreadyAddedError({ status: 409, code: 'ALREADY_ADDED' })).toBe(true);
    expect(isAlreadyAddedError({ status: 409, code: 'DUPLICATE', message: 'duplicate' })).toBe(true);
    expect(isAlreadyAddedError({ status: 500, code: 'UNKNOWN' })).toBe(false);
    expect(isStorageNotConfiguredError({ status: 503, code: 'STORAGE_NOT_CONFIGURED' })).toBe(true);
    expect(isStorageNotConfiguredError({ status: 400, code: 'VALIDATION' })).toBe(false);
  });
});
