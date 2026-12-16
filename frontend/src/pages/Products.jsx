import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from '../lib/money.js';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  IconAlert, IconBox, IconLayers, IconPlus, IconReceipt, IconSearch, IconTag,
} from '../components/icons.jsx';
import { DemoSeedButton } from './ShopLayout.jsx';

export const CATEGORIES = [
  ['cleanser', 'မျက်နှာသစ် (Cleanser)'],
  ['serum', 'စီရမ် (Serum)'],
  ['moisturizer', 'အစိုဓာတ်ခရင်မ် (Moisturizer)'],
  ['sunscreen', 'နေကာခရင်မ် (Sunscreen)'],
  ['makeup', 'မိတ်ကပ် (Makeup)'],
  ['other', 'အခြား'],
];
const SKIN_TYPES = [
  ['oily', 'အဆီပြန်'], ['dry', 'ခြောက်'], ['sensitive', 'ထိခိုက်လွယ်'],
  ['combination', 'ပေါင်းစပ်'], ['normal', 'ပုံမှန်'],
];
const CONCERNS = [
  ['acne', 'ဝက်ခြံ'], ['dark spots', 'အမဲစက်'], ['wrinkles', 'အရေးအကြောင်း'],
  ['pores', 'ချွေးပေါက်'], ['sun protection', 'နေကာ'],
  ['brightening', 'ကြည်လင်'], ['dryness', 'အစိုဓာတ်'],
];
const categoryLabel = (value) =>
  CATEGORIES.find(([v]) => v === value)?.[1] || value;

function SearchInput({ value, onChange, placeholder, className = '' }) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
      <input className={`${inputCls} pl-10`} placeholder={placeholder}
        value={value} onChange={onChange} />
    </div>
  );
}

function SectionHeading({ icon, children }) {
  return (
    <h2 className={`mb-3 flex items-center gap-2 ${sectionTitleCls}`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
        {icon}
      </span>
      {children}
    </h2>
  );
}

function CheckGroup({ label, options, value, onChange, disabled }) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-ink">{t(label)}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <label key={v}
            className="flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-3 py-2 text-sm has-[:checked]:border-brand has-[:checked]:bg-tint">
            <input type="checkbox" disabled={disabled} checked={value.includes(v)}
              onChange={(e) => onChange(e.target.checked
                ? [...value, v] : value.filter((x) => x !== v))} />
            {t(text)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function productName(p, t = (s) => s) {
  return p.display_name_override || p.custom_name || p.central_name || t('(အမည်မရှိ)');
}
export function variantName(v) {
  return v.customVariantName || v.sku || 'Variant';
}

function PriceEditor({ shopId, variant, currency, readOnly, onSaved }) {
  const { t } = useI18n();
  const [value, setValue] = useState(minorToMajorInput(variant.priceMinor, currency));
  const { busy, error, done, run } = useSubmit();
  return (
    <form
      className="mt-1 flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const amountMinor = parseMajorToMinor(value, currency);
        if (amountMinor === null) { run(async () => { throw new Error(t('ဈေးနှုန်း မမှန်ပါ')); }); return; }
        run(async () => {
          await api.put(`/shops/${shopId}/variants/${variant.id}/price`, { amountMinor });
          onSaved();
        }, t('သိမ်းပြီးပြီ'));
      }}
    >
      <input className={`${inputCls} w-32`} inputMode="decimal" value={value}
        disabled={readOnly} onChange={(e) => setValue(e.target.value)} placeholder={t('ဈေးနှုန်း')} />
      <span className="text-sm text-muted">{currency}</span>
      <button className={btnGhostCls} disabled={busy || readOnly}>{t('ဈေးသတ်မှတ်')}</button>
      <SubmitFeedback error={error} done={done} />
    </form>
  );
}

function AddCentral({ shopId, readOnly, onAdded }) {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/products?limit=100'));
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState({}); // productId -> Set of variantIds (as object)
  const { busy, error: submitError, done, run } = useSubmit();

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const products = (data.products || []).filter((p) =>
    `${p.name} ${p.name_my || ''}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-3">
      <SearchInput placeholder={t('ပစ္စည်း ရှာမယ်…')} value={search}
        onChange={(e) => setSearch(e.target.value)} />
      {products.length === 0 && <Empty text={t('ရှာတွေ့တဲ့ ပစ္စည်း မရှိသေးပါ — အောက်က ကိုယ်ပိုင်ပစ္စည်း ထည့်နိုင်ပါတယ်')} />}
      <div className="divide-y divide-line">
        {products.map((p) => (
          <div key={p.id} className="py-3 first:pt-1 last:pb-1">
            <p className="font-medium text-ink">{p.name_my || p.name}</p>
            {(p.variants || []).map((v) => (
              <label key={v.id} className="mt-1 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={Boolean(selected[p.id]?.[v.id])}
                  onChange={(e) => setSelected((s) => ({
                    ...s, [p.id]: { ...s[p.id], [v.id]: e.target.checked },
                  }))}
                />
                {v.name}{v.sku ? ` (${v.sku})` : ''}
              </label>
            ))}
            <button
              className={`${btnCls} mt-2 gap-1.5`}
              disabled={busy || readOnly || !Object.values(selected[p.id] || {}).some(Boolean)}
              onClick={() => run(async () => {
                const variantIds = Object.entries(selected[p.id]).filter(([, on]) => on).map(([id]) => id);
                await api.post(`/shops/${shopId}/products`, {
                  centralProductId: p.id,
                  variants: variantIds.map((centralVariantId) => ({ centralVariantId })),
                });
                onAdded();
              }, t('ထည့်ပြီးပြီ'))}
            >
              <IconPlus className="h-4 w-4" />
              {t('ဆိုင်ထဲ ထည့်မယ်')}
            </button>
          </div>
        ))}
      </div>
      <SubmitFeedback error={submitError} done={done} />
    </div>
  );
}

function AddCustom({ shopId, currency, readOnly, onAdded }) {
  const { t } = useI18n();
  const [form, setForm] = useState({
    customName: '', variant: '', sku: '', price: '', stock: '',
    category: 'other', imageUrl: '', keyIngredients: '',
    howToUse: '', avoidWarnings: '',
  });
  const [skinTypes, setSkinTypes] = useState([]);
  const [targetConcerns, setTargetConcerns] = useState([]);
  const { busy, error, done, run } = useSubmit();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const priceMinor = form.price ? parseMajorToMinor(form.price, currency) : null;
        if (form.price && priceMinor === null) {
          run(async () => { throw new Error(t('ဈေးနှုန်း မမှန်ပါ')); });
          return;
        }
        const stockQuantity = form.stock === '' ? 0 : Number(form.stock);
        if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
          run(async () => { throw new Error(t('Stock အရေအတွက် မမှန်ပါ')); });
          return;
        }
        run(async () => {
          await api.post(`/shops/${shopId}/products`, {
            customName: form.customName,
            category: form.category,
            ...(form.imageUrl ? { imageUrl: form.imageUrl } : {}),
            ...(skinTypes.length ? { skinTypes } : {}),
            ...(targetConcerns.length ? { targetConcerns } : {}),
            ...(form.keyIngredients
              ? { keyIngredients: form.keyIngredients.split(',').map((s) => s.trim()).filter(Boolean) }
              : {}),
            ...(form.howToUse ? { howToUse: form.howToUse } : {}),
            ...(form.avoidWarnings ? { avoidWarnings: form.avoidWarnings } : {}),
            variants: [{
              customVariantName: form.variant,
              ...(form.sku ? { sku: form.sku } : {}),
              ...(priceMinor !== null ? { priceMinor } : {}),
              stockQuantity,
            }],
          });
          setForm({
            customName: '', variant: '', sku: '', price: '', stock: '',
            category: 'other', imageUrl: '', keyIngredients: '',
            howToUse: '', avoidWarnings: '',
          });
          setSkinTypes([]); setTargetConcerns([]);
          onAdded();
        }, t('ထည့်ပြီးပြီ'));
      }}
    >
      <Field label={t('ပစ္စည်းနာမည်')}>
        <input className={inputCls} required maxLength={200} value={form.customName}
          disabled={readOnly} onChange={set('customName')} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t('အရွယ်အစား / Variant (ဥပမာ 50ml)')}>
          <input className={inputCls} required maxLength={200} value={form.variant}
            disabled={readOnly} onChange={set('variant')} />
        </Field>
        <Field label={t('အမျိုးအစား')}>
          <select className={inputCls} value={form.category} disabled={readOnly}
            onChange={set('category')}>
            {CATEGORIES.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
          </select>
        </Field>
        <Field label={`${t('ဈေးနှုန်း')} (${currency})`}>
          <input className={inputCls} inputMode="decimal" value={form.price}
            disabled={readOnly} onChange={set('price')} placeholder={t('ဥပမာ 18500')} />
        </Field>
        <Field label={t('Stock အရေအတွက်')}>
          <input className={inputCls} type="number" min="0" value={form.stock}
            disabled={readOnly} onChange={set('stock')} placeholder="0" />
        </Field>
      </div>
      <Field label={t('ပုံ URL (မထည့်လည်းရ)')}>
        <input className={inputCls} type="url" value={form.imageUrl}
          disabled={readOnly} onChange={set('imageUrl')} placeholder="https://…" />
      </Field>
      <CheckGroup label="သင့်တော်တဲ့ အသားအရေ" options={SKIN_TYPES}
        value={skinTypes} onChange={setSkinTypes} disabled={readOnly} />
      <CheckGroup label="ရည်ရွယ်ချက်" options={CONCERNS}
        value={targetConcerns} onChange={setTargetConcerns} disabled={readOnly} />
      <Field label={t('အဓိကပါဝင်ပစ္စည်း (ကော်မာခွဲ၍ ရေးပါ)')}>
        <input className={inputCls} value={form.keyIngredients} disabled={readOnly}
          onChange={set('keyIngredients')} placeholder="niacinamide, zinc" />
      </Field>
      <Field label={t('အသုံးပြုနည်း (မထည့်လည်းရ)')}>
        <textarea className={`${inputCls} h-auto py-2.5`} rows={2} maxLength={2000} value={form.howToUse}
          disabled={readOnly} onChange={set('howToUse')} />
      </Field>
      <Field label={t('သတိပြုရန် (မထည့်လည်းရ)')}>
        <textarea className={`${inputCls} h-auto py-2.5`} rows={2} maxLength={2000} value={form.avoidWarnings}
          disabled={readOnly} onChange={set('avoidWarnings')} />
      </Field>
      <Field label={t('SKU (မထည့်လည်းရ)')}>
        <input className={inputCls} maxLength={100} value={form.sku} disabled={readOnly}
          onChange={set('sku')} />
      </Field>
      <button className={`${btnCls} gap-1.5`} disabled={busy || readOnly}>
        <IconPlus className="h-4 w-4" />
        {t('ပစ္စည်း ထည့်မယ်')}
      </button>
      <SubmitFeedback error={error} done={done} />
    </form>
  );
}

export default function Products() {
  const { t } = useI18n();
  const { shopId } = useParams();
  const { shop, readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/products?limit=100`), [shopId]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const all = data?.products || [];
  const visible = all.filter((p) =>
    productName(p).toLowerCase().includes(search.trim().toLowerCase())
    && (!category || p.category === category));
  const lowCount = all.filter((p) => (p.stockQuantity ?? 0) > 0 && p.stockQuantity <= 5).length;
  const customCount = all.filter((p) => !p.central_product_id).length;

  return (
    <div className="space-y-4">
      <PageHeader title={t('ပစ္စည်းများ')} subtitle={t('ဆိုင်ပစ္စည်း စာရင်းနဲ့ stock')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label={t('စုစုပေါင်း')} value={all.length} sub={t('ပစ္စည်း စုစုပေါင်း')}
          icon={<IconBox className="h-5 w-5" />} />
        <KpiCard label={t('ရောင်းချနေ')}
          value={all.filter((p) => (p.stockQuantity ?? 0) > 0).length}
          sub={t('stock ရှိတဲ့ ပစ္စည်း')} icon={<IconTag className="h-5 w-5" />} />
        <KpiCard label={t('Stock နည်း')} value={lowCount} sub={t('stock ၁–၅ ခု')}
          icon={<IconAlert className="h-5 w-5" />} />
        <KpiCard label={t('ကိုယ်ပိုင်')} value={customCount} sub={t('ကိုယ်ပိုင်ပစ္စည်း')}
          icon={<IconLayers className="h-5 w-5" />} />
      </div>
      <section className={`${cardCls} sm:p-5`}>
        <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchInput className="flex-1 sm:min-w-52" placeholder={t('ပစ္စည်း ရှာမယ်…')}
            value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="flex gap-2">
            <select className={`${inputCls} min-w-0 flex-1 sm:w-52 sm:flex-none`} value={category}
              onChange={(e) => setCategory(e.target.value)} aria-label={t('အမျိုးအစား')}>
              <option value="">{t('အမျိုးအစား အားလုံး')}</option>
              {CATEGORIES.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
            </select>
            <a href="#add-custom" className={`${btnCls} gap-1.5`}>
              <IconPlus className="h-4 w-4" />
              {t('ထည့်မယ်')}
            </a>
          </div>
        </div>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data?.products.length === 0 && (
          <div className="py-6 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
              <IconBox className="h-6 w-6" />
            </span>
            <p className="mb-3 text-sm text-muted">{t('ပစ္စည်း မရှိသေးပါ — နမူနာပစ္စည်းများဖြင့် စမ်းကြည့်ပါ')}</p>
            <DemoSeedButton shopId={shopId} readOnly={readOnly} onSeeded={reload} />
          </div>
        )}
        {data && data.products.length > 0 && visible.length === 0 && (
          <Empty text={t('ရှာတွေ့တဲ့ ပစ္စည်း မရှိပါ')} />
        )}
        <div className="divide-y divide-line">
          {visible.map((p) => (
            <div key={p.id} className="py-4 first:pt-2 last:pb-1">
              <div className="flex items-start gap-3">
                {p.image_url ? (
                  <img src={p.image_url} alt="" loading="lazy"
                    className="h-16 w-16 shrink-0 rounded-control object-cover" />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-control bg-tint text-primary">
                    <IconBox className="h-7 w-7" />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="font-medium text-ink">{productName(p, t)}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {p.category && (
                      <span className={`${chipCls} bg-tint text-primary`}>
                        {t(categoryLabel(p.category))}
                      </span>
                    )}
                    {(p.stockQuantity ?? 0) <= 0 ? (
                      <span className={`${chipCls} bg-danger-soft text-danger`}>{t('Stock ကုန်')}</span>
                    ) : p.stockQuantity <= 5 ? (
                      <span className={`${chipCls} bg-warning-soft text-warning`}>{t('Stock နည်း')}</span>
                    ) : (
                      <span className={`${chipCls} bg-success-soft text-success`}>{t('ရောင်းချနေ')}</span>
                    )}
                  </p>
                  <p className="mt-1.5 text-sm">
                    <span className="font-semibold text-ink">
                      {formatMinor(p.priceMinor, shop.currency_code)}
                    </span>
                    <span className="text-muted">{' · '}Stock: {p.stockQuantity ?? 0}</span>
                  </p>
                </div>
              </div>
              {(p.variants || []).map((v) => (
                <div key={v.id} className="mt-2 border-t border-line pt-2 text-sm">
                  <p>
                    {variantName(v)} · {t('ဈေးနှုန်း')}: {formatMinor(v.priceMinor, shop.currency_code)} ·
                    Stock: {v.quantityOnHand}
                  </p>
                  <PriceEditor shopId={shopId} variant={v} currency={shop.currency_code}
                    readOnly={readOnly} onSaved={reload} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>
      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconLayers className="h-[18px] w-[18px]" />}>
          {t('ပစ္စည်းစာရင်းမှ ထည့်မယ်')}
        </SectionHeading>
        <AddCentral shopId={shopId} readOnly={readOnly} onAdded={reload} />
      </section>
      <section className={`${cardCls} sm:p-5`} id="add-custom">
        <SectionHeading icon={<IconBox className="h-[18px] w-[18px]" />}>
          {t('ကိုယ်ပိုင်ပစ္စည်း ထည့်မယ်')}
        </SectionHeading>
        <AddCustom shopId={shopId} currency={shop.currency_code} readOnly={readOnly} onAdded={reload} />
      </section>
    </div>
  );
}

const MOVEMENT_TYPES = [
  ['purchase', 'ဝယ်ထည့် (+)'],
  ['opening', 'အစပြု stock (+)'],
  ['return', 'ပြန်အပ် (+)'],
  ['adjustment', 'ညှိခြင်း (+/−)'],
  ['sale', 'ရောင်း (−)'],
];

export function Inventory() {
  const { t } = useI18n();
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/products?limit=100`), [shopId]);
  const [variantId, setVariantId] = useState('');
  const [movementType, setMovementType] = useState('purchase');
  const [quantity, setQuantity] = useState('');
  const { busy, error: submitError, done, run } = useSubmit();

  const variants = (data?.products || []).flatMap((p) =>
    (p.variants || []).map((v) => ({ ...v, label: `${productName(p, t)} — ${variantName(v)} (stock ${v.quantityOnHand})` })));

  return (
    <div className="space-y-4">
      <PageHeader title="Stock" subtitle={t('ပစ္စည်း လက်ကျန်နဲ့ အဝင်/အထွက်')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Variants" value={variants.length} sub={t('variant စုစုပေါင်း')}
          icon={<IconLayers className="h-5 w-5" />} />
        <KpiCard label={t('stock ရှိတဲ့ ပစ္စည်း')}
          value={variants.filter((v) => v.quantityOnHand > 5).length} sub={t('stock လုံလောက်တယ်')}
          icon={<IconBox className="h-5 w-5" />} />
        <KpiCard label={t('Stock နည်း')}
          value={variants.filter((v) => v.quantityOnHand > 0 && v.quantityOnHand <= 5).length}
          sub={t('stock ၁–၅ ခု')} icon={<IconAlert className="h-5 w-5" />} />
        <KpiCard label={t('Stock ကုန်')}
          value={variants.filter((v) => v.quantityOnHand <= 0).length} sub={t('stock ကုန်')}
          icon={<IconAlert className="h-5 w-5" />} />
      </div>
      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconLayers className="h-[18px] w-[18px]" />}>
          {t('Stock အခြေအနေ')}
        </SectionHeading>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && variants.length === 0 && <Empty text={t('Variant မရှိသေးပါ — ပစ္စည်းအရင် ထည့်ပါ')} />}
        <ul className="divide-y divide-line text-sm">
          {variants.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">{v.label}</span>
              <span className={`${chipCls} shrink-0 ${v.quantityOnHand <= 0
                ? 'bg-danger-soft text-danger'
                : v.quantityOnHand <= 5
                  ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
                {v.quantityOnHand <= 0 ? t('Stock ကုန်') : v.quantityOnHand}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconReceipt className="h-[18px] w-[18px]" />}>
          {t('Stock အဝင်/အထွက်')}
        </SectionHeading>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const qty = Number(quantity);
            if (!variantId || !Number.isInteger(qty) || qty === 0) {
              run(async () => { throw new Error(t('Variant နဲ့ အရေအတွက် (0 မဟုတ်) ထည့်ပါ')); });
              return;
            }
            const delta = movementType === 'sale' ? -Math.abs(qty) : qty;
            run(async () => {
              await api.post(`/shops/${shopId}/variants/${variantId}/movements`,
                { movementType, quantityDelta: delta });
              setQuantity('');
              reload();
            }, t('သိမ်းပြီးပြီ'));
          }}
        >
          <Field label="Variant">
            <select className={inputCls} required value={variantId} disabled={readOnly}
              onChange={(e) => setVariantId(e.target.value)}>
              <option value="">{t('ရွေးပါ')}</option>
              {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </Field>
          <Field label={t('အမျိုးအစား')}>
            <select className={inputCls} value={movementType} disabled={readOnly}
              onChange={(e) => setMovementType(e.target.value)}>
              {MOVEMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </Field>
          <Field label={t('အရေအတွက် (ညှိခြင်းဆို အနှုတ်လည်း ထည့်နိုင်)')}>
            <input className={inputCls} type="number" required value={quantity} disabled={readOnly}
              onChange={(e) => setQuantity(e.target.value)} />
          </Field>
          <button className={btnCls} disabled={busy || readOnly}>{t('သိမ်းမယ်')}</button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}
