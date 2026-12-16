// Pure cart helpers for the public storefront.
// Cart item: { variantId, productId, name, variantName, priceMinor,
//              stock, imageUrl, quantity }
// stock may be null/undefined when unknown (e.g. assistant cards) —
// then quantity is not capped client-side; the server still checks.

function cap(stock, qty) {
  const q = Math.max(0, Math.floor(qty) || 0);
  if (stock === null || stock === undefined || !Number.isFinite(stock)) return q;
  return Math.min(q, Math.max(0, Math.floor(stock)));
}

/** Add a product ({variantId|id, name, variantName, priceMinor, stock,
 *  imageUrl}) to the cart, capping quantity at stock. Returns a new
 *  array; returns the cart unchanged when variantId is missing or
 *  stock is 0. */
export function addToCart(cart, product, quantity = 1) {
  const variantId = product?.variantId;
  if (!variantId) return cart;
  const existing = cart.find((i) => i.variantId === variantId);
  const stock = product.stock ?? existing?.stock ?? null;
  if (existing) {
    const nextQty = cap(stock, existing.quantity + quantity);
    if (nextQty === existing.quantity) return cart;
    return cart.map((i) => (i.variantId === variantId
      ? { ...i, quantity: nextQty, stock, priceMinor: product.priceMinor ?? i.priceMinor }
      : i));
  }
  const qty = cap(stock, quantity);
  if (qty <= 0) return cart;
  return [...cart, {
    variantId,
    productId: product.id ?? product.productId ?? null,
    name: product.name || '',
    variantName: product.variantName || '',
    priceMinor: product.priceMinor ?? 0,
    stock,
    imageUrl: product.imageUrl || null,
    quantity: qty,
  }];
}

/** Set an item's quantity (capped at its stock); qty <= 0 removes it. */
export function setCartQuantity(cart, variantId, quantity) {
  if (quantity <= 0) return removeFromCart(cart, variantId);
  return cart
    .map((i) => (i.variantId === variantId
      ? { ...i, quantity: cap(i.stock, quantity) }
      : i))
    .filter((i) => i.quantity > 0);
}

export function removeFromCart(cart, variantId) {
  return cart.filter((i) => i.variantId !== variantId);
}

export function cartSubtotal(cart) {
  return cart.reduce((sum, i) => sum + (i.priceMinor || 0) * i.quantity, 0);
}

export function cartCount(cart) {
  return cart.reduce((sum, i) => sum + i.quantity, 0);
}

export function cartQuantityOf(cart, variantId) {
  return cart.find((i) => i.variantId === variantId)?.quantity || 0;
}
