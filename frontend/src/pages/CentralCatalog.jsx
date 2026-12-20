import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  Empty, ErrorBox, Loading, SubmitFeedback,
  btnCls, btnGhostCls, inputCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import { IconBox, IconCheck, IconPlus, IconSearch } from '../components/icons.jsx';
import {
  BrandCategoryChips, ImageGallery, Modal,
} from '../components/catalog-ui.jsx';
import {
  alreadyAdded, filterOptions, isAlreadyAddedError, matchesFilter,
  mergeOptions, primaryImageUrl, productDescription, productDisplayName,
  productFromResponse, productHowToUse, productImages, productIngredients,
  productVariants, productWarnings, productsFromResponse,
} from '../lib/catalog.js';

function VariantCheckboxes({ product, selected, onToggle, readOnly, disabled }) {
  const { t } = useI18n();
  const variants = productVariants(product);
  if (variants.length === 0) {
    return <p className="mt-1 text-sm text-muted">{t('Variant မရှိသေးပါ')}</p>;
  }
  return (
    <div>
      {variants.map((v) => (
        <label key={v.id || v.name} className="mt-1 flex min-h-8 items-center gap-2 text-sm">
          <input
            type="checkbox"
            disabled={readOnly || disabled || !v.id}
            checked={Boolean(v.id && selected?.[v.id])}
            onChange={(e) => v.id && onToggle(product.id, v.id, e.target.checked)}
          />
          <span className="min-w-0">
            {v.name || 'Variant'}{v.sku && v.sku !== v.name ? ` (${v.sku})` : ''}
          </span>
        </label>
      ))}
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
        className={`${added ? btnGhostCls : btnCls} gap-1.5 ${className}`}
        disabled={busy || readOnly || added || !hasSelection}
        onClick={() => addProduct(product)}
      >
        {added ? <IconCheck className="h-4 w-4" /> : <IconPlus className="h-4 w-4" />}
        {added ? t('ဆိုင်ထဲ ထည့်ပြီးသား') : t('ဆိုင်ထဲ ထည့်မယ်')}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
        <input className={`${inputCls} pl-10`} placeholder={t('ပစ္စည်း ရှာမယ်…')}
          value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <select className={`${inputCls} min-w-0 flex-1 sm:w-52 sm:flex-none`} value={brand}
          onChange={(e) => setBrand(e.target.value)} aria-label={t('အမှတ်တံဆိပ်')}>
          <option value="">{t('အမှတ်တံဆိပ် အားလုံး')}</option>
          {brandOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select className={`${inputCls} min-w-0 flex-1 sm:w-52 sm:flex-none`} value={category}
          onChange={(e) => setCategory(e.target.value)} aria-label={t('အမျိုးအစား')}>
          <option value="">{t('အမျိုးအစား အားလုံး')}</option>
          {categoryOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {filtering && (
          <button type="button" className={btnGhostCls}
            onClick={() => { setSearchInput(''); setSearch(''); setBrand(''); setCategory(''); }}>
            {t('စစ်ထုတ်မှု ရှင်းမယ်')}
          </button>
        )}
      </div>

      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && products.length === 0 && (
        <Empty text={filtering
          ? t('ရှာဖွေမှုနဲ့ ကိုက်ညီတဲ့ ပစ္စည်း မရှိပါ')
          : t('ရှာတွေ့တဲ့ ပစ္စည်း မရှိသေးပါ — အောက်က ကိုယ်ပိုင်ပစ္စည်း ထည့်နိုင်ပါတယ်')} />
      )}

      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2">
        {products.map((p) => {
          const image = primaryImageUrl(p);
          const name = productDisplayName(p, t('(အမည်မရှိ)'));
          return (
            <article key={p.id} className="rounded-card border border-line bg-surface p-3">
              <button type="button" className="block w-full text-left" onClick={() => openDetail(p)}>
                {image ? (
                  <img src={image} alt="" loading="lazy"
                    className="aspect-[4/3] w-full rounded-control object-cover" />
                ) : (
                  <span className="flex aspect-[4/3] w-full items-center justify-center rounded-control bg-tint text-primary">
                    <IconBox className="h-10 w-10" />
                  </span>
                )}
                <span className="mt-3 block font-medium text-ink">{name}</span>
              </button>
              <div className="mt-1.5"><BrandCategoryChips product={p} /></div>
              <VariantCheckboxes product={p} selected={selected[p.id]}
                onToggle={toggleVariant} readOnly={readOnly} disabled={isAdded(p)} />
              <div className="mt-3 flex flex-wrap gap-2">
                {addButton(p)}
                <button type="button" className={btnGhostCls} onClick={() => openDetail(p)}>
                  {t('အသေးစိတ် ကြည့်မယ်')}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <SubmitFeedback error={submitError} done={done} />

      {detail && (
        <Modal title={productDisplayName(detail.product, t('ပစ္စည်း အသေးစိတ်'))}
          onClose={() => setDetail(null)}>
          <ImageGallery images={productImages(detail.product)}
            name={productDisplayName(detail.product)} />
          <div className="mt-3"><BrandCategoryChips product={detail.product} /></div>
          {detail.loading && <Loading />}
          {detail.error && (
            <p className="mt-3 text-sm text-warning">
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
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-sm font-semibold text-ink">{t('Variant ရွေးပါ')}</p>
            <VariantCheckboxes product={detail.product}
              selected={selected[detail.product.id]} onToggle={toggleVariant}
              readOnly={readOnly} disabled={isAdded(detail.product)} />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {addButton(detail.product)}
              <SubmitFeedback error={submitError} done={done} />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
