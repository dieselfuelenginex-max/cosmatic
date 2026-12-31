import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, createAttemptKeyTracker } from '../lib/api.js';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from '../lib/money.js';
import {
  PAYMENT_METHOD_LABEL_KEY, buildCheckoutClaim, checkoutAmountDue,
  enabledValidPaymentMethods, paymentMethodsFromShop, promoPreviewAmounts,
} from '../lib/payment-methods.js';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import {
  addToCart, cartCount, cartQuantityOf, cartSubtotal,
  removeFromCart, setCartQuantity,
} from '../lib/cart.js';
import { CATEGORIES } from './Products.jsx';
import {
  BrandLogo, ErrorBox, Field, Loading, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, useSubmit,
} from '../components/ui.jsx';
import {
  IconAlert, IconCart, IconCheck, IconChevronRight, IconCopy, IconImage,
  IconMinus, IconPlus, IconSearch, IconSend, IconShield, IconSparkles,
  IconStar, IconStore, IconTrash, IconTruck, IconX,
} from '../components/icons.jsx';
import {
  BrandCategoryChips, ImageGallery, Modal, SoldOutBadge,
} from '../components/catalog-ui.jsx';
import {
  brandName, categoryEnum, categoryName, explicitSoldOut, isSoldOut, primaryImageUrl, productDescription,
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

/* v3 interaction states (mockup: loading / empty / success / offline).
   Visual only — no data or cart logic lives here. */
function useOnline() {
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

function OfflineBanner() {
  const { t } = useI18n();
  if (useOnline()) return null;
  return (
    <div role="alert" className="flex items-center gap-3 rounded-card border border-warning-soft bg-warning-soft/60 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-warning-soft text-warning">
        <IconAlert className="h-5 w-5" />
      </span>
      <p className="min-w-0 text-sm leading-relaxed text-ink">
        <b className="font-extrabold">{t('အင်တာနက် ပြတ်နေပါတယ်')}</b>
        {' — '}{t('ပြန်ချိတ်မိရင် ဆက်လုပ်နိုင်ပါတယ်')}
      </p>
    </div>
  );
}

function ProductSkeletonGrid() {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('ခဏစောင့်ပါ…')}
      className="grid grid-cols-2 items-stretch gap-3 md:grid-cols-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} aria-hidden="true"
          className="overflow-hidden rounded-card border border-line bg-surface">
          <div className="h-[108px] bg-line/50 motion-safe:animate-pulse sm:aspect-square sm:h-auto" />
          <div className="flex h-full flex-col p-3">
            <div className="h-3 w-2/5 rounded-full bg-line/60 motion-safe:animate-pulse" />
            <div className="mt-2.5 h-3.5 w-full rounded-full bg-line/50 motion-safe:animate-pulse" />
            <div className="mt-2 h-3.5 w-3/5 rounded-full bg-line/40 motion-safe:animate-pulse" />
            <div className="mt-4 h-4 w-1/2 rounded-full bg-line/60 motion-safe:animate-pulse" />
            <div className="mt-3 h-12 w-full rounded-control bg-line/40 motion-safe:animate-pulse" />
          </div>
        </div>
      ))}
      <span className="sr-only">{t('ခဏစောင့်ပါ…')}</span>
    </div>
  );
}

function EmptyState({ text, action }) {
  return (
    <div className="rounded-card border border-line bg-surface px-5 py-10 text-center">
      <span className="mx-auto flex h-[58px] w-[58px] items-center justify-center rounded-full bg-tint text-brand">
        <IconSearch className="h-6 w-6" />
      </span>
      <p className="mx-auto mt-4 max-w-xs text-sm leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

/** Real rating only: shown solely when the payload carries one. */
function productRating(p) {
  const rating = Number(p?.rating ?? p?.averageRating ?? p?.average_rating);
  const reviews = Number(p?.reviewCount ?? p?.review_count ?? p?.reviewsCount);
  if (!Number.isFinite(rating) || rating <= 0) return null;
  return { rating, reviews: Number.isFinite(reviews) && reviews > 0 ? reviews : null };
}

/** Real compare-at price only, and only when above the selling price. */
function compareAtMinor(p, priceMinor) {
  const raw = p?.compareAtPriceMinor ?? p?.compare_at_price_minor
    ?? p?.originalPriceMinor ?? p?.original_price_minor;
  const value = Number(raw);
  return Number.isFinite(value) && priceMinor != null && value > priceMinor ? value : null;
}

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
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const add = useCallback((product, quantity = 1) => {
    updateCart((c) => addToCart(c, product, quantity));
    setToast(product?.name || '');
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, [updateCart]);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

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

  if (!shop && loading) {
    return (
      <main className="mx-auto w-full max-w-6xl space-y-5 px-5 py-6">
        <div aria-hidden="true" className="space-y-2.5">
          <div className="h-7 w-52 max-w-full rounded-full bg-line/60 motion-safe:animate-pulse" />
          <div className="h-3.5 w-72 max-w-full rounded-full bg-line/40 motion-safe:animate-pulse" />
        </div>
        <div aria-hidden="true" className="h-[50px] rounded-control border border-line bg-surface motion-safe:animate-pulse" />
        <ProductSkeletonGrid />
      </main>
    );
  }
  if (!shop && error?.status === 404) {
    return (
      <main className="mx-auto w-full max-w-md px-5 pb-16 pt-24 text-center">
        <HeaderControls corner />
        <span className="mx-auto flex h-[58px] w-[58px] items-center justify-center rounded-full bg-tint text-brand">
          <IconStore className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-[23px] font-extrabold leading-tight tracking-tight text-ink">{t('ဆိုင် မတွေ့ပါ')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {t('ဒီဆိုင် လင့်ခ် မမှန်ပါ သို့မဟုတ် ဆိုင် မရှိတော့ပါ။')}
        </p>
      </main>
    );
  }
  if (!shop && error) {
    return (
      <main className="mx-auto w-full max-w-md space-y-5 px-5 py-16">
        <OfflineBanner />
        <ErrorBox error={error} onRetry={() => setReloadKey((k) => k + 1)} />
      </main>
    );
  }

  // Real shop data only: tagline/payment/hero render when present.
  const tagline = shop.description || shop.tagline || '';
  // Only enabled, usable methods are advertised (explicit empty
  // paymentMethods = none; legacy paymentInfo only as fallback).
  const offeredMethods = enabledValidPaymentMethods(paymentMethodsFromShop(shop).methods);
  const codOffered = offeredMethods.some((m) => m.method === 'cod');
  const payMethods = [...new Set(offeredMethods
    .filter((m) => m.method !== 'cod')
    .map((m) => t(PAYMENT_METHOD_LABEL_KEY[m.method])))].join(' · ');
  const bannerUrl = shop.bannerUrl || shop.banner_url || null;
  const hero = (!bannerUrl && !search && !category && page === 1)
    ? products.find((p) => !isSoldOut(p) && primaryImageUrl(p)) || null
    : null;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-background/95 backdrop-blur">
        <div className="mx-auto flex min-h-[60px] max-w-6xl items-center gap-2 px-4 py-2 sm:gap-3 sm:px-5">
          {(shop.logoUrl || shop.logo_url) ? (
            <img src={shop.logoUrl || shop.logo_url} alt=""
              className="h-10 w-10 shrink-0 rounded-full border border-line bg-surface object-cover sm:h-12 sm:w-12" />
          ) : (
            <span aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime text-base font-extrabold text-primary-deep sm:h-12 sm:w-12">
              {(shop.name || 'C').trim().charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="hidden items-center gap-1.5 text-[8.5px] font-bold uppercase leading-tight tracking-[0.24em] text-faint sm:flex">
              <BrandLogo size={16} /> GLOVERA
            </p>
            <h1 className="truncate text-lg font-extrabold leading-[1.3] tracking-tight text-ink sm:text-[25px]">
              {shop.name}
            </h1>
            {tagline && (
              <p className="mt-0.5 hidden truncate text-meta leading-relaxed text-muted sm:block">{tagline}</p>
            )}
          </div>
          <HeaderControls />
          <button
            type="button"
            aria-label={`${t('ဈေးခြင်း')}${count > 0 ? ` · ${count}` : ''}`}
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-primary"
            onClick={() => setCartOpen(true)}
          >
            <IconCart className="h-[21px] w-[21px]" />
            {count > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-surface bg-danger px-1 text-eyebrow font-extrabold text-surface">
                {count}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-32 pt-4 sm:px-5 sm:pt-5">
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
          <div className="space-y-4">
            <OfflineBanner />
            {bannerUrl && !search && !category && page === 1 && (
              <section className="overflow-hidden rounded-[20px] border border-line bg-surface">
                <img src={bannerUrl} alt={shop.name}
                  className="aspect-[16/6] w-full object-cover sm:aspect-[16/5]" />
              </section>
            )}
            <div className="flex flex-wrap gap-x-3.5 gap-y-2 text-meta font-semibold text-muted">
              {codOffered && (
                <span className="inline-flex items-center gap-1.5">
                  <IconCheck className="h-[15px] w-[15px] text-brand" />
                  {t('ပစ္စည်းရောက်မှ ငွေချေ (COD)')}
                  <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-extrabold text-success">
                    {t('အခမဲ့ (FREE)')}
                  </span>
                </span>
              )}
              {payMethods && (
                <span className="inline-flex items-center gap-1.5">
                  <IconShield className="h-[15px] w-[15px] text-brand" />
                  {payMethods}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <IconTruck className="h-[15px] w-[15px] text-brand" />
                {total} {t('ပစ္စည်းများ')}
              </span>
            </div>
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-faint" />
              <input
                className={`${inputCls} h-12 border-line-strong pl-10`}
                placeholder={t('ပစ္စည်း ရှာမယ်…')}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
            {hero && (
              <section className="relative overflow-hidden rounded-[20px] bg-primary-deep p-5 text-white">
                <span aria-hidden="true"
                  className="pointer-events-none absolute -right-16 -top-24 h-52 w-52 rounded-full bg-lime/20 blur-2xl" />
                <div className="relative flex items-center justify-between gap-3.5">
                  <div className="min-w-0">
                    <p className="text-eyebrow font-bold uppercase tracking-[0.13em] text-lime">
                      {brandName(hero) || t('ပစ္စည်းများ')}
                    </p>
                    <p className="mt-1.5 line-clamp-2 max-w-[260px] text-[19px] font-extrabold leading-[1.3] tracking-tight">
                      {productDisplayName(hero)}
                    </p>
                    <p className="mt-1.5 text-meta text-white/80">
                      {formatMinor(productPriceMinor(hero), currency)}
                      {productStock(hero) != null && ` · ${t('လက်ကျန်')} ${productStock(hero)}`}
                    </p>
                    <button type="button" onClick={() => openDetail(hero)}
                      className="mt-3.5 inline-flex min-h-11 items-center gap-1.5 rounded-control bg-lime px-4 text-sm font-extrabold text-primary-deep">
                      {t('အသေးစိတ် ကြည့်မယ်')}
                      <IconChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <img src={primaryImageUrl(hero)} alt="" loading="lazy"
                    className="h-28 w-[92px] shrink-0 rounded-card object-cover sm:h-32 sm:w-28" />
                </div>
              </section>
            )}
            <div className="-mx-4 flex snap-x gap-1.5 overflow-x-auto px-4 pb-1.5 sm:-mx-5 sm:px-5 [mask-image:linear-gradient(90deg,#000_88%,transparent)] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:[mask-image:none]">
              {[['', 'အမျိုးအစား အားလုံး'], ...CATEGORIES].map(([value, label]) => (
                <button
                  key={value || 'all'}
                  type="button"
                  aria-pressed={category === value}
                  onClick={() => { setCategory(value); setPage(1); }}
                  className={category === value
                    ? 'flex min-h-11 shrink-0 snap-start items-center whitespace-nowrap rounded-full border border-primary bg-primary px-3.5 py-2 text-[13px] font-semibold leading-[1.35] text-on-primary'
                    : 'flex min-h-11 shrink-0 snap-start items-center whitespace-nowrap rounded-full border border-line-strong bg-surface px-3.5 py-2 text-[13px] font-semibold leading-[1.35] text-muted'}
                >
                  {t(label)}
                </button>
              ))}
            </div>

            {error && (
              <ErrorBox error={error} onRetry={() => setReloadKey((k) => k + 1)} />
            )}
            {loading && products.length === 0 && <ProductSkeletonGrid />}
            {!loading && !error && products.length === 0 && (
              <EmptyState text={t('ရှာတွေ့တဲ့ ပစ္စည်း မရှိပါ')}
                action={(search || category) ? (
                  <button type="button" className={btnCls}
                    onClick={() => { setSearchInput(''); setSearch(''); setCategory(''); setPage(1); }}>
                    {t('အမျိုးအစား အားလုံး')}
                  </button>
                ) : null} />
            )}
            {products.length > 0 && (
              <div className="grid grid-cols-2 items-stretch gap-3 md:grid-cols-3 lg:grid-cols-4">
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
                  const brand = brandName(p);
                  const cat = categoryText(p, t);
                  const rating = productRating(p);
                  const price = productPriceMinor(p);
                  const compareAt = compareAtMinor(p, price);
                  const low = !soldOut && stock != null && stock > 0 && stock <= 5;
                  return (
                    <article key={cartProduct.variantId || p.id}
                      className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface">
                      <button type="button" className="relative block w-full shrink-0 text-left"
                        onClick={() => openDetail(p)}
                        aria-label={`${t('အသေးစိတ် ကြည့်မယ်')} — ${name}`}>
                        <ProductImage product={p}
                          className="aspect-square w-full max-h-[108px] object-cover sm:max-h-none" />
                        {soldOut ? (
                          <span className="absolute inset-0 flex items-center justify-center bg-background/70">
                            <SoldOutBadge className="shadow-sm" />
                          </span>
                        ) : low ? (
                          <span className={`${chipCls} absolute left-2.5 top-2.5 bg-warning-soft font-bold text-warning shadow-sm`}>
                            {t('လက်ကျန်')} {stock}
                          </span>
                        ) : inCart > 0 ? (
                          <span className={`${chipCls} absolute left-2.5 top-2.5 bg-success-soft font-bold text-success shadow-sm`}>
                            {t('ခြင်းထဲမှာ')} {inCart}
                          </span>
                        ) : null}
                      </button>
                      <div className="flex h-full flex-col p-3">
                        <p className="truncate text-[10.5px] font-extrabold uppercase leading-relaxed tracking-[0.11em] text-faint">
                          {brand || cat || '\u00a0'}
                        </p>
                        <button type="button" onClick={() => openDetail(p)}
                          className="mt-1 line-clamp-2 min-h-[41px] text-left text-[13.5px] font-semibold leading-[1.5] text-ink">
                          {name}
                        </button>
                        {rating && (
                          <p className="mt-1 flex items-center gap-1 text-eyebrow text-muted">
                            <IconStar className="h-3.5 w-3.5 text-warning" />
                            <b className="font-extrabold text-warning">{rating.rating.toFixed(1)}</b>
                            {rating.reviews != null && <span>· {rating.reviews}</span>}
                          </p>
                        )}
                        <p className="mt-0.5 truncate text-meta leading-relaxed text-muted">
                          {cartProduct.variantName || (brand && cat ? cat : '\u00a0')}
                        </p>
                        {tags.length > 0 && (
                          <span className="mt-2 flex flex-wrap content-start gap-1 overflow-hidden">
                            {tags.map((tag) => (
                              <span key={tag} className={`${chipCls} bg-tint font-semibold text-primary`}>
                                {tagLabel(t, tag)}
                              </span>
                            ))}
                          </span>
                        )}
                        <p className="mt-auto pt-2 text-[15.5px] font-extrabold tabular-nums leading-snug text-ink">
                          {formatMinor(price, currency)}
                          {compareAt && (
                            <s className="ml-1.5 text-meta font-medium text-faint">
                              {formatMinor(compareAt, currency)}
                            </s>
                          )}
                        </p>
                        <p className={`text-meta font-semibold leading-relaxed ${soldOut ? 'text-danger' : low ? 'text-warning' : 'text-brand'}`}>
                          {soldOut ? t('ကုန်သွားပြီ') : `${t('လက်ကျန်')} ${stock ?? '—'}`}
                          {inCart > 0 && ` · ${t('ခြင်းထဲမှာ')} ${inCart}`}
                        </p>
                        <button
                          type="button"
                          className={`${btnCls} mt-2.5 w-full px-2 text-[13px] font-extrabold disabled:border disabled:border-line-strong disabled:bg-surface-2 disabled:text-muted disabled:opacity-100`}
                          disabled={soldOut || atCap || !cartProduct.variantId}
                          onClick={() => add(cartProduct)}
                        >
                          <IconCart className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            {soldOut ? t('ကုန်သွားပြီ') : t('ခြင်းထဲ ထည့်မယ်')}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3">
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
          </div>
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

      {toast !== null && (
        <div role="status"
          className="fixed inset-x-5 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-start gap-2.5 rounded-control bg-primary-deep px-4 py-3.5 text-sm leading-relaxed text-white shadow-xl sm:inset-x-auto sm:right-5 sm:mx-0 sm:w-[420px]">
          <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-lime text-primary-deep">
            <IconCheck className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            {t('ခြင်းထဲ ထည့်ပြီးပြီ')}{toast ? ` — ${toast}` : ''}
          </span>
          <button type="button"
            className="shrink-0 font-extrabold text-lime"
            onClick={() => { setToast(null); setCartOpen(true); }}>
            {t('ဈေးခြင်း')}
          </button>
        </div>
      )}

      {count > 0 && view === 'shop' && !cartOpen && (
        <div className="fixed inset-x-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 mx-auto flex min-h-[62px] max-w-2xl items-center justify-between gap-3 rounded-[18px] bg-primary-deep py-2.5 pl-[18px] pr-2.5 text-white shadow-xl">
          <div className="min-w-0 leading-snug">
            <p className="truncate text-[15px] font-extrabold tabular-nums">
              {count} · {formatMinor(cartSubtotal(cart), currency)}
            </p>
            <p className="truncate text-meta text-white/70">{t('စုစုပေါင်း')}</p>
          </div>
          <button type="button" onClick={() => setCartOpen(true)}
            className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-control bg-lime px-[18px] text-sm font-extrabold text-primary-deep">
            {t('ဈေးခြင်း')}
            <IconChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      <button
        type="button"
        aria-label={t('AI အကြံပေး')}
        className={`fixed right-5 z-30 flex h-14 w-14 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-on-primary shadow-lg sm:w-auto sm:px-4 ${
          count > 0 && view === 'shop'
            ? 'bottom-[calc(6.5rem+env(safe-area-inset-bottom))]'
            : 'bottom-[max(1.25rem,env(safe-area-inset-bottom))]'}`}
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
    <div className="mt-5">
      <h3 className="text-base font-extrabold tracking-tight text-ink">{title}</h3>
      <div className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-muted">{children}</div>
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
      <div className="relative overflow-hidden rounded-[18px]">
        <ImageGallery images={productImages(product)} name={name} />
        {soldOut && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/60">
            <SoldOutBadge className="shadow-sm" />
          </span>
        )}
      </div>
      <p className="mt-4 text-[10.5px] font-extrabold uppercase leading-relaxed tracking-[0.11em] text-faint">
        {brandName(product) || categoryText(product, t)}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <BrandCategoryChips product={product} categoryLabel={categoryText(product, t)} />
        {tags.map((tag) => (
          <span key={tag} className={`${chipCls} bg-tint font-semibold text-primary`}>
            {tagLabel(t, tag)}
          </span>
        ))}
      </div>
      {loading && <Loading />}
      {error && (
        <p role="alert" className="mt-4 flex items-start gap-2.5 rounded-control border border-warning-soft bg-warning-soft/60 px-4 py-3.5 text-sm leading-relaxed text-warning">
          <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
          {t('အသေးစိတ် ဖတ်လို့မရပါ — အခြေခံအချက်အလက်ပဲ ပြထားပါတယ်')}
        </p>
      )}
      <DetailSection title={t('ဖော်ပြချက်')}>{productDescription(product)}</DetailSection>
      <DetailSection title={t('အဓိကပါဝင်ပစ္စည်း')}>
        {productIngredients(product).join(', ')}
      </DetailSection>
      <DetailSection title={t('အသုံးပြုနည်း')}>{productHowToUse(product)}</DetailSection>
      <DetailSection title={t('သတိပြုရန်')}>{productWarnings(product)}</DetailSection>

      <div className="mt-5 border-t border-line pt-5">
        {variants.length > 1 && (
          <>
            <p className="text-sm font-extrabold text-ink">{t('Variant ရွေးပါ')}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {variants.map((v) => (
                <button key={v.id} type="button" disabled={v.soldOut}
                  aria-pressed={selected?.id === v.id}
                  onClick={() => chooseVariant(v)}
                  className={`flex min-h-11 items-center rounded-full border px-4 py-2.5 text-meta font-semibold disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-2 disabled:text-muted ${
                    selected?.id === v.id
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-line-strong bg-surface text-muted'}`}>
                  {v.name || 'Variant'}
                  {v.priceMinor !== null && ` · ${formatMinor(v.priceMinor, currency)}`}
                  {v.soldOut && ` · ${t('ကုန်သွားပြီ')}`}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xl font-extrabold tabular-nums leading-snug text-ink">
              {formatMinor(selected?.priceMinor ?? productPriceMinor(product), currency)}
            </p>
            <p className={`text-meta font-semibold leading-relaxed ${soldOut ? 'text-danger' : 'text-brand'}`}>
              {soldOut ? t('ကုန်သွားပြီ') : `${t('လက်ကျန်')} ${stock ?? '—'}`}
              {inCart > 0 && ` · ${t('ခြင်းထဲမှာ')} ${inCart}`}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-surface-2 p-1" aria-label={t('အရေအတွက်')}>
            <button type="button" aria-label="-" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
              disabled={soldOut || quantity <= 1}
              onClick={() => { setQuantity((q) => Math.max(1, q - 1)); setAdded(false); }}>
              <IconMinus className="h-4 w-4" />
            </button>
            <span className="min-w-9 text-center text-sm font-extrabold tabular-nums">{quantity}</span>
            <button type="button" aria-label="+" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
              disabled={soldOut || (remaining !== null && quantity >= remaining)}
              onClick={() => { setQuantity((q) => q + 1); setAdded(false); }}>
              <IconPlus className="h-4 w-4" />
            </button>
          </div>
        </div>
        <button type="button" className={`${btnCls} mt-4 min-h-12 w-full font-extrabold disabled:border disabled:border-line-strong disabled:bg-surface-2 disabled:text-muted disabled:opacity-100`}
          disabled={soldOut || !selected || (remaining !== null && remaining <= 0)}
          onClick={() => {
            onAdd(toCartProduct(product, selected), quantity);
            setAdded(true);
          }}>
          <IconCart className="h-4 w-4" />
          {soldOut ? t('ကုန်သွားပြီ') : t('ခြင်းထဲ ထည့်မယ်')}
        </button>
        {added && (
          <p role="status" className="mt-3 flex items-center gap-2.5 rounded-control bg-primary-deep px-4 py-3.5 text-sm leading-relaxed text-white">
            <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-lime text-primary-deep">
              <IconCheck className="h-3.5 w-3.5" />
            </span>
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
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label={t('ဈေးခြင်း')}>
      <button type="button" aria-label={t('ပိတ်မယ်')} className="absolute inset-0 bg-ink/45" onClick={onClose} />
      <aside className="relative flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-[26px] bg-surface shadow-xl sm:rounded-card">
        <div aria-hidden="true" className="mx-auto mt-3 h-1.5 w-11 shrink-0 rounded-full bg-line-strong sm:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3">
          <h2 className="text-[19px] font-extrabold leading-snug tracking-tight text-ink">{t('ဈေးခြင်း')}</h2>
          <button type="button" aria-label={t('ပိတ်မယ်')} onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-primary">
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-2">
          {cart.length === 0 && (
            <EmptyState text={t('ဈေးခြင်း ဗလာ ဖြစ်နေပါတယ်')}
              action={(
                <button type="button" className={btnCls} onClick={onClose}>
                  {t('ဆက်ဝယ်မယ်')}
                </button>
              )} />
          )}
          <ul className="divide-y divide-line">
            {cart.map((item) => (
              <li key={item.variantId} className="flex min-h-[72px] gap-[13px] py-4">
                <ProductImage product={item}
                  className="h-[46px] w-[46px] shrink-0 rounded-[13px] object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold leading-relaxed text-ink">{item.name}</p>
                  {item.variantName && (
                    <p className="truncate text-meta text-muted">{item.variantName}</p>
                  )}
                  <p className="mt-0.5 text-sm font-extrabold tabular-nums text-ink">
                    {formatMinor(item.priceMinor, currency)}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="flex items-center gap-1 rounded-full bg-surface-2 p-1">
                    <button type="button" aria-label="-" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-primary shadow-sm"
                      onClick={() => onQuantity(item.variantId, item.quantity - 1)}>
                      <IconMinus className="h-4 w-4" />
                    </button>
                    <span className="min-w-9 text-center text-sm font-extrabold tabular-nums">{item.quantity}</span>
                    <button type="button" aria-label="+" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
                      disabled={item.stock != null && item.quantity >= item.stock}
                      onClick={() => onQuantity(item.variantId, item.quantity + 1)}>
                      <IconPlus className="h-4 w-4" />
                    </button>
                    </span>
                    <button type="button" aria-label={t('ဖယ်မယ်')}
                      className="ml-auto flex h-12 w-11 items-center justify-center rounded-full text-danger hover:bg-danger-soft/50"
                      onClick={() => onRemove(item.variantId)}>
                      <IconTrash className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <span className="shrink-0 text-sm font-extrabold tabular-nums text-ink">
                  {formatMinor(item.priceMinor * item.quantity, currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
        {cart.length > 0 && (
          <div className="border-t border-line px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="mb-3.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="text-muted">{t('စုစုပေါင်း')}</span>
              <span className="text-lg font-extrabold tabular-nums text-ink">
                {formatMinor(cartSubtotal(cart), currency)}
              </span>
            </div>
            <button type="button" className={`${btnCls} min-h-12 w-full font-extrabold`} onClick={onCheckout}>
              {t('ငွေချေရန် ဆက်သွားမယ်')}
            </button>
            <button type="button" className={`${btnGhostCls} mt-2.5 min-h-12 w-full border-line-strong font-semibold text-primary`} onClick={onClose}>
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
  // Only enabled, usable methods (explicit empty list = none at all;
  // legacy paymentInfo is only a fallback when the field is absent).
  const offered = enabledValidPaymentMethods(paymentMethodsFromShop(shop).methods);
  const [form, setForm] = useState({ name: '', phone: '', address: '', note: '', promoCode: '', loyaltyPoints: '' });
  const [promoInfo, setPromoInfo] = useState(null);
  const [promoCheckedFor, setPromoCheckedFor] = useState('');
  // Selection is by row (a shop may list two accounts of one type);
  // the POST still sends the method enum.
  const rowKey = (m, i) => String(m.id ?? `${m.method}-${i}`);
  const [selectedKey, setSelectedKey] = useState(
    () => (offered.length ? rowKey(offered[0], 0) : ''));
  const selectedIndex = offered.findIndex((m, i) => rowKey(m, i) === selectedKey);
  const selected = selectedIndex >= 0 ? offered[selectedIndex] : offered[0] || null;
  const method = selected?.method || null;
  const [slip, setSlip] = useState(null);
  const [slipBusy, setSlipBusy] = useState(false);
  const { busy, error, run, setError } = useSubmit();
  // One Idempotency-Key per checkout attempt: retrying the same
  // order reuses it (no duplicate order); editing the order is a
  // new attempt with a fresh key.
  const attemptKeys = useRef(createAttemptKeyTracker());
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // Full amount due, after promo + loyalty discounts.
  const subtotalMinor = cartSubtotal(cart);
  const promoFingerprint = `${form.promoCode.trim()}|${subtotalMinor}|${form.phone.trim()}`;
  const promoStale = Boolean(form.promoCode.trim()) && promoCheckedFor !== promoFingerprint;
  const preview = !promoStale ? promoPreviewAmounts(promoInfo) : null;
  const amounts = checkoutAmountDue({
    subtotalMinor,
    promoDiscountMinor: preview?.hasPromo ? preview.discountMinor : 0,
    loyaltyPoints: Number(form.loyaltyPoints) || 0,
    serverTotalMinor: preview?.totalMinor ?? null,
    currency,
  });
  const dueMinor = amounts.dueMinor;

  // Transfer-claim inputs (all required for transfer methods). The
  // claimed amount mirrors the amount due until the customer edits
  // it; the sender name mirrors the customer name until edited.
  const [claim, setClaim] = useState({
    amount: '', amountTouched: false, reference: '',
    senderName: '', senderTouched: false, transferredAt: '',
  });
  useEffect(() => {
    if (!claim.amountTouched) {
      setClaim((c) => (c.amountTouched ? c
        : { ...c, amount: minorToMajorInput(dueMinor, currency) }));
    }
  }, [dueMinor, currency, claim.amountTouched]);
  useEffect(() => {
    if (!claim.senderTouched) {
      setClaim((c) => (c.senderTouched ? c : { ...c, senderName: form.name }));
    }
  }, [form.name, claim.senderTouched]);
  const setClaimField = (key, touchedKey) => (e) => setClaim((c) => ({
    ...c, [key]: e.target.value, ...(touchedKey ? { [touchedKey]: true } : {}),
  }));
  const claimedMinor = parseMajorToMinor(claim.amount, currency);
  const claimDiffers = method && method !== 'cod'
    && claimedMinor !== null && claimedMinor !== dueMinor;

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
    if (!selected) {
      return fail(t('ဒီဆိုင်မှာ လက်ရှိ ငွေပေးချေနည်း မရှိသေးပါ — အော်ဒါ တင်လို့ မရပါ။ ဆိုင်ကို ဆက်သွယ်ပေးပါ။'));
    }
    if (!form.name.trim()) return fail(t('အမည် ထည့်ပါ'));
    if (form.phone.replace(/\D/g, '').length < 7) return fail(t('ဖုန်းနံပါတ် မှန်မှန် ထည့်ပါ'));
    if (!form.address.trim()) return fail(t('လိပ်စာ ထည့်ပါ'));
    if (promoStale) {
      return fail(t('Promo code ကို အရင် စစ်ပေးပါ — လျှော့စျေး ပါတဲ့ ပမာဏကို သိရအောင်ပါ'));
    }
    const claimResult = buildCheckoutClaim({
      method,
      claimedAmountInput: claim.amount,
      transactionReference: claim.reference,
      senderName: claim.senderName,
      transferredAt: claim.transferredAt,
      currency,
    });
    if (!claimResult.ok) return fail(t(claimResult.errors[0]));
    if (method !== 'cod' && !slip) return fail(t('ငွေလွှဲ slip ပုံ တင်ပါ'));
    const body = {
      customerName: form.name.trim(),
      customerPhone: form.phone.trim(),
      shippingAddress: form.address.trim(),
      ...(form.note.trim() ? { customerNote: form.note.trim() } : {}),
      paymentMethod: method,
      ...claimResult.fields,
      ...(form.promoCode.trim() ? { promoCode: form.promoCode.trim() } : {}),
      ...(Number(form.loyaltyPoints) > 0 ? { loyaltyPointsRedeem: Number(form.loyaltyPoints) } : {}),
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

  const amountRow = (label, minor, strong = false) => (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted">{label}</span>
      <span className={`tabular-nums text-ink ${strong ? 'text-lg font-extrabold' : 'font-bold'}`}>
        {formatMinor(minor, currency)}
      </span>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <OfflineBanner />
      <div className="flex min-h-12 items-center gap-3">
        <button type="button" onClick={onBack} aria-label={t('ဆိုင်သို့ ပြန်သွားမယ်')}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-primary">
          <IconChevronRight className="h-5 w-5 rotate-180" />
        </button>
        <h2 className="text-[23px] font-extrabold leading-tight tracking-tight text-ink">
          {t('အော်ဒါ အချက်အလက်')}
        </h2>
      </div>

      <section className={cardCls}>
        <ul className="divide-y divide-dashed divide-line-strong text-sm">
          {cart.map((item) => (
            <li key={item.variantId} className="flex min-h-[52px] items-center justify-between gap-3 py-3">
              <span className="min-w-0 leading-relaxed text-muted">
                {item.name}{item.variantName ? ` — ${item.variantName}` : ''} × {item.quantity}
              </span>
              <span className="shrink-0 font-bold tabular-nums text-ink">
                {formatMinor(item.priceMinor * item.quantity, currency)}
              </span>
            </li>
          ))}
        </ul>
        <div className="space-y-1.5 border-t border-line pt-3.5">
          {amountRow(t('ပစ္စည်းဖိုး'), subtotalMinor)}
          {amounts.promoDiscountMinor > 0
            && amountRow(t('လျှော့စျေး'), -amounts.promoDiscountMinor)}
          {amounts.loyaltyDiscountMinor > 0
            && amountRow(t('Loyalty မှတ်'), -amounts.loyaltyDiscountMinor)}
          {amountRow(t('ပေးချေရမည့် စုစုပေါင်း'), dueMinor, true)}
        </div>
        {cart.length === 0 && <EmptyState text={t('ဈေးခြင်း ဗလာ ဖြစ်နေပါတယ်')} />}
      </section>

      <form className={`${cardCls} space-y-5`} onSubmit={submit}>
        <Field label={t('ဝယ်သူ အမည်')}>
          <input className={`${inputCls} h-[54px] border-line-strong`} required value={form.name} onChange={set('name')}
            autoComplete="name" />
        </Field>
        <Field label={t('ဖုန်းနံပါတ်')}>
          <input className={`${inputCls} h-[54px] border-line-strong`} required type="tel" value={form.phone} onChange={set('phone')}
            autoComplete="tel" placeholder="09…" />
        </Field>
        <Field label={t('ပို့ဆောင်မည့် လိပ်စာ')}>
          <textarea className={`${inputCls} h-auto min-h-20 border-line-strong py-3`} required
            value={form.address} onChange={set('address')} autoComplete="street-address" />
        </Field>
        <Field label={t('မှတ်ချက် (မထည့်လည်းရ)')}>
          <input className={`${inputCls} h-[54px] border-line-strong`} value={form.note} onChange={set('note')} />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('Promo code (မထည့်လည်းရ)')}>
            <input className={`${inputCls} h-[54px] border-line-strong`} value={form.promoCode}
              onChange={set('promoCode')} placeholder="SAVE10" autoCapitalize="none" />
          </Field>
          <Field label={t('Loyalty မှတ် သုံးမယ် (မထည့်လည်းရ)')}>
            <input className={`${inputCls} h-[54px] border-line-strong`} type="number" min="0"
              value={form.loyaltyPoints} onChange={set('loyaltyPoints')} placeholder="0" />
          </Field>
        </div>
        <button type="button" className={btnGhostCls} onClick={async () => {
          try {
            const r = await api.post(`/public/shops/${encodeURIComponent(slug)}/promo-preview`, {
              code: form.promoCode.trim() || 'NONE',
              subtotalMinor,
              ...(form.phone.trim() ? { customerPhone: form.phone.trim() } : {}),
              ...(Number(form.loyaltyPoints) > 0
                ? { loyaltyPointsRedeem: Number(form.loyaltyPoints) } : {}),
            });
            setPromoInfo(r);
            setPromoCheckedFor(promoFingerprint);
          } catch { setPromoInfo(null); setPromoCheckedFor(''); }
        }}>{t('Promo စစ်မယ်')}</button>
        {promoInfo && !promoStale && (
          <p className="text-sm text-muted">
            {preview?.hasPromo
              ? `${t('လျှော့စျေး')} ${formatMinor(preview.discountMinor, currency)}`
              : t('Promo code မမှန်ပါ')}
            {preview?.loyaltyPoints != null && ` · ${t('Loyalty မှတ်')} ${preview.loyaltyPoints}`}
          </p>
        )}
        {promoStale && (
          <p role="alert" className="flex items-start gap-2.5 rounded-control border border-warning-soft bg-warning-soft/60 px-4 py-3.5 text-sm leading-relaxed text-warning">
            <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {t('Promo code ကို အရင် စစ်ပေးပါ — လျှော့စျေး ပါတဲ့ ပမာဏကို သိရအောင်ပါ')}
          </p>
        )}

        <fieldset>
          <legend className="mb-2 block text-meta font-bold text-ink">
            {t('ငွေပေးချေနည်း')}
          </legend>
          {offered.length === 0 ? (
            <p role="alert" className="flex items-start gap-2.5 rounded-control border border-warning-soft bg-warning-soft/60 px-4 py-3.5 text-sm leading-relaxed text-warning">
              <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
              {t('ဒီဆိုင်မှာ လက်ရှိ ငွေပေးချေနည်း မရှိသေးပါ — အော်ဒါ တင်လို့ မရပါ။ ဆိုင်ကို ဆက်သွယ်ပေးပါ။')}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {offered.map((m, i) => {
                const key = rowKey(m, i);
                const active = selected && rowKey(selected, selectedIndex) === key;
                return (
                  <label key={key}
                    className={`flex min-h-[54px] cursor-pointer items-center gap-2.5 rounded-control border px-3.5 py-2.5 text-sm leading-relaxed ${
                      active
                        ? 'border-brand bg-tint font-bold text-primary shadow-[0_0_0_3px_var(--color-tint)]'
                        : 'border-line-strong bg-surface text-ink'}`}>
                    <input type="radio" name="paymentMethod" value={m.method}
                      checked={Boolean(active)} onChange={() => setSelectedKey(key)} />
                    <span className="min-w-0 flex-1">
                      {t(PAYMENT_METHOD_LABEL_KEY[m.method])}
                      {m.method !== 'cod' && m.accountNumber
                        && <span className="block truncate text-meta font-normal text-muted">{m.accountNumber}</span>}
                    </span>
                    {m.method === 'cod' && (
                      <span className="shrink-0 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-extrabold text-success">
                        {t('အခမဲ့ (FREE)')}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        {selected && method === 'cod' && (
          <div className="space-y-2 rounded-card border border-dashed border-line-strong bg-tint/50 p-4 text-sm">
            <p className="flex flex-wrap items-center gap-2 font-bold text-ink">
              {t('ပစ္စည်းရောက်မှ ငွေချေ (COD)')}
              <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-extrabold text-success">
                {t('အခမဲ့ (FREE)')}
              </span>
            </p>
            <p className="text-muted">{t('ပစ္စည်းရောက်မှ ငွေသားဖြင့် ပေးချေပါ')}</p>
            {selected.instructions && (
              <p className="whitespace-pre-line leading-relaxed text-ink">{selected.instructions}</p>
            )}
            <div className="border-t border-line pt-2.5">
              {amountRow(t('ပစ္စည်းရောက်ချိန်တွင် ပေးချေရမည့် ပမာဏ'), dueMinor, true)}
            </div>
          </div>
        )}

        {selected && method !== 'cod' && (
          <div className="space-y-4 rounded-card border border-dashed border-line-strong bg-tint/50 p-4">
            <div>
              {amountRow(t('ပေးချေရမည့် စုစုပေါင်း'), dueMinor, true)}
              <p className="mt-1 text-meta text-muted">{t('ဒီပမာဏ အပြည့်အဝ လွှဲပေးပါ')}</p>
            </div>
            <div className="text-sm">
              <p className="text-muted">{t('ငွေလွှဲရန် အကောင့်')}</p>
              {selected.bankName && (
                <p className="mt-1 font-medium text-ink">
                  {t('ဘဏ်နာမည်')}: {selected.bankName}
                </p>
              )}
              {selected.accountHolderName && (
                <p className="mt-1 font-medium text-ink">
                  {t('အကောင့်အမည်')}: {selected.accountHolderName}
                </p>
              )}
              {selected.accountNumber && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums text-ink">{selected.accountNumber}</span>
                  <CopyButton text={selected.accountNumber} />
                </div>
              )}
            </div>
            {selected.qrImageUrl && (
              <div>
                <img src={selected.qrImageUrl} alt={t('QR code scan ပြီး လွှဲနိုင်ပါတယ်')}
                  className="h-52 w-52 max-w-full rounded-control border border-line bg-white object-contain p-2" />
                <p className="mt-1.5 text-meta text-muted">{t('QR code scan ပြီး လွှဲနိုင်ပါတယ်')}</p>
              </div>
            )}
            {selected.instructions && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
                {selected.instructions}
              </p>
            )}

            <fieldset className="space-y-4">
              <legend className="mb-1 block text-meta font-bold text-ink">
                {t('ငွေလွှဲထားတဲ့ အချက်အလက်')}
              </legend>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={`${t('လွှဲထားတဲ့ ပမာဏ')} (${currency})`}>
                  <input className={`${inputCls} border-line-strong`} required inputMode="decimal"
                    value={claim.amount} onChange={setClaimField('amount', 'amountTouched')} />
                </Field>
                <Field label={t('ငွေလွှဲ အကိုးအကား (transaction ID)')}>
                  <input className={`${inputCls} border-line-strong`} required
                    value={claim.reference} onChange={setClaimField('reference')}
                    autoCapitalize="none" autoComplete="off" />
                </Field>
                <Field label={t('ငွေလွှဲသူ အမည်')}>
                  <input className={`${inputCls} border-line-strong`} required
                    value={claim.senderName} onChange={setClaimField('senderName', 'senderTouched')}
                    autoComplete="name" />
                </Field>
                <Field label={t('ငွေလွှဲတဲ့ အချိန်')}>
                  <input className={`${inputCls} border-line-strong`} required type="datetime-local"
                    value={claim.transferredAt} onChange={setClaimField('transferredAt')} />
                </Field>
              </div>
              {claimDiffers && (
                <p role="alert" className="flex items-start gap-2.5 rounded-control border border-warning-soft bg-warning-soft/60 px-4 py-3.5 text-sm leading-relaxed text-warning">
                  <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {t('လွှဲထားတဲ့ ပမာဏ က ပေးချေရမည့် ပမာဏ နဲ့ မတူပါ — ဆိုင်က စစ်ဆေးပြီး ဆက်သွယ်ပါမယ်')}
                </p>
              )}
            </fieldset>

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
        <button className={`${btnCls} min-h-[54px] w-full text-base font-extrabold disabled:bg-surface-2 disabled:text-muted disabled:opacity-100`}
          disabled={busy || slipBusy || cart.length === 0 || offered.length === 0}>
          {(busy || slipBusy) && (
            <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 rounded-full border-[2.5px] border-current/30 border-t-current motion-safe:animate-spin" />
          )}
          {busy ? t('အော်ဒါ တင်နေပါတယ်…') : t('အော်ဒါ တင်မယ်')}
        </button>
        {cart.length === 0 && (
          <p className="text-center text-meta leading-relaxed text-muted">
            {t('ခြင်းထဲမှာ ပစ္စည်း မရှိပါ')}
          </p>
        )}
        {offered.length === 0 && cart.length > 0 && (
          <p className="text-center text-meta leading-relaxed text-muted">
            {t('ဒီဆိုင်မှာ လက်ရှိ ငွေပေးချေနည်း မရှိသေးပါ — အော်ဒါ တင်လို့ မရပါ။ ဆိုင်ကို ဆက်သွယ်ပေးပါ။')}
          </p>
        )}
      </form>
    </div>
  );
}

function Confirmation({ order, currency, onBack }) {
  const { t } = useI18n();
  const cur = order.currencyCode || currency;
  return (
    <div className="mx-auto w-full max-w-md py-10 text-center">
      <span className="mx-auto flex h-[58px] w-[58px] items-center justify-center rounded-full bg-lime text-primary-deep">
        <IconCheck className="h-7 w-7" />
      </span>
      <h2 className="mt-4 text-[23px] font-extrabold leading-tight tracking-tight text-ink">{t('ကျေးဇူးတင်ပါတယ်')}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{t('အော်ဒါ ရရှိပြီးပါပြီ')}</p>
      <section className={`${cardCls} mt-5 text-left`}>
        <dl className="divide-y divide-line text-sm">
          <div className="flex min-h-[52px] items-center justify-between gap-4 py-3">
            <dt className="text-muted">{t('အော်ဒါ နံပါတ်')}</dt>
            <dd className="text-right font-bold tabular-nums text-ink">{order.orderNumber}</dd>
          </div>
          <div className="flex min-h-[52px] items-center justify-between gap-4 py-3">
            <dt className="text-muted">{t('စုစုပေါင်း')}</dt>
            <dd className="text-right text-lg font-extrabold tabular-nums text-ink">{formatMinor(order.totalMinor, cur)}</dd>
          </div>
        </dl>
        <p className="mt-3.5 text-sm leading-relaxed text-muted">
          {order.paymentMethod && order.paymentMethod !== 'cod'
            ? t('ဆိုင်က ငွေလွှဲမှုကို စစ်ဆေးပြီး အတည်ပြုပေးပါမယ်။')
            : t('ဆိုင်က အော်ဒါကို အတည်ပြုပြီး ဆက်သွယ်ပေးပါမယ်။')}
        </p>
      </section>
      <button type="button" className={`${btnCls} mt-5 min-h-[54px] w-full font-extrabold`} onClick={onBack}>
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
      <button type="button" aria-label={t('ပိတ်မယ်')} className="absolute inset-0 bg-ink/45" onClick={onClose} />
      <section className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[26px] bg-surface shadow-xl sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[420px] sm:rounded-card">
        <div aria-hidden="true" className="mx-auto mt-3 h-1.5 w-11 shrink-0 rounded-full bg-line-strong sm:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3">
          <h2 className="flex items-center gap-2 text-[19px] font-extrabold leading-snug tracking-tight text-ink">
            <span className="flex h-10 w-10 items-center justify-center rounded-control bg-tint text-brand">
              <IconSparkles className="h-5 w-5" />
            </span>
            {t('AI အကြံပေး')}
          </h2>
          <button type="button" aria-label={t('ပိတ်မယ်')} onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-primary">
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <div className="flex gap-2 overflow-x-auto px-5 pb-1.5 pt-2 [mask-image:linear-gradient(90deg,#000_88%,transparent)]">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} type="button" disabled={busy} onClick={() => send(q)}
              className="flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-line-strong bg-surface px-4 py-2.5 text-meta font-semibold text-muted disabled:bg-surface-2 disabled:opacity-60">
              {t(q)}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {messages.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
              <div className={`max-w-[92%] rounded-card p-4 text-sm leading-relaxed ${
                m.role === 'user' ? 'border border-line bg-surface text-ink' : 'bg-tint text-ink'}`}>
                <p className="whitespace-pre-line leading-relaxed">{displayContent(m, i)}</p>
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
                          className="flex min-h-[72px] items-center gap-[13px] rounded-card border border-line bg-surface p-3">
                          <ProductImage product={p}
                            className="h-[46px] w-[46px] shrink-0 rounded-[13px] object-cover" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold leading-relaxed text-ink">
                              {productDisplayName(p)}
                            </p>
                            <p className="font-extrabold tabular-nums text-ink">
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
                              className={`${btnCls} min-h-12 shrink-0 px-3 text-meta font-extrabold disabled:border disabled:border-line-strong disabled:bg-surface-2 disabled:text-muted disabled:opacity-100`}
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
          {busy && (
            <p role="status" className="flex items-center gap-2.5 text-sm text-muted">
              <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 rounded-full border-[2.5px] border-line border-t-brand motion-safe:animate-spin" />
              {t('ရှာနေပါတယ်…')}
            </p>
          )}
          <SubmitFeedback error={error} />
          <div ref={bottomRef} />
        </div>
        <form className="flex gap-2 border-t border-line p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
          onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <input
            className={`${inputCls} h-[50px] min-w-0 flex-1 border-line-strong`}
            placeholder={t('ဥပမာ — ဝက်ခြံအတွက် ၃ သောင်းအောက်')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button className={`${btnCls} min-h-12 shrink-0 px-4 font-extrabold disabled:bg-surface-2 disabled:text-muted disabled:opacity-100`} disabled={busy || !input.trim()}>
            <IconSend className="h-4 w-4" />
            {t('မေးမယ်')}
          </button>
        </form>
      </section>
    </div>
  );
}
