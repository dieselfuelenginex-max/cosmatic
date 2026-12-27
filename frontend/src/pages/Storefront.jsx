import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, createAttemptKeyTracker } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import { LangToggle, useI18n } from '../lib/i18n.jsx';
import { ThemeToggle } from '../lib/theme.jsx';
import {
  addToCart, cartCount, cartQuantityOf, cartSubtotal,
  removeFromCart, setCartQuantity,
} from '../lib/cart.js';
import { CATEGORIES } from './Products.jsx';
import {
  Empty, ErrorBox, Field, Loading, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, eyebrowCls, inputCls,
  sectionTitleCls, useSubmit,
} from '../components/ui.jsx';
import {
  IconCart, IconCheck, IconChevronRight, IconCopy, IconImage, IconMinus,
  IconPlus, IconSearch, IconSend, IconSparkles, IconStore, IconTrash, IconX,
} from '../components/icons.jsx';
import {
  BrandCategoryChips, ImageGallery, Modal, SoldOutBadge,
} from '../components/catalog-ui.jsx';
import {
  categoryEnum, categoryName, explicitSoldOut, isSoldOut, primaryImageUrl, productDescription,
  productDisplayName, productFromResponse, productHowToUse, productImages,
  productIngredients, productPriceMinor, productStock, productVariants,
  productWarnings, productsFromResponse,
} from '../lib/catalog.js';

export { addToCart, cartCount, cartSubtotal, removeFromCart, setCartQuantity };

const PAGE_LIMIT = 20;
const QUICK_PROMPTS = [
  'အဆီပြန်အသားအရေအတွက်',
  'ဝက်ခြံအတွက် ၃ သောင်းအောက်',
  'နေကာခရင်မ်',
  'အမဲစက်အတွက် စီရမ်',
  'ထိခိုက်လွယ်အသားအရေအတွက်',
];
const WELCOME =
  'မင်္ဂလာပါ။ အသားအရေအမျိုးအစား၊ စိုးရိမ်ချက် (ဝက်ခြံ၊ အမဲစက်…) ' +
  'နဲ့ ဘတ်ဂျက် ပြောပြရင် ဆိုင်မှာရှိတဲ့ ပစ္စည်းထဲက ရွေးပေးပါမယ်။';

// Known skin-type / concern keys -> Burmese label (then t() for EN).
const TAG_MY = {
  oily: 'အဆီပြန်', dry: 'ခြောက်', sensitive: 'ထိခိုက်လွယ်',
  combination: 'ပေါင်းစပ်', normal: 'ပုံမှန်',
  acne: 'ဝက်ခြံ', 'dark spots': 'အမဲစက်', wrinkles: 'အရေးအကြောင်း',
  pores: 'ချွေးပေါက်', hydration: 'အစိုဓာတ်', dryness: 'အစိုဓာတ်',
  brightening: 'ကြည်လင်', 'sun protection': 'နေကာ',
};
const tagLabel = (t, key) => {
  const norm = String(key).toLowerCase().replace(/_/g, ' ');
  return TAG_MY[norm] ? t(TAG_MY[norm]) : key;
};

function loadCart(slug) {
  try {
    const raw = localStorage.getItem(`cosmatic-cart-${slug}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((i) => i && i.variantId && i.quantity > 0)
      : [];
  } catch { return []; }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

function CopyButton({ text, label }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`${btnGhostCls} px-3 text-meta`}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }
      }}
    >
      {copied ? <IconCheck className="h-4 w-4" /> : <IconCopy className="h-4 w-4" />}
      {copied ? t('ကူးပြီးပြီ') : (label || t('ကူးမယ်'))}
    </button>
  );
}

/** Resize/compress an image file to a JPEG data URL (max ~1200px). */
function fileToSlipDataUrl(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const render = (maxSide, quality) => {
          const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };
        let dataUrl = render(1200, 0.82);
        // data URL length * 3/4 ≈ byte size; target < ~1.5MB.
        if (dataUrl.length * 0.75 > 1.5 * 1024 * 1024) dataUrl = render(900, 0.65);
        if (dataUrl.length * 0.75 > 1.5 * 1024 * 1024) dataUrl = render(700, 0.55);
        resolve(dataUrl);
      } catch (err) { reject(err); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
    img.src = url;
  });
}

function ProductImage({ product, className }) {
  const image = primaryImageUrl(product);
  if (image) {
    return <img src={image} alt="" loading="lazy" className={className} />;
  }
  return (
    <span className={`flex items-center justify-center bg-tint text-primary ${className}`}>
      <IconImage className="h-8 w-8" />
    </span>
  );
}

/**
 * Selectable variants for a storefront product. List rows may be
 * variant-level (variantId/variantName/priceMinor/stock on the row)
 * or product-level with a variants array — normalize both, keeping
 * the list row's variant first so its id stays addable to the cart.
 */
export function storefrontVariants(product) {
  const variants = productVariants(product).filter((v) => v.id);
  const rowVariantId = product?.variantId || product?.variant_id || null;
  if (rowVariantId && !variants.some((v) => v.id === rowVariantId)) {
    variants.unshift({
      raw: product,
      id: rowVariantId,
      name: product.variantName || product.variant_name || '',
      sku: product.sku || '',
      priceMinor: productPriceMinor(product),
      stock: productStock(product),
      soldOut: isSoldOut(product),
    });
  }
  return variants;
}

/** Cart-shaped product for a chosen variant (or the row itself). */
export function toCartProduct(product, variant) {
  const chosen = variant || storefrontVariants(product)[0] || null;
  return {
    id: product?.productId || product?.shopProductId || product?.id || null,
    variantId: chosen?.id || product?.variantId || product?.variant_id || null,
    name: productDisplayName(product),
    variantName: chosen?.name || product?.variantName || product?.variant_name || '',
    priceMinor: chosen?.priceMinor ?? productPriceMinor(product) ?? 0,
    stock: chosen ? chosen.stock : productStock(product),
    imageUrl: primaryImageUrl(product),
  };
}

function categoryText(product, t) {
  const named = categoryName(product);
  if (named) return named;
  const value = categoryEnum(product);
  const label = CATEGORIES.find(([v]) => v === value)?.[1];
  return label ? t(label) : '';
}

export default function Storefront() {
  const { slug } = useParams();
  const { t } = useI18n();

  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [cartState, setCartState] = useState(() => ({ slug, items: loadCart(slug) }));
  const cart = cartState.slug === slug ? cartState.items : [];
  useEffect(() => {
    if (cartState.slug !== slug) setCartState({ slug, items: loadCart(slug) });
  }, [slug, cartState.slug]);
  useEffect(() => {
    if (cartState.slug !== slug) return;
    try { localStorage.setItem(`cosmatic-cart-${slug}`, JSON.stringify(cartState.items)); }
    catch { /* ignore */ }
  }, [cartState, slug]);
  const updateCart = useCallback((fn) => {
    setCartState((prev) => ({
      slug,
      items: fn(prev.slug === slug ? prev.items : loadCart(slug)),
    }));
  }, [slug]);
  const add = useCallback(
    (product, quantity = 1) => updateCart((c) => addToCart(c, product, quantity)),
    [updateCart]);

  const [view, setView] = useState('shop'); // shop | checkout | confirmed
  const [cartOpen, setCartOpen] = useState(false);
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [detail, setDetail] = useState(null); // {product, loading, error}

  async function openDetail(product) {
    setDetail({ product, loading: true, error: null });
    const id = product.productId || product.shopProductId || product.id;
    if (!id) {
      setDetail({ product, loading: false, error: null });
      return;
    }
    try {
      const res = await api.get(
        `/public/shops/${encodeURIComponent(slug)}/products/${encodeURIComponent(id)}`);
      const full = productFromResponse(res);
      setDetail((d) => (d && (d.product.id === product.id)
        ? { product: { ...product, ...full }, loading: false, error: null }
        : d));
    } catch (err) {
      setDetail((d) => (d && d.product.id === product.id
        ? { ...d, loading: false, error: err }
        : d));
    }
  }

  // Debounce search -> refetch page 1.
  useEffect(() => {
    const id = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 400);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({ page, limit: PAGE_LIMIT });
    if (search) qs.set('search', search);
    if (category) qs.set('category', category);
    api.get(`/public/shops/${encodeURIComponent(slug)}?${qs}`)
      .then((res) => {
        if (cancelled) return;
        setShop(res.shop);
        setProducts(productsFromResponse(res));
        setTotal(res.total ?? productsFromResponse(res).length);
        setError(null);
      })
      .catch((err) => { if (!cancelled) setError(err); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [slug, search, category, page, reloadKey]);

  const currency = shop?.currencyCode || 'MMK';
  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));
  const count = cartCount(cart);

  if (!shop && loading) return <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-5"><Loading /></main>;
  if (!shop && error?.status === 404) {
    return (
      <main className="mx-auto w-full max-w-md px-4 py-16 sm:px-5 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-tint text-primary">
          <IconStore className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-ink">{t('ဆိုင် မတွေ့ပါ')}</h1>
        <p className="mt-2 text-sm text-muted">
          {t('ဒီဆိုင် လင့်ခ် မမှန်ပါ သို့မဟုတ် ဆိုင် မရှိတော့ပါ။')}
        </p>
        <div className="mt-4 flex justify-center"><LangToggle /></div>
      </main>
    );
  }
  if (!shop && error) {
    return (
      <main className="mx-auto w-full max-w-md px-4 py-16 sm:px-5">
        <ErrorBox error={error} onRetry={() => setReloadKey((k) => k + 1)} />
      </main>
    );
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 sm:gap-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <p className={eyebrowCls}>COSMATIC</p>
            <h1 className="truncate text-lg font-semibold leading-tight text-ink">{shop.name}</h1>
          </div>
          <LangToggle />
          <ThemeToggle />
          <button
            type="button"
            aria-label={t('ဈေးခြင်း')}
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-line bg-surface text-primary"
            onClick={() => setCartOpen(true)}
          >
            <IconCart className="h-5 w-5" />
            {count > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-eyebrow font-semibold text-on-primary">
                {count}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-32 pt-5 sm:px-5">
        {view === 'confirmed' && confirmation ? (
          <Confirmation
            order={confirmation}
            currency={currency}
            onBack={() => { setConfirmation(null); setView('shop'); }}
          />
        ) : view === 'checkout' ? (
          <Checkout
            shop={shop}
            slug={slug}
            cart={cart}
            currency={currency}
            onBack={() => setView('shop')}
            onPlaced={(order) => {
              updateCart(() => []);
              setConfirmation(order);
              setView('confirmed');
            }}
          />
        ) : (
          <>
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
              <input
                className={`${inputCls} pl-10`}
                placeholder={t('ပစ္စည်း ရှာမယ်…')}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
            <div className="-mx-4 mt-3 flex snap-x gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
              {[['', 'အမျိုးအစား အားလုံး'], ...CATEGORIES].map(([value, label]) => (
                <button
                  key={value || 'all'}
                  type="button"
                  onClick={() => { setCategory(value); setPage(1); }}
                  className={category === value
                    ? 'min-h-11 shrink-0 snap-start whitespace-nowrap rounded-full bg-primary px-4 py-2 text-meta font-medium text-on-primary'
                    : 'min-h-11 shrink-0 snap-start whitespace-nowrap rounded-full border border-line bg-surface px-4 py-2 text-meta text-muted'}
                >
                  {t(label)}
                </button>
              ))}
            </div>

            {error && (
              <div className="mt-4">
                <ErrorBox error={error} onRetry={() => setReloadKey((k) => k + 1)} />
              </div>
            )}
            {loading && <Loading />}
            {!loading && !error && products.length === 0 && (
              <Empty text={t('ရှာတွေ့တဲ့ ပစ္စည်း မရှိပါ')} />
            )}
            {products.length > 0 && (
              <div className="mt-4 grid grid-cols-2 items-stretch gap-3 md:grid-cols-3 lg:grid-cols-4">
                {products.map((p) => {
                  const cartProduct = toCartProduct(p);
                  const inCart = cartProduct.variantId
                    ? cartQuantityOf(cart, cartProduct.variantId) : 0;
                  const stock = productStock(p);
                  const soldOut = isSoldOut(p);
                  const atCap = stock != null && inCart >= stock;
                  const tags = [...(p.skinTypes || p.skin_types || []),
                    ...(p.targetConcerns || p.target_concerns || [])].slice(0, 3);
                  const name = productDisplayName(p);
                  return (
                    <article key={cartProduct.variantId || p.id}
                      className={`${cardCls} flex h-full flex-col p-3`}>
                      <button type="button" className="relative block w-full text-left"
                        onClick={() => openDetail(p)}
                        aria-label={`${t('အသေးစိတ် ကြည့်မယ်')} — ${name}`}>
                        <ProductImage product={p}
                          className="aspect-square w-full rounded-control object-cover" />
                        {soldOut && (
                          <SoldOutBadge className="absolute left-2 top-2 shadow-sm" />
                        )}
                        <span className="mt-3 line-clamp-2 block min-h-11 text-sm font-medium leading-snug text-ink">
                          {name}
                        </span>
                      </button>
                      <p className="mt-0.5 h-5 truncate text-meta text-muted">
                        {cartProduct.variantName || '\u00a0'}
                      </p>
                      <div className="mt-2 flex min-h-6 items-start overflow-hidden">
                        <BrandCategoryChips product={p} categoryLabel={categoryText(p, t)} />
                      </div>
                      <span className="mt-2 flex min-h-12 flex-wrap content-start gap-1 overflow-hidden">
                          {tags.map((tag) => (
                            <span key={tag} className={`${chipCls} bg-tint text-primary`}>
                              {tagLabel(t, tag)}
                            </span>
                          ))}
                      </span>
                      <p className="mt-auto pt-2 text-sm font-semibold text-ink">
                        {formatMinor(productPriceMinor(p), currency)}
                      </p>
                      <p className="text-meta text-muted">
                        {soldOut ? t('ကုန်သွားပြီ') : `${t('လက်ကျန်')} ${stock ?? '—'}`}
                        {inCart > 0 && ` · ${t('ခြင်းထဲမှာ')} ${inCart}`}
                      </p>
                      <div className="mt-3 flex flex-col gap-2 min-[480px]:flex-row">
                        <button
                          type="button"
                          className={`${btnCls} min-w-0 flex-1 px-2 text-meta`}
                          disabled={soldOut || atCap || !cartProduct.variantId}
                          onClick={() => add(cartProduct)}
                        >
                          <IconCart className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            {soldOut ? t('ကုန်သွားပြီ') : t('ခြင်းထဲ ထည့်မယ်')}
                          </span>
                        </button>
                        <button type="button" className={`${btnGhostCls} shrink-0 px-3 text-meta`}
                          onClick={() => openDetail(p)}>
                          {t('အသေးစိတ်')}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {totalPages > 1 && (
              <div className="mt-5 flex items-center justify-center gap-3">
                <button type="button" className={btnGhostCls} disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  <IconChevronRight className="h-4 w-4 rotate-180" />
                  {t('အရင်')}
                </button>
                <span className="text-sm text-muted">
                  {t('စာမျက်နှာ')} {page} / {totalPages}
                </span>
                <button type="button" className={btnGhostCls} disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  {t('နောက်')}
                  <IconChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {detail && (
        <ProductDetail
          key={detail.product.id || detail.product.productId}
          product={detail.product}
          loading={detail.loading}
          error={detail.error}
          currency={currency}
          cart={cart}
          onAdd={add}
          onClose={() => setDetail(null)}
        />
      )}

      {cartOpen && (
        <CartDrawer
          cart={cart}
          currency={currency}
          onClose={() => setCartOpen(false)}
          onQuantity={(variantId, qty) => updateCart((c) => setCartQuantity(c, variantId, qty))}
          onRemove={(variantId) => updateCart((c) => removeFromCart(c, variantId))}
          onCheckout={() => { setCartOpen(false); setView('checkout'); }}
        />
      )}

      <button
        type="button"
        aria-label={t('AI အကြံပေး')}
        className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 z-30 flex h-14 w-14 items-center justify-center gap-2 rounded-full bg-primary text-sm font-medium text-on-primary shadow-lg sm:right-5 sm:w-auto sm:px-4"
        onClick={() => setAdvisorOpen(true)}
      >
        <IconSparkles className="h-5 w-5" />
        <span className="hidden sm:inline">{t('AI အကြံပေး')}</span>
      </button>
      {advisorOpen && (
        <Advisor
          slug={slug}
          currency={currency}
          cart={cart}
          onAdd={add}
          onClose={() => setAdvisorOpen(false)}
        />
      )}
    </div>
  );
}

function DetailSection({ title, children }) {
  if (!children) return null;
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <div className="mt-1 whitespace-pre-line text-sm text-muted">{children}</div>
    </div>
  );
}

function ProductDetail({ product, loading, error, currency, cart, onAdd, onClose }) {
  const { t } = useI18n();
  const variants = storefrontVariants(product);
  const [variantId, setVariantId] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const selected = variants.find((v) => v.id === variantId)
    || variants.find((v) => !v.soldOut)
    || variants[0]
    || null;
  const name = productDisplayName(product, t('ပစ္စည်း အသေးစိတ်'));
  const soldOut = explicitSoldOut(product) ?? (selected ? selected.soldOut : isSoldOut(product));
  const stock = selected ? selected.stock : productStock(product);
  const inCart = selected ? cartQuantityOf(cart, selected.id) : 0;
  const remaining = stock == null ? null : Math.max(0, stock - inCart);
  const tags = [...(product.skinTypes || product.skin_types || []),
    ...(product.targetConcerns || product.target_concerns || [])];

  function chooseVariant(variant) {
    setVariantId(variant.id);
    setQuantity(1);
    setAdded(false);
  }

  return (
    <Modal title={name} onClose={onClose}>
      <div className="relative">
        <ImageGallery images={productImages(product)} name={name} />
        {soldOut && <SoldOutBadge className="absolute left-3 top-3 shadow-sm" />}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <BrandCategoryChips product={product} categoryLabel={categoryText(product, t)} />
        {tags.map((tag) => (
          <span key={tag} className={`${chipCls} bg-tint text-primary`}>
            {tagLabel(t, tag)}
          </span>
        ))}
      </div>
      {loading && <Loading />}
      {error && (
        <p className="mt-3 text-sm text-warning">
          {t('အသေးစိတ် ဖတ်လို့မရပါ — အခြေခံအချက်အလက်ပဲ ပြထားပါတယ်')}
        </p>
      )}
      <DetailSection title={t('ဖော်ပြချက်')}>{productDescription(product)}</DetailSection>
      <DetailSection title={t('အဓိကပါဝင်ပစ္စည်း')}>
        {productIngredients(product).join(', ')}
      </DetailSection>
      <DetailSection title={t('အသုံးပြုနည်း')}>{productHowToUse(product)}</DetailSection>
      <DetailSection title={t('သတိပြုရန်')}>{productWarnings(product)}</DetailSection>

      <div className="mt-5 border-t border-line pt-4">
        {variants.length > 1 && (
          <>
            <p className="text-sm font-semibold text-ink">{t('Variant ရွေးပါ')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {variants.map((v) => (
                <button key={v.id} type="button" disabled={v.soldOut}
                  aria-pressed={selected?.id === v.id}
                  onClick={() => chooseVariant(v)}
                  className={`min-h-11 rounded-control border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40 ${
                    selected?.id === v.id
                      ? 'border-brand bg-tint font-medium text-primary'
                      : 'border-line bg-surface text-ink'}`}>
                  {v.name || 'Variant'}
                  {v.priceMinor !== null && ` · ${formatMinor(v.priceMinor, currency)}`}
                  {v.soldOut && ` · ${t('ကုန်သွားပြီ')}`}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-lg font-semibold text-ink">
              {formatMinor(selected?.priceMinor ?? productPriceMinor(product), currency)}
            </p>
            <p className="text-meta text-muted">
              {soldOut ? t('ကုန်သွားပြီ') : `${t('လက်ကျန်')} ${stock ?? '—'}`}
              {inCart > 0 && ` · ${t('ခြင်းထဲမှာ')} ${inCart}`}
            </p>
          </div>
          <div className="flex items-center gap-2" aria-label={t('အရေအတွက်')}>
            <button type="button" aria-label="-" className={`${btnGhostCls} h-11 w-11 px-0`}
              disabled={soldOut || quantity <= 1}
              onClick={() => { setQuantity((q) => Math.max(1, q - 1)); setAdded(false); }}>
              <IconMinus className="h-4 w-4" />
            </button>
            <span className="min-w-8 text-center text-sm font-medium">{quantity}</span>
            <button type="button" aria-label="+" className={`${btnGhostCls} h-11 w-11 px-0`}
              disabled={soldOut || (remaining !== null && quantity >= remaining)}
              onClick={() => { setQuantity((q) => q + 1); setAdded(false); }}>
              <IconPlus className="h-4 w-4" />
            </button>
          </div>
        </div>
        <button type="button" className={`${btnCls} mt-4 w-full`}
          disabled={soldOut || !selected || (remaining !== null && remaining <= 0)}
          onClick={() => {
            onAdd(toCartProduct(product, selected), quantity);
            setAdded(true);
          }}>
          <IconCart className="h-4 w-4" />
          {soldOut ? t('ကုန်သွားပြီ') : t('ခြင်းထဲ ထည့်မယ်')}
        </button>
        {added && (
          <p className="mt-2 flex items-center gap-2 text-sm text-success">
            <IconCheck className="h-4 w-4" />
            {t('ခြင်းထဲ ထည့်ပြီးပြီ')}
          </p>
        )}
      </div>
    </Modal>
  );
}

function CartDrawer({ cart, currency, onClose, onQuantity, onRemove, onCheckout }) {
  const { t } = useI18n();
  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={t('ဈေးခြင်း')}>
      <button type="button" aria-label={t('ပိတ်မယ်')} className="absolute inset-0 bg-ink/40" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-surface shadow-xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className={sectionTitleCls}>{t('ဈေးခြင်း')}</h2>
          <button type="button" aria-label={t('ပိတ်မယ်')} onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-background">
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          {cart.length === 0 && <Empty text={t('ဈေးခြင်း ဗလာ ဖြစ်နေပါတယ်')} />}
          <ul className="divide-y divide-line">
            {cart.map((item) => (
              <li key={item.variantId} className="flex gap-3 py-4">
                <ProductImage product={item}
                  className="h-16 w-16 shrink-0 rounded-control object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{item.name}</p>
                  {item.variantName && (
                    <p className="truncate text-meta text-muted">{item.variantName}</p>
                  )}
                  <p className="mt-0.5 text-sm font-semibold text-ink">
                    {formatMinor(item.priceMinor, currency)}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <button type="button" aria-label="-" className={`${btnGhostCls} w-11 px-0`}
                      onClick={() => onQuantity(item.variantId, item.quantity - 1)}>
                      <IconMinus className="h-4 w-4" />
                    </button>
                    <span className="min-w-6 text-center text-sm font-medium">{item.quantity}</span>
                    <button type="button" aria-label="+" className={`${btnGhostCls} w-11 px-0`}
                      disabled={item.stock != null && item.quantity >= item.stock}
                      onClick={() => onQuantity(item.variantId, item.quantity + 1)}>
                      <IconPlus className="h-4 w-4" />
                    </button>
                    <button type="button" aria-label={t('ဖယ်မယ်')}
                      className="ml-auto flex h-11 w-11 items-center justify-center rounded-control text-danger hover:bg-danger-soft/50"
                      onClick={() => onRemove(item.variantId)}>
                      <IconTrash className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <span className="shrink-0 text-sm font-medium text-ink">
                  {formatMinor(item.priceMinor * item.quantity, currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
        {cart.length > 0 && (
          <div className="border-t border-line px-5 py-4">
            <div className="mb-3 flex items-center justify-between text-sm">
              <span className="text-muted">{t('စုစုပေါင်း')}</span>
              <span className="text-base font-semibold text-ink">
                {formatMinor(cartSubtotal(cart), currency)}
              </span>
            </div>
            <button type="button" className={`${btnCls} w-full`} onClick={onCheckout}>
              {t('ငွေချေရန် ဆက်သွားမယ်')}
            </button>
            <button type="button" className={`${btnGhostCls} mt-2 w-full`} onClick={onClose}>
              {t('ဆက်ဝယ်မယ်')}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

function Checkout({ shop, slug, cart, currency, onBack, onPlaced }) {
  const { t } = useI18n();
  const paymentInfo = shop.paymentInfo || {};
  const [form, setForm] = useState({ name: '', phone: '', address: '', note: '' });
  const [method, setMethod] = useState(() => (
    paymentInfo.kbzpay ? 'kbzpay' : paymentInfo.wavepay ? 'wavepay' : 'cod'
  ));
  const [slip, setSlip] = useState(null);
  const [slipBusy, setSlipBusy] = useState(false);
  const { busy, error, run, setError } = useSubmit();
  // One Idempotency-Key per checkout attempt: retrying the same
  // order reuses it (no duplicate order); editing the order is a
  // new attempt with a fresh key.
  const attemptKeys = useRef(createAttemptKeyTracker());
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const account = method === 'kbzpay' ? paymentInfo.kbzpay
    : method === 'wavepay' ? paymentInfo.wavepay : null;

  const methods = [
    ['kbzpay', 'KBZPay'],
    ['wavepay', 'WavePay'],
    ['cod', t('ပစ္စည်းရောက်မှ ငွေချေ (COD)')],
  ];

  async function onSlipFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(new Error(t('ပုံ ဖိုင် ရွေးပါ')));
      return;
    }
    setSlipBusy(true);
    try {
      setSlip(await fileToSlipDataUrl(file));
      setError(null);
    } catch {
      setError(new Error(t('slip ပုံ ဖတ်လို့မရပါ')));
    } finally {
      setSlipBusy(false);
    }
  }

  function submit(e) {
    e.preventDefault();
    const fail = (msg) => run(async () => { throw new Error(msg); });
    if (cart.length === 0) return fail(t('ခြင်းထဲမှာ ပစ္စည်း မရှိပါ'));
    if (!form.name.trim()) return fail(t('အမည် ထည့်ပါ'));
    if (form.phone.replace(/\D/g, '').length < 7) return fail(t('ဖုန်းနံပါတ် မှန်မှန် ထည့်ပါ'));
    if (!form.address.trim()) return fail(t('လိပ်စာ ထည့်ပါ'));
    if (method !== 'cod' && !account) {
      return fail(t('ဒီနည်းလမ်းအတွက် ဆိုင်က အကောင့် မသတ်မှတ်ရသေးပါ'));
    }
    if (method !== 'cod' && !slip) return fail(t('ငွေလွှဲ slip ပုံ တင်ပါ'));
    const body = {
      customerName: form.name.trim(),
      customerPhone: form.phone.trim(),
      shippingAddress: form.address.trim(),
      ...(form.note.trim() ? { customerNote: form.note.trim() } : {}),
      paymentMethod: method,
      items: cart.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      ...(method !== 'cod' && slip ? { paymentSlip: slip } : {}),
    };
    return run(async () => {
      const res = await api.post(`/public/shops/${encodeURIComponent(slug)}/orders`, body,
        { idempotencyKey: attemptKeys.current.keyFor(JSON.stringify(body)) });
      attemptKeys.current.reset();
      onPlaced({ ...res.order, paymentMethod: method });
    });
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <button type="button" onClick={onBack}
        className="inline-flex items-center gap-1 text-sm font-medium text-brand">
        <IconChevronRight className="h-4 w-4 rotate-180" />
        {t('ဆိုင်သို့ ပြန်သွားမယ်')}
      </button>
      <h2 className={sectionTitleCls}>{t('အော်ဒါ အချက်အလက်')}</h2>

      <section className={cardCls}>
        <ul className="divide-y divide-line text-sm">
          {cart.map((item) => (
            <li key={item.variantId} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0 truncate text-ink">
                {item.name}{item.variantName ? ` — ${item.variantName}` : ''} × {item.quantity}
              </span>
              <span className="shrink-0 font-medium text-ink">
                {formatMinor(item.priceMinor * item.quantity, currency)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t border-line pt-3 text-sm">
          <span className="text-muted">{t('စုစုပေါင်း')}</span>
          <span className="text-base font-semibold text-ink">
            {formatMinor(cartSubtotal(cart), currency)}
          </span>
        </div>
        {cart.length === 0 && <Empty text={t('ဈေးခြင်း ဗလာ ဖြစ်နေပါတယ်')} />}
      </section>

      <form className={`${cardCls} space-y-3`} onSubmit={submit}>
        <Field label={t('ဝယ်သူ အမည်')}>
          <input className={inputCls} required value={form.name} onChange={set('name')}
            autoComplete="name" />
        </Field>
        <Field label={t('ဖုန်းနံပါတ်')}>
          <input className={inputCls} required type="tel" value={form.phone} onChange={set('phone')}
            autoComplete="tel" placeholder="09…" />
        </Field>
        <Field label={t('ပို့ဆောင်မည့် လိပ်စာ')}>
          <textarea className={`${inputCls} h-auto min-h-20 py-2.5`} required
            value={form.address} onChange={set('address')} autoComplete="street-address" />
        </Field>
        <Field label={t('မှတ်ချက် (မထည့်လည်းရ)')}>
          <input className={inputCls} value={form.note} onChange={set('note')} />
        </Field>

        <fieldset>
          <legend className="mb-1 block text-meta font-medium text-ink">
            {t('ငွေပေးချေနည်း')}
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {methods.map(([value, label]) => (
              <label key={value}
                className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-control border px-3 py-2 text-sm ${
                  method === value
                    ? 'border-brand bg-tint font-medium text-primary'
                    : 'border-line bg-surface text-ink'}`}>
                <input type="radio" name="paymentMethod" value={value}
                  checked={method === value} onChange={() => setMethod(value)} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        {method !== 'cod' && (
          <div className="space-y-3 rounded-control bg-tint/60 p-4">
            {account ? (
              <div className="text-sm">
                <p className="text-muted">{t('ငွေလွှဲရန် အကောင့်')}</p>
                <p className="mt-1 font-medium text-ink">
                  {t('အကောင့်အမည်')}: {account.name}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{account.phone}</span>
                  <CopyButton text={account.phone} />
                </div>
              </div>
            ) : (
              <p className="text-sm text-warning">
                {t('ဒီနည်းလမ်းအတွက် ဆိုင်က အကောင့် မသတ်မှတ်ရသေးပါ')}
              </p>
            )}
            <div>
              <span className="mb-1 block text-meta font-medium text-ink">
                {t('ငွေလွှဲ slip ပုံ တင်မယ်')}
              </span>
              {slip ? (
                <div className="space-y-2">
                  <img src={slip} alt={t('ငွေလွှဲ slip')}
                    className="max-h-64 w-auto rounded-control border border-line object-contain" />
                  <label className={`${btnGhostCls} cursor-pointer`}>
                    {t('slip ပြန်ရွေးမယ်')}
                    <input type="file" accept="image/*" className="hidden" onChange={onSlipFile} />
                  </label>
                </div>
              ) : (
                <label className={`${btnGhostCls} cursor-pointer`}>
                  {slipBusy ? t('ခဏစောင့်ပါ…') : t('slip ပုံ ရွေးပါ')}
                  <input type="file" accept="image/*" className="hidden"
                    disabled={slipBusy} onChange={onSlipFile} />
                </label>
              )}
            </div>
          </div>
        )}

        <SubmitFeedback error={error} />
        <button className={`${btnCls} w-full`} disabled={busy || slipBusy || cart.length === 0}>
          {busy ? t('အော်ဒါ တင်နေပါတယ်…') : t('အော်ဒါ တင်မယ်')}
        </button>
      </form>
    </div>
  );
}

function Confirmation({ order, currency, onBack }) {
  const { t } = useI18n();
  const cur = order.currencyCode || currency;
  return (
    <div className="mx-auto w-full max-w-md py-10 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-tint text-primary">
        <IconCheck className="h-7 w-7" />
      </span>
      <h2 className="mt-4 text-xl font-semibold text-ink">{t('ကျေးဇူးတင်ပါတယ်')}</h2>
      <p className="mt-1 text-sm text-muted">{t('အော်ဒါ ရရှိပြီးပါပြီ')}</p>
      <section className={`${cardCls} mt-5 text-left`}>
        <dl className="divide-y divide-line text-sm">
          <div className="flex items-center justify-between py-3">
            <dt className="text-muted">{t('အော်ဒါ နံပါတ်')}</dt>
            <dd className="font-semibold text-ink">{order.orderNumber}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-muted">{t('စုစုပေါင်း')}</dt>
            <dd className="font-semibold text-ink">{formatMinor(order.totalMinor, cur)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-muted">
          {order.paymentMethod && order.paymentMethod !== 'cod'
            ? t('ဆိုင်က ငွေလွှဲ slip ကို စစ်ဆေးပြီး အတည်ပြုပေးပါမယ်။')
            : t('ဆိုင်က အော်ဒါကို အတည်ပြုပြီး ဆက်သွယ်ပေးပါမယ်။')}
        </p>
      </section>
      <button type="button" className={`${btnCls} mt-5 w-full`} onClick={onBack}>
        {t('ဆိုင်သို့ ပြန်သွားမယ်')}
      </button>
    </div>
  );
}

function Advisor({ slug, currency, cart, onAdd, onClose }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([
    { role: 'assistant', content: WELCOME, products: [] },
  ]);
  const [input, setInput] = useState('');
  const { busy, error, run } = useSubmit();
  const bottomRef = useRef(null);

  async function send(text) {
    const message = text.trim();
    if (!message || busy) return;
    setInput('');
    setMessages((arr) => [...arr, { role: 'user', content: message, products: [] }]);
    await run(async () => {
      const res = await api.post(`/public/shops/${encodeURIComponent(slug)}/assistant`, { message });
      setMessages((arr) => [
        ...arr,
        { role: 'assistant', content: res.reply, products: res.products || [] },
      ]);
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
    });
  }

  const displayContent = (m, i) => {
    if (i === 0 && m.role === 'assistant') return t(m.content);
    if (m.role === 'user' && QUICK_PROMPTS.includes(m.content)) return t(m.content);
    return m.content;
  };

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={t('AI အကြံပေး')}>
      <button type="button" aria-label={t('ပိတ်မယ်')} className="absolute inset-0 bg-ink/40" onClick={onClose} />
      <section className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-card bg-surface shadow-xl sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[420px] sm:rounded-card">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className={`flex items-center gap-2 ${sectionTitleCls}`}>
            <IconSparkles className="h-5 w-5 text-primary" />
            {t('AI အကြံပေး')}
          </h2>
          <button type="button" aria-label={t('ပိတ်မယ်')} onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-background">
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <div className="flex gap-2 overflow-x-auto px-4 pt-3">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} type="button" disabled={busy} onClick={() => send(q)}
              className="min-h-11 shrink-0 whitespace-nowrap rounded-full bg-tint px-4 py-2 text-meta font-medium text-primary disabled:opacity-40">
              {t(q)}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {messages.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
              <div className={`max-w-[92%] rounded-card p-4 text-sm ${
                m.role === 'user' ? 'border border-line bg-surface text-ink' : 'bg-tint text-ink'}`}>
                <p className="whitespace-pre-line">{displayContent(m, i)}</p>
                {m.products?.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {m.products.map((p) => {
                      const cartProduct = toCartProduct(p);
                      const stock = productStock(p);
                      const soldOut = isSoldOut(p);
                      const inCart = cartProduct.variantId
                        ? cartQuantityOf(cart, cartProduct.variantId) : 0;
                      const atCap = stock != null && inCart >= stock;
                      return (
                        <div key={cartProduct.variantId || p.id}
                          className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
                          <ProductImage product={p}
                            className="h-14 w-14 shrink-0 rounded-control object-cover" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-ink">
                              {productDisplayName(p)}
                            </p>
                            <p className="font-semibold text-ink">
                              {formatMinor(productPriceMinor(p), currency)}
                              <span className="font-normal text-muted">
                                {' '}· {soldOut
                                  ? t('ကုန်သွားပြီ')
                                  : stock != null ? `${t('လက်ကျန်')} ${stock}` : ''}
                              </span>
                            </p>
                          </div>
                          {cartProduct.variantId && (
                            <button type="button" disabled={soldOut || atCap}
                              className={`${btnCls} shrink-0 px-3 text-meta`}
                              onClick={() => onAdd(cartProduct)}>
                              <IconCart className="h-4 w-4" />
                              {soldOut ? t('ကုန်သွားပြီ') : t('ခြင်းထဲ ထည့်မယ်')}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && <p className="text-sm text-muted">{t('ရှာနေပါတယ်…')}</p>}
          <SubmitFeedback error={error} />
          <div ref={bottomRef} />
        </div>
        <form className="flex gap-2 border-t border-line p-3"
          onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <input
            className={`${inputCls} min-w-0 flex-1`}
            placeholder={t('ဥပမာ — ဝက်ခြံအတွက် ၃ သောင်းအောက်')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button className={`${btnCls} shrink-0 px-4`} disabled={busy || !input.trim()}>
            <IconSend className="h-4 w-4" />
            {t('မေးမယ်')}
          </button>
        </form>
      </section>
    </div>
  );
}
