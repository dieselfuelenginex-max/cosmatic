import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatMinor, parseMajorToMinor } from '../lib/money.js';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, inputCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  IconAlert, IconBox, IconLayers, IconMinus, IconPlus, IconReceipt, IconSearch,
} from '../components/icons.jsx';
import {
  brandName, categoryEnum, categoryName, filterOptions, isPublished,
  primaryImageUrl, productDisplayName, productStock, productsFromResponse,
  variantPriceMinor,
} from '../lib/catalog.js';
import { SetStockControl } from '../components/SetStock.jsx';
import { AddCentral } from './CentralCatalog.jsx';
import { ShopProductItem, stockWords } from './ShopProductItem.jsx';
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
      <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
      <input className={`${inputCls} h-[52px] min-h-[52px] pl-11`} placeholder={placeholder}
        value={value} onChange={onChange} />
    </div>
  );
}

function SectionHeading({ icon, children }) {
  return (
    <h2 className={`mb-4 flex min-w-0 items-center gap-2.5 ${sectionTitleCls}`}>
      <span className="icon-circle h-10 w-10 shrink-0 ring-4 ring-primary-soft/60">
        {icon}
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </h2>
  );
}

function CheckGroup({ label, options, value, onChange, disabled }) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="mb-2 pl-2 text-[13px] font-bold text-ink">{t(label)}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <label key={v}
            className="flex min-h-12 max-w-full items-center gap-2 break-words rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold shadow-soft transition has-[:checked]:border-brand has-[:checked]:bg-tint has-[:checked]:text-primary">
            <input type="checkbox" className="h-5 w-5 shrink-0" disabled={disabled} checked={value.includes(v)}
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
  return productDisplayName(p) || t('(အမည်မရှိ)');
}
export function variantName(v) {
  return v.customVariantName || v.custom_variant_name || v.variantName
    || v.name_my || v.name || v.sku || 'Variant';
}

function AddCustom({ shopId, currency, readOnly, onAdded }) {
  const { t } = useI18n();
  const [form, setForm] = useState({
    customName: '', variant: '', sku: '', price: '', stock: '', expiryDate: '', barcode: '',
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
              ...(form.expiryDate ? { expiryDate: form.expiryDate } : {}),
              ...(form.barcode ? { barcode: form.barcode } : {}),
              ...(priceMinor !== null ? { priceMinor } : {}),
              stockQuantity,
            }],
          });
          setForm({
            customName: '', variant: '', sku: '', price: '', stock: '', expiryDate: '', barcode: '',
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
      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2">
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label={t('SKU (မထည့်လည်းရ)')}>
          <input className={inputCls} maxLength={100} value={form.sku} disabled={readOnly}
            onChange={set('sku')} />
        </Field>
        <Field label={t('သက်တမ်းကုန်ရက် (မထည့်လည်းရ)')}>
          <input className={inputCls} type="date" value={form.expiryDate} disabled={readOnly}
            onChange={set('expiryDate')} />
        </Field>
        <Field label={t('Barcode (မထည့်လည်းရ)')}>
          <input className={inputCls} maxLength={64} value={form.barcode} disabled={readOnly}
            onChange={set('barcode')} placeholder="885…" />
        </Field>
      </div>
      <button className={`${btnCls} w-full gap-2 sm:w-auto`} disabled={busy || readOnly}>
        <IconPlus className="h-4 w-4" />
        {t('ပစ္စည်း ထည့်မယ်')}
      </button>
      <SubmitFeedback error={error} done={done} />
    </form>
  );
}

/** Mockup .chips: scroll row with a fade edge so "more" is visible. */
export const chipsRowCls =
  '-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none] '
  + '[mask-image:linear-gradient(90deg,#000_88%,transparent)] '
  + 'min-[414px]:-mx-5 min-[414px]:px-5 [&::-webkit-scrollbar]:hidden';

export function FilterChip({ active, count, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-[13px] ${
        active
          ? 'btn-gradient border-transparent font-bold'
          : 'border-line-strong bg-surface font-semibold text-muted shadow-soft transition hover:bg-primary-soft'}`}>
      {children}
      {count !== undefined && (
        <span className="ml-[5px] font-semibold tabular-nums opacity-75">{count}</span>
      )}
    </button>
  );
}

/** Mockup .seg: segmented tabs, rose count badge (amber when active). */
export function SegTabs({ tabs, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label}
      className="flex gap-1 overflow-x-auto rounded-full bg-primary-soft/70 p-1 shadow-soft [mask-image:linear-gradient(90deg,#000_92%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => {
        const active = value === tab.value;
        return (
          <button key={tab.value || 'all'} type="button" role="tab" aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={`flex min-h-11 shrink-0 grow basis-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-center text-[13px] leading-[1.45] ${
              active
                ? 'bg-surface font-extrabold text-primary shadow-[0_4px_14px_rgba(216,17,95,0.20)]'
                : 'font-semibold text-muted'}`}>
            {tab.label}
            {tab.count !== undefined && tab.count > 0 && (
              <span className={`shrink-0 rounded-full px-[7px] text-[11px] font-extrabold leading-[18px] tabular-nums ${
                active ? 'bg-warning-soft text-warning' : 'bg-danger text-on-primary'}`}>
                {tab.count}
              </span>
            )}
            {tab.countText && (
              <span className="font-semibold tabular-nums opacity-75">{tab.countText}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function BarcodeScanButton({ onScan }) {
  const { t } = useI18n();
  const [msg, setMsg] = useState('');
  async function scan() {
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
      setMsg(t('ဒီဖုန်းမှာ camera scan မရပါ — barcode ရိုက်ထည့်ပါ')); return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const video = document.createElement('video');
      video.srcObject = stream; await video.play();
      const detector = new window.BarcodeDetector();
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const codes = await detector.detect(video);
        if (codes[0]?.rawValue) { onScan(codes[0].rawValue); break; }
        await new Promise((r) => setTimeout(r, 300));
      }
    } catch { setMsg(t('Camera ဖွင့်မရပါ — barcode ရိုက်ထည့်ပါ')); }
    finally { stream?.getTracks().forEach((tr) => tr.stop()); }
  }
  return (
    <span className="flex flex-col">
      <button type="button" onClick={scan}
        className="min-h-12 shrink-0 rounded-full border-[1.5px] border-line-strong bg-surface px-3 text-sm font-bold text-primary shadow-soft transition hover:bg-primary-soft min-[400px]:px-4">
        {t('Barcode scan')}
      </button>
      {msg && <span className="mt-1 max-w-40 break-words text-xs text-muted">{msg}</span>}
    </span>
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
  const all = productsFromResponse(data);
  const needle = search.trim().toLowerCase();
  const matchesCategory = (p, value) => !value || categoryEnum(p) === value
    || (value.startsWith('name:') && categoryName(p) === value.slice(5));
  const visible = all.filter((p) =>
    `${productName(p)} ${brandName(p)} ${categoryName(p)} ${
      (p.variants || []).map((v) => `${v.sku || ''} ${v.barcode || ''}`).join(' ')}`
      .toLowerCase().includes(needle)
    && matchesCategory(p, category));
  // Central-catalog categories (names, not the legacy enum) join the
  // filter once products carrying them are in the shop list.
  const extraCategories = filterOptions(all, 'category')
    .filter((o) => !CATEGORIES.some(([v, label]) => v === o.label || label === o.label));
  const lowCount = all.filter((p) => {
    const stock = productStock(p) ?? 0;
    return stock > 0 && stock <= 5;
  }).length;
  const categoryChips = [
    { value: '', label: t('အမျိုးအစား အားလုံး'), count: all.length },
    ...CATEGORIES
      .map(([v, label]) => ({
        value: v, label: t(label),
        count: all.filter((p) => matchesCategory(p, v)).length,
      }))
      .filter((c) => c.count > 0 || category === c.value),
    ...extraCategories.map((o) => ({
      value: `name:${o.label}`, label: o.label,
      count: all.filter((p) => matchesCategory(p, `name:${o.label}`)).length,
    })),
  ];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title={t('ပစ္စည်းများ')}
        subtitle={`${all.length} ${t('ပစ္စည်း')}${lowCount ? ` · ${lowCount} ${t('ခု Stock နည်း')}` : ''}`}
        action={(
          <a href="#add-custom" aria-label={t('ပစ္စည်း ထည့်မယ်')}
            className="btn-gradient flex h-12 w-12 items-center justify-center rounded-full">
            <IconPlus className="h-5 w-5" />
          </a>
        )} />
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <SearchInput placeholder={t('နာမည်၊ brand၊ SKU သို့မဟုတ် barcode ရှာမယ်')}
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <BarcodeScanButton onScan={setSearch} />
      </div>
      <div className={chipsRowCls} role="group" aria-label={t('အမျိုးအစား')}>
        {categoryChips.map((chip) => (
          <FilterChip key={chip.value || 'all'} active={category === chip.value}
            count={chip.count} onClick={() => setCategory(chip.value)}>
            {chip.label}
          </FilterChip>
        ))}
      </div>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && all.length === 0 && (
        <div className="premium-card px-5 py-8 text-center">
          <span className="icon-circle mx-auto mb-3 h-14 w-14 ring-4 ring-primary-soft/60">
            <IconBox className="h-6 w-6" />
          </span>
          <p className="mb-3 text-sm text-muted">{t('ပစ္စည်း မရှိသေးပါ — နမူနာပစ္စည်းများဖြင့် စမ်းကြည့်ပါ')}</p>
          <DemoSeedButton shopId={shopId} readOnly={readOnly} onSeeded={reload} />
        </div>
      )}
      {data && all.length > 0 && visible.length === 0 && (
        <Empty text={t('ရှာတွေ့တဲ့ ပစ္စည်း မရှိပါ')} />
      )}
      {visible.length > 0 && (
        <section className="premium-card px-4 py-1">
          <div className="divide-y divide-line">
            {visible.map((p) => (
              <ShopProductItem key={p.id} shopId={shopId} product={p}
                currency={shop.currency_code} readOnly={readOnly}
                categoryText={categoryEnum(p) ? t(categoryLabel(categoryEnum(p))) : ''}
                onChanged={reload} />
            ))}
          </div>
        </section>
      )}
      <div>
        <a href="#add-custom" className={`${btnCls} w-full gap-2`}>
          <IconPlus className="h-[18px] w-[18px]" />
          {t('ပစ္စည်း ထည့်မယ်')}
        </a>
        <p className="mt-2 text-center text-xs text-faint">
          {t('ဒါမှမဟုတ် ပစ္စည်းစာရင်းမှ ရွေးထည့်ပါ — ပုံနဲ့ အချက်အလက် ပါလာမယ်။')}
        </p>
      </div>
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

/** Mockup screen 4 row: thumb, name/meta, − count + stepper, meter. */
function InventoryRow({ shopId, variant, readOnly, busy, onStep, onChanged }) {
  const { t } = useI18n();
  const stock = variant.quantityOnHand;
  const words = stockWords(stock, stock <= 0, t);
  const pct = stock <= 0 ? 2 : Math.min(100, Math.round((stock / (stock + 10)) * 100));
  const meterCls = stock <= 0 ? 'bg-danger' : stock <= 5 ? 'bg-warning' : 'bg-gradient-to-r from-[#ec2c7d] to-primary';
  const stepBtn = 'flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface '
    + 'font-extrabold text-primary shadow-soft transition active:scale-95 '
    + 'disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <li className="py-3.5">
      <div className="flex items-center gap-3">
        {variant.image ? (
          <img src={variant.image} alt="" loading="lazy"
            className="h-[46px] w-[46px] shrink-0 rounded-2xl object-cover ring-1 ring-line" />
        ) : (
          <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-soft to-tint text-primary ring-1 ring-line">
            <IconBox className="h-5 w-5" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-[1.45] text-ink">
            {variant.productLabel}
          </span>
          <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">
            {[variant.sku, variant.variantLabel].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-primary-soft p-1 shadow-soft">
          <button type="button" className={stepBtn} aria-label={`${t('လက်ကျန်')} −1`}
            disabled={readOnly || busy || stock <= 0} onClick={() => onStep(variant, -1)}>
            <IconMinus className="h-4 w-4" />
          </button>
          <b className="min-w-[34px] text-center text-sm tabular-nums text-ink">{stock}</b>
          <button type="button" className={stepBtn} aria-label={`${t('လက်ကျန်')} +1`}
            disabled={readOnly || busy} onClick={() => onStep(variant, 1)}>
            <IconPlus className="h-4 w-4" />
          </button>
        </span>
      </div>
      <div className="mt-2 h-[7px] overflow-hidden rounded-full bg-surface-2"
        role="img" aria-label={words.text}>
        <i className={`block h-full rounded-full ${meterCls}`} style={{ width: `${pct}%` }} />
      </div>
      <p className={`mt-[7px] text-xs font-semibold ${words.cls}`}>
        {stock <= 0
          ? `${words.text} — ${t('ဝယ်သူတွေ “ကုန်သွားပြီ” လို့ မြင်ရမယ်။')}`
          : stock <= 5
            ? `${words.text} — ${t('ထပ်ဖြည့်ဖို့ စဉ်းစားပါ။')}`
            : `${t('stock လုံလောက်တယ်')} — ${words.text}`}
      </p>
      <div className="mt-2.5">
        <SetStockControl shopId={shopId} variantId={variant.id} current={stock}
          readOnly={readOnly} onSaved={onChanged}
          label={`${variant.productLabel} ${variant.variantLabel}`} />
      </div>
    </li>
  );
}

export function Inventory() {
  const { t } = useI18n();
  const { shopId } = useParams();
  const { shop, readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/products?limit=100`), [shopId]);
  const [tab, setTab] = useState('attention');
  const [variantId, setVariantId] = useState('');
  const [movementType, setMovementType] = useState('purchase');
  const [quantity, setQuantity] = useState('');
  const [steppingId, setSteppingId] = useState(null);
  const { busy, error: submitError, done, run } = useSubmit();

  const variants = productsFromResponse(data).flatMap((p) =>
    (p.variants || []).map((v) => {
      const quantityOnHand = v.quantityOnHand ?? v.quantity_on_hand
        ?? v.stockQuantity ?? v.stock ?? 0;
      return {
        ...v, quantityOnHand,
        productLabel: productName(p, t),
        variantLabel: variantName(v),
        sku: v.sku || '',
        image: primaryImageUrl(p),
        published: isPublished(p),
        priceMinor: variantPriceMinor(v),
        label: `${productName(p, t)} — ${variantName(v)} (stock ${quantityOnHand})`,
      };
    }));
  const attention = variants.filter((v) => v.quantityOnHand <= 5);
  const outPublished = variants.find((v) => v.quantityOnHand <= 0 && v.published);
  const totalUnits = variants.reduce((sum, v) => sum + Math.max(0, v.quantityOnHand), 0);
  const stockValueMinor = variants.reduce(
    (sum, v) => sum + Math.max(0, v.quantityOnHand) * (v.priceMinor || 0), 0);
  const shown = tab === 'attention' ? attention : variants;

  function step(variant, delta) {
    setSteppingId(variant.id);
    run(async () => {
      try {
        await api.post(`/shops/${shopId}/variants/${variant.id}/movements`,
          { movementType: 'adjustment', quantityDelta: delta, reason: 'stock stepper' });
        reload();
      } finally {
        setSteppingId(null);
      }
    }, t('သိမ်းပြီးပြီ'));
  }

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader title={t('Stock')}
        subtitle={data
          ? `${totalUnits.toLocaleString()} ${t('ခု')} · ${t('တန်ဖိုး')} ${
            formatMinor(stockValueMinor, shop?.currency_code || 'MMK')}`
          : t('ပစ္စည်း လက်ကျန်နဲ့ အဝင်/အထွက်')} />
      <SegTabs label={t('Stock အခြေအနေ')} value={tab} onChange={setTab} tabs={[
        { value: 'attention', label: t('ဂရုစိုက်ရန်'), count: attention.length },
        { value: 'all', label: t('Stock အားလုံး'), countText: `· ${variants.length}` },
        { value: 'movement', label: t('အဝင်/အထွက်') },
      ]} />
      {outPublished && tab !== 'movement' && (
        <div className="flex items-center gap-3 rounded-3xl border border-warning-soft bg-warning-soft/50 shadow-soft p-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning ring-4 ring-warning-soft/50">
            <IconAlert className="h-5 w-5" />
          </span>
          <p className="min-w-0 flex-1 break-words text-[13px] leading-[1.5] text-ink">
            <b>{outPublished.productLabel}</b>{' '}
            {t('Stock ကုန်နေပြီး ဆိုင်မျက်နှာမှာ ပြထားဆဲ ဖြစ်တယ်။')}
          </p>
          <button type="button" onClick={() => setTab('movement')}
            className="inline-flex min-h-11 shrink-0 items-center px-2 text-[13px] font-extrabold text-primary">
            {t('ပြင်မယ်')} →
          </button>
        </div>
      )}
      {tab !== 'movement' && (
        <section className="premium-card px-4 py-1">
          {loading && <Loading />}
          {error && <ErrorBox error={error} onRetry={reload} />}
          {data && variants.length === 0 && (
            <div className="py-4"><Empty text={t('Variant မရှိသေးပါ — ပစ္စည်းအရင် ထည့်ပါ')} /></div>
          )}
          {data && variants.length > 0 && shown.length === 0 && (
            <div className="py-4"><Empty text={t('Stock နည်းတဲ့ ပစ္စည်း မရှိပါ')} /></div>
          )}
          <ul className="divide-y divide-line">
            {shown.map((v) => (
              <InventoryRow key={v.id} shopId={shopId} variant={v} readOnly={readOnly}
                busy={busy || steppingId === v.id} onStep={step} onChanged={reload} />
            ))}
          </ul>
          <SubmitFeedback error={submitError} done={done} />
        </section>
      )}
      {tab === 'movement' && (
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
                  {
                    movementType, quantityDelta: delta,
                    ...(movementType === 'adjustment' ? { reason: 'manual adjustment' } : {}),
                  });
                setQuantity('');
                reload();
              }, t('သိမ်းပြီးပြီ'));
            }}
          >
            <Field label={t('Variant')}>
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
            <button className={`${btnCls} w-full sm:w-auto`} disabled={busy || readOnly}>{t('သိမ်းမယ်')}</button>
            <SubmitFeedback error={submitError} done={done} />
          </form>
          {shown.length > 0 && (
            <p className="mt-3 text-xs text-faint">
              {t('အပေါ်က − / + ခလုတ်နဲ့လည်း တစ်ခု ချင်း ညှိနိုင်တယ်။')}
            </p>
          )}
        </section>
      )}
      {tab !== 'movement' && (
        <button type="button" className={`${btnGhostCls} w-full gap-2`}
          onClick={() => setTab('movement')}>
          <IconPlus className="h-[18px] w-[18px]" />
          {t('Stock အဝင်/အထွက် မှတ်မယ်')}
        </button>
      )}
    </div>
  );
}
