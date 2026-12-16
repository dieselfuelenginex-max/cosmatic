import { describe, expect, it } from 'vitest';
import {
  addToCart, cartCount, cartQuantityOf, cartSubtotal,
  removeFromCart, setCartQuantity,
} from '../lib/cart.js';

const serum = {
  id: 'p1', variantId: 'v1', name: 'Serum', variantName: '30ml',
  priceMinor: 2500000, stock: 3, imageUrl: null,
};
const cream = {
  id: 'p2', variantId: 'v2', name: 'Cream', variantName: '50ml',
  priceMinor: 1000000, stock: 10, imageUrl: null,
};

describe('storefront cart helpers', () => {
  it('adds a new item and increments an existing one', () => {
    let cart = addToCart([], serum);
    expect(cart).toHaveLength(1);
    expect(cart[0]).toMatchObject({ variantId: 'v1', quantity: 1, priceMinor: 2500000 });
    cart = addToCart(cart, serum);
    expect(cart).toHaveLength(1);
    expect(cartQuantityOf(cart, 'v1')).toBe(2);
  });

  it('caps quantity at stock on add and on set', () => {
    let cart = addToCart([], serum, 99);
    expect(cartQuantityOf(cart, 'v1')).toBe(3);
    cart = addToCart(cart, serum); // already at cap: unchanged
    expect(cartQuantityOf(cart, 'v1')).toBe(3);
    cart = setCartQuantity(cart, 'v1', 50);
    expect(cartQuantityOf(cart, 'v1')).toBe(3);
  });

  it('does not add out-of-stock or variant-less products', () => {
    expect(addToCart([], { ...serum, stock: 0 })).toEqual([]);
    expect(addToCart([], { id: 'p9', name: 'No variant' })).toEqual([]);
    expect(addToCart([], null)).toEqual([]);
  });

  it('removes items via removeFromCart and quantity 0', () => {
    let cart = addToCart(addToCart([], serum), cream);
    cart = removeFromCart(cart, 'v1');
    expect(cart.map((i) => i.variantId)).toEqual(['v2']);
    cart = setCartQuantity(cart, 'v2', 0);
    expect(cart).toEqual([]);
  });

  it('computes subtotal and count', () => {
    const cart = addToCart(addToCart([], serum, 2), cream, 3);
    expect(cartSubtotal(cart)).toBe(2 * 2500000 + 3 * 1000000);
    expect(cartCount(cart)).toBe(5);
    expect(cartSubtotal([])).toBe(0);
    expect(cartCount([])).toBe(0);
  });

  it('does not mutate the input cart', () => {
    const cart = addToCart([], serum);
    const next = addToCart(cart, serum);
    expect(cart[0].quantity).toBe(1);
    expect(next[0].quantity).toBe(2);
  });
});
