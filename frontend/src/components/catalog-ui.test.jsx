import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { I18nProvider } from '../lib/i18n.jsx';
import { BrandCategoryChips, ImageGallery, SoldOutBadge } from './catalog-ui.jsx';
import { storefrontVariants, toCartProduct } from '../pages/Storefront.jsx';

const render = (el) => renderToString(<I18nProvider>{el}</I18nProvider>);

describe('catalog UI', () => {
  it('gallery renders main image and thumbnails', () => {
    const html = render(
      <ImageGallery name="Serum" images={[
        { id: '1', url: 'https://x/1.jpg', altText: 'front', isPrimary: true, displayOrder: 0 },
        { id: '2', url: 'https://x/2.jpg', altText: '', isPrimary: false, displayOrder: 1 },
      ]} />,
    );
    expect(html).toContain('https://x/1.jpg');
    expect(html).toContain('https://x/2.jpg');
    expect(html).toContain('front');
  });

  it('gallery renders a placeholder without images', () => {
    expect(render(<ImageGallery images={[]} />)).toContain('<svg');
  });

  it('sold-out badge and brand/category chips render', () => {
    expect(render(<SoldOutBadge />)).toContain('ကုန်သွားပြီ');
    const html = render(
      <BrandCategoryChips product={{ brand: { name: 'COSRX' }, categoryName: 'Serum' }} />,
    );
    expect(html).toContain('COSRX');
    expect(html).toContain('Serum');
  });
});

describe('storefront product normalization', () => {
  it('variant-level rows become one selectable variant', () => {
    const row = {
      id: 'p1', variantId: 'v1', name: 'Serum', variantName: '30ml',
      priceMinor: 2500000, stock: 0, availability: 'sold_out',
      images: [{ id: 'i1', url: 'https://x/1.jpg', isPrimary: true }],
    };
    const variants = storefrontVariants(row);
    expect(variants).toHaveLength(1);
    expect(variants[0]).toMatchObject({ id: 'v1', name: '30ml', soldOut: true });
    expect(toCartProduct(row)).toMatchObject({
      id: 'p1', variantId: 'v1', imageUrl: 'https://x/1.jpg', stock: 0,
    });
  });

  it('product-level rows keep variants and chosen variant pricing', () => {
    const product = {
      id: 'p2', name: 'Cream',
      variants: [
        { id: 'v1', name: '30ml', priceMinor: 100, stock: 2 },
        { id: 'v2', name: '50ml', priceMinor: 150, stock: 0 },
      ],
    };
    const variants = storefrontVariants(product);
    expect(variants.map((v) => v.id)).toEqual(['v1', 'v2']);
    expect(toCartProduct(product, variants[1])).toMatchObject({
      variantId: 'v2', variantName: '50ml', priceMinor: 150, stock: 0,
    });
  });
});
