import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  ErrorBox, Loading, SubmitFeedback,
  btnCls, btnGhostCls, chipCls, inputCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  IconAlert, IconBox, IconCheck, IconPlus, IconSearch,
} from '../components/icons.jsx';
import {
  BrandCategoryChips, ImageGallery, Modal,
} from '../components/catalog-ui.jsx';
import {
  alreadyAdded, brandName, categoryName, filterOptions, isAlreadyAddedError, matchesFilter,
  mergeOptions, primaryImageUrl, productDescription, productDisplayName,
  productFromResponse, productHowToUse, productImages, productIngredients,
  productVariants, productWarnings, productsFromResponse,
} from '../lib/catalog.js';

/* v3 states: offline banner, skeleton grid, empty ring, toast. */
function OfflineBanner() {
  const { t } = useI18n();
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
  if (online) return null;
  return (
    <div role="alert" className="flex items-center gap-3 rounded-3xl border border-warning-soft bg-warning-soft/60 shadow-soft p-4">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning ring-4 ring-warning-soft/50">
        <IconAlert className="h-5 w-5" />
      </span>
      <p className="min-w-0 text-sm leading-relaxed text-ink">
        <b className="font-extrabold">{t('အင်တာနက် ပြတ်နေပါတယ်')}</b>
        {' — '}{t('ပြန်ချိတ်မိရင် ဆက်လုပ်နိုင်ပါတယ်')}
      </p>
    </div>
  );
}

function CatalogSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('ခဏစောင့်ပါ…')}
      className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} aria-hidden="true"
          className="premium-card overflow-hidden">
          <div className="aspect-[4/3] max-h-[108px] w-full bg-line/50 motion-safe:animate-pulse sm:max-h-none" />
          <div className="p-3">
            <div className="h-3 w-2/5 rounded-full bg-line/60 motion-safe:animate-pulse" />
            <div className="mt-2.5 h-3.5 w-full rounded-full bg-line/50 motion-safe:animate-pulse" />
            <div className="mt-3 h-12 w-full rounded-full bg-line/40 motion-safe:animate-pulse" />
          </div>
        </div>
      ))}
      <span className="sr-only">{t('ခဏစောင့်ပါ…')}</span>
    </div>
  );
}

function EmptyState({ text, action }) {
  return (
    <div className="premium-card px-5 py-10 text-center">
      <span className="icon-circle mx-auto h-14 w-14 ring-4 ring-primary-soft/60">
        <IconBox className="h-6 w-6" />
      </span>
      <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

function Toast({ text }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-center gap-2.5 panel-gradient rounded-3xl px-5 py-4 shadow-pink text-sm leading-relaxed text-white">
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-lime text-primary-deep">
        <IconCheck className="h-3.5 w-3.5" />
      </span>
      {text}
    </p>
  );
}

function VariantCheckboxes({ product, selected, onToggle, readOnly, disabled }) {
  const { t } = useI18n();
  const variants = productVariants(product);
  if (variants.length === 0) {
    return <p className="mt-2 text-sm leading-relaxed text-muted">{t('Variant မရှိသေးပါ')}</p>;
  }
  return (
    <div className="mt-1 divide-y divide-line">
      {variants.map((v) => (
        <label key={v.id || v.name}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-2 py-2 text-sm leading-relaxed text-ink transition hover:bg-surface-2 has-[:checked]:bg-primary-soft/60">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0"
            style={{ accentColor: 'var(--color-brand)' }}
            disabled={readOnly || disabled || !v.id}
            checked={Boolean(v.id && selected?.[v.id])}
            onChange={(e) => v.id && onToggle(product.id, v.id, e.target.checked)}
          />
          <span className="min-w-0 flex-1">
            {v.name || 'Variant'}
            {v.sku && v.sku !== v.name && (
              <span className="text-meta tabular-nums text-muted"> ({v.sku})</span>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}

function DetailSection({ title, children }) {
  if (!children) return null;
  return (
    <div className="mt-5 rounded-3xl bg-surface-2/70 p-4">
      <h3 className="flex items-center gap-2.5 text-base font-extrabold tracking-tight text-ink">
        <span className="section-bar" aria-hidden="true" />{title}
      </h3>
      <div className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-muted">{children}</div>
    </div>
  );
}

/**
 * Central catalog browse: server search + brand/category filters
 * (options derived from responses, accumulated so filtering does not
 * make options vanish), product detail modal, duplicate-safe add.
 */
export function AddCentral({ shopId, readOnly, onAdded }) {
  const { t } = useI18n();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [brandOptions, setBrandOptions] = useState([]);
  const [categoryOptions, setCategoryOptions] = useState([]);
  const [selected, setSelected] = useState({}); // productId -> {variantId: bool}
  const [addedIds, setAddedIds] = useState(() => new Set());
  const [detail, setDetail] = useState(null); // {product, loading, error}
  const { busy, error: submitError, done, run, setError } = useSubmit();

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => clearTimeout(id);
  }, [searchInput]);

  const brandId = brand && !brand.startsWith('name:') ? brand : '';
  const categoryId = category && !category.startsWith('name:') ? category : '';
  const { loading, data, error, reload } = useLoad(() => {
    const qs = new URLSearchParams({ limit: '100', shopId });
    if (search) qs.set('search', search);
    if (brandId) qs.set('brandId', brandId);
    if (categoryId) qs.set('categoryId', categoryId);
    return api.get(`/products?${qs}`);
  }, [shopId, search, brandId, categoryId]);

  const all = productsFromResponse(data);
  useEffect(() => {
    if (all.length === 0) return;
    setBrandOptions((prev) => mergeOptions(prev, filterOptions(all, 'brand')));
    setCategoryOptions((prev) => mergeOptions(prev, filterOptions(all, 'category')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Name-only filters (no id from backend) apply client-side; id
  // filters were already applied by the server.
  const products = all.filter((p) =>
    matchesFilter(p, 'brand', brand) && matchesFilter(p, 'category', category));
  const filtering = Boolean(search || brand || category);

  const toggleVariant = (productId, variantId, on) => setSelected((s) => ({
    ...s, [productId]: { ...s[productId], [variantId]: on },
  }));
  const selectedVariantIds = (productId) => Object.entries(selected[productId] || {})
    .filter(([, on]) => on).map(([id]) => id);
  const isAdded = (p) => alreadyAdded(p) || addedIds.has(p.id);

  async function addProduct(product) {
    const variantIds = selectedVariantIds(product.id);
    if (variantIds.length === 0) {
      setError(new Error(t('Variant ရွေးပါ')));
      return;
    }
    await run(async () => {
      try {
        await api.post(`/shops/${shopId}/products`, {
          centralProductId: product.id,
          variants: variantIds.map((centralVariantId) => ({ centralVariantId })),
        });
      } catch (err) {
        if (isAlreadyAddedError(err)) {
          setAddedIds((prev) => new Set(prev).add(product.id));
          throw new Error(t('ဒီပစ္စည်းကို ဆိုင်ထဲ ထည့်ပြီးသားပါ'));
        }
        throw err;
      }
      setAddedIds((prev) => new Set(prev).add(product.id));
      setDetail(null);
      onAdded();
      reload();
    }, t('ထည့်ပြီးပြီ'));
  }

  async function openDetail(product) {
    setDetail({ product, loading: true, error: null });
    try {
      const res = await api.get(`/products/${encodeURIComponent(product.id)}`);
      const full = productFromResponse(res);
      setDetail((d) => (d && d.product.id === product.id
        ? { product: { ...product, ...full }, loading: false, error: null }
        : d));
    } catch (err) {
      setDetail((d) => (d && d.product.id === product.id
        ? { ...d, loading: false, error: err }
        : d));
    }
  }

  const addButton = (product, className = '') => {
    const added = isAdded(product);
    const hasSelection = selectedVariantIds(product.id).length > 0;
    return (
      <button
        type="button"
        className={`${added ? btnGhostCls : btnCls} min-h-12 gap-2 font-extrabold disabled:border disabled:border-line-strong disabled:bg-surface-2 disabled:text-muted disabled:opacity-100 ${className}`}
        disabled={busy || readOnly || added || !hasSelection}
        onClick={() => addProduct(product)}
      >
        {busy && !added ? (
          <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 rounded-full border-[2.5px] border-current/30 border-t-current motion-safe:animate-spin" />
        ) : added ? <IconCheck className="h-4 w-4" /> : <IconPlus className="h-4 w-4" />}
        {added ? t('ဆိုင်ထဲ ထည့်ပြီးသား') : t('ဆိုင်ထဲ ထည့်မယ်')}
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <OfflineBanner />
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-faint" />
        <input className={`${inputCls} h-[52px] pl-11`} placeholder={t('ပစ္စည်း ရှာမယ်…')}
          value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <select className={`${inputCls} h-[50px] min-w-0 flex-1 border-line-strong font-semibold sm:w-52 sm:flex-none`} value={brand}
          onChange={(e) => setBrand(e.target.value)} aria-label={t('အမှတ်တံဆိပ်')}>
          <option value="">{t('အမှတ်တံဆိပ် အားလုံး')}</option>
          {brandOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select className={`${inputCls} h-[50px] min-w-0 flex-1 border-line-strong font-semibold sm:w-52 sm:flex-none`} value={category}
          onChange={(e) => setCategory(e.target.value)} aria-label={t('အမျိုးအစား')}>
          <option value="">{t('အမျိုးအစား အားလုံး')}</option>
          {categoryOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {filtering && (
          <button type="button" className={`${btnGhostCls} min-h-12 border-line-strong font-semibold text-primary`}
            onClick={() => { setSearchInput(''); setSearch(''); setBrand(''); setCategory(''); }}>
            {t('စစ်ထုတ်မှု ရှင်းမယ်')}
          </button>
        )}
      </div>

      {loading && products.length === 0 && <CatalogSkeleton />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && products.length === 0 && (
        <EmptyState text={filtering
          ? t('ရှာဖွေမှုနဲ့ ကိုက်ညီတဲ့ ပစ္စည်း မရှိပါ')
          : t('ရှာတွေ့တဲ့ ပစ္စည်း မရှိသေးပါ — အောက်က ကိုယ်ပိုင်ပစ္စည်း ထည့်နိုင်ပါတယ်')}
          action={filtering ? (
            <button type="button" className={`${btnCls} min-h-12 font-extrabold`}
              onClick={() => { setSearchInput(''); setSearch(''); setBrand(''); setCategory(''); }}>
              {t('စစ်ထုတ်မှု ရှင်းမယ်')}
            </button>
          ) : null} />
      )}

      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2">
        {products.map((p) => {
          const image = primaryImageUrl(p);
          const name = productDisplayName(p, t('(အမည်မရှိ)'));
          const added = isAdded(p);
          const hasSelection = selectedVariantIds(p.id).length > 0;
          return (
            <article key={p.id}
              className="premium-card flex h-full flex-col overflow-hidden transition hover:shadow-pink">
              <button type="button" className="relative block w-full shrink-0 text-left"
                onClick={() => openDetail(p)}
                aria-label={`${t('အသေးစိတ် ကြည့်မယ်')} — ${name}`}>
                {image ? (
                  <img src={image} alt="" loading="lazy"
                    className="aspect-[4/3] max-h-[108px] w-full object-cover sm:max-h-none" />
                ) : (
                  <span className="flex aspect-[4/3] max-h-[108px] w-full items-center justify-center bg-gradient-to-br from-primary-soft to-tint text-brand sm:max-h-none">
                    <IconBox className="h-10 w-10" />
                  </span>
                )}
                {added && (
                  <span className={`${chipCls} absolute left-2.5 top-2.5 gap-1.5 bg-success-soft py-1 font-bold text-success shadow-sm`}>
                    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                    {t('ဆိုင်ထဲ ထည့်ပြီးသား')}
                  </span>
                )}
              </button>
              <div className="flex h-full flex-col p-4">
                <p className="truncate text-[10.5px] font-extrabold uppercase leading-relaxed tracking-[0.11em] text-faint">
                  {brandName(p) || categoryName(p) || '\u00a0'}
                </p>
                <button type="button" onClick={() => openDetail(p)}
                  className="mt-1 line-clamp-2 min-h-[41px] text-left text-[13.5px] font-semibold leading-[1.5] text-ink">
                  {name}
                </button>
                <div className="mt-2"><BrandCategoryChips product={p} /></div>
                <VariantCheckboxes product={p} selected={selected[p.id]}
                  onToggle={toggleVariant} readOnly={readOnly} disabled={added} />
                <div className="mt-auto pt-3">
                  <div className="flex flex-wrap gap-2">
                    {addButton(p, 'min-w-0 flex-1')}
                    <button type="button"
                      className={`${btnGhostCls} min-h-12 shrink-0 border-line-strong font-semibold text-primary`}
                      onClick={() => openDetail(p)}>
                      {t('အသေးစိတ် ကြည့်မယ်')}
                    </button>
                  </div>
                  {!added && !hasSelection && (
                    <p className="mt-2 text-meta leading-relaxed text-muted">
                      {t('Variant ရွေးပါ')}
                    </p>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <SubmitFeedback error={submitError} />
      <Toast text={done} />

      {detail && (
        <Modal title={productDisplayName(detail.product, t('ပစ္စည်း အသေးစိတ်'))}
          onClose={() => setDetail(null)}>
          <div className="relative overflow-hidden rounded-3xl shadow-soft ring-1 ring-line">
            <ImageGallery images={productImages(detail.product)}
              name={productDisplayName(detail.product)} />
            {isAdded(detail.product) && (
              <span className={`${chipCls} absolute left-3 top-3 gap-1.5 bg-success-soft py-1 font-bold text-success shadow-sm`}>
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                {t('ဆိုင်ထဲ ထည့်ပြီးသား')}
              </span>
            )}
          </div>
          <p className="mt-4 text-[10.5px] font-extrabold uppercase leading-relaxed tracking-[0.11em] text-faint">
            {brandName(detail.product) || categoryName(detail.product)}
          </p>
          <div className="mt-2"><BrandCategoryChips product={detail.product} /></div>
          {detail.loading && <Loading />}
          {detail.error && (
            <p role="alert" className="mt-4 flex items-start gap-2.5 rounded-3xl border border-warning-soft bg-warning-soft/60 px-5 py-4 shadow-soft text-sm leading-relaxed text-warning">
              <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
              {t('အသေးစိတ် ဖတ်လို့မရပါ — အခြေခံအချက်အလက်ပဲ ပြထားပါတယ်')}
            </p>
          )}
          <DetailSection title={t('ဖော်ပြချက်')}>
            {productDescription(detail.product)}
          </DetailSection>
          <DetailSection title={t('အဓိကပါဝင်ပစ္စည်း')}>
            {productIngredients(detail.product).join(', ')}
          </DetailSection>
          <DetailSection title={t('အသုံးပြုနည်း')}>
            {productHowToUse(detail.product)}
          </DetailSection>
          <DetailSection title={t('သတိပြုရန်')}>
            {productWarnings(detail.product)}
          </DetailSection>
          <div className="mt-5 border-t border-line pt-5">
            <p className="text-sm font-extrabold text-ink">{t('Variant ရွေးပါ')}</p>
            <VariantCheckboxes product={detail.product}
              selected={selected[detail.product.id]} onToggle={toggleVariant}
              readOnly={readOnly} disabled={isAdded(detail.product)} />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {addButton(detail.product, 'min-w-0 flex-1 sm:flex-none')}
            </div>
            {!isAdded(detail.product)
              && selectedVariantIds(detail.product.id).length === 0 && (
              <p className="mt-2 text-meta leading-relaxed text-muted">
                {t('Variant ရွေးပါ')}
              </p>
            )}
            <div className="mt-3 space-y-2">
              <SubmitFeedback error={submitError} />
              <Toast text={done} />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
