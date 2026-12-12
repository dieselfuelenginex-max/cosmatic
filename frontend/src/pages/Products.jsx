import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from '../lib/money.js';
import {
  Empty, ErrorBox, Field, Loading, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, inputCls, useLoad, useSubmit,
} from '../components/ui.jsx';

export function productName(p) {
  return p.display_name_override || p.custom_name || p.central_name || '(အမည်မရှိ)';
}
export function variantName(v) {
  return v.customVariantName || v.sku || 'Variant';
}

function PriceEditor({ shopId, variant, currency, readOnly, onSaved }) {
  const [value, setValue] = useState(minorToMajorInput(variant.priceMinor, currency));
  const { busy, error, done, run } = useSubmit();
  return (
    <form
      className="mt-1 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const amountMinor = parseMajorToMinor(value, currency);
        if (amountMinor === null) { run(async () => { throw new Error('ဈေးနှုန်း မမှန်ပါ'); }); return; }
        run(async () => {
          await api.put(`/shops/${shopId}/variants/${variant.id}/price`, { amountMinor });
          onSaved();
        }, 'သိမ်းပြီးပြီ');
      }}
    >
      <input className={`${inputCls} max-w-32`} inputMode="decimal" value={value}
        disabled={readOnly} onChange={(e) => setValue(e.target.value)} placeholder="ဈေးနှုန်း" />
      <span className="text-sm text-slate-500">{currency}</span>
      <button className={btnGhostCls} disabled={busy || readOnly}>ဈေးသတ်မှတ်</button>
      <SubmitFeedback error={error} done={done} />
    </form>
  );
}

function AddCentral({ shopId, readOnly, onAdded }) {
  const { loading, data, error, reload } = useLoad(() => api.get('/products?limit=100'));
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState({}); // productId -> Set of variantIds (as object)
  const { busy, error: submitError, done, run } = useSubmit();

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const products = data.products.filter((p) =>
    `${p.name} ${p.name_my || ''}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-3">
      <input className={inputCls} placeholder="Central catalog မှာ ရှာမယ်…" value={search}
        onChange={(e) => setSearch(e.target.value)} />
      {products.length === 0 && <Empty text="Central catalog မှာ ပစ္စည်း မရှိသေးပါ (platform admin က ထည့်ရမယ်)" />}
      {products.map((p) => (
        <div key={p.id} className="rounded-lg border border-slate-200 p-3">
          <p className="font-medium">{p.name_my || p.name}</p>
          {p.variants.map((v) => (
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
            className={`${btnCls} mt-2`}
            disabled={busy || readOnly || !Object.values(selected[p.id] || {}).some(Boolean)}
            onClick={() => run(async () => {
              const variantIds = Object.entries(selected[p.id]).filter(([, on]) => on).map(([id]) => id);
              await api.post(`/shops/${shopId}/products`, {
                centralProductId: p.id,
                variants: variantIds.map((centralVariantId) => ({ centralVariantId })),
              });
              onAdded();
            }, 'ထည့်ပြီးပြီ')}
          >
            ဆိုင်ထဲ ထည့်မယ်
          </button>
        </div>
      ))}
      <SubmitFeedback error={submitError} done={done} />
    </div>
  );
}

function AddCustom({ shopId, readOnly, onAdded }) {
  const [customName, setCustomName] = useState('');
  const [variant, setVariant] = useState('');
  const [sku, setSku] = useState('');
  const { busy, error, done, run } = useSubmit();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api.post(`/shops/${shopId}/products`, {
            customName,
            variants: [{ customVariantName: variant, ...(sku ? { sku } : {}) }],
          });
          setCustomName(''); setVariant(''); setSku('');
          onAdded();
        }, 'ထည့်ပြီးပြီ');
      }}
    >
      <Field label="ပစ္စည်းနာမည်">
        <input className={inputCls} required maxLength={200} value={customName} disabled={readOnly}
          onChange={(e) => setCustomName(e.target.value)} />
      </Field>
      <Field label="Variant နာမည် (ဥပမာ 50ml)">
        <input className={inputCls} required maxLength={200} value={variant} disabled={readOnly}
          onChange={(e) => setVariant(e.target.value)} />
      </Field>
      <Field label="SKU (မထည့်လည်းရ)">
        <input className={inputCls} maxLength={100} value={sku} disabled={readOnly}
          onChange={(e) => setSku(e.target.value)} />
      </Field>
      <button className={btnCls} disabled={busy || readOnly}>Custom ပစ္စည်း ထည့်မယ်</button>
      <SubmitFeedback error={error} done={done} />
    </form>
  );
}

export default function Products() {
  const { shopId } = useParams();
  const { shop, readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/products?limit=100`), [shopId]);

  return (
    <div className="space-y-4">
      <section className={cardCls}>
        <h2 className="mb-3 font-semibold">ဆိုင်ပစ္စည်းများ</h2>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data?.products.length === 0 && <Empty text="ပစ္စည်း မရှိသေးပါ — အောက်မှာ ထည့်ပါ" />}
        <div className="space-y-3">
          {data?.products.map((p) => (
            <div key={p.id} className="rounded-lg border border-slate-200 p-3">
              <p className="font-medium">{productName(p)}</p>
              {p.variants.map((v) => (
                <div key={v.id} className="mt-2 border-t border-slate-100 pt-2 text-sm">
                  <p>
                    {variantName(v)} · ဈေး: {formatMinor(v.priceMinor, shop.currency_code)} ·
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
      <section className={cardCls}>
        <h2 className="mb-3 font-semibold">Central catalog က ထည့်မယ်</h2>
        <AddCentral shopId={shopId} readOnly={readOnly} onAdded={reload} />
      </section>
      <section className={cardCls}>
        <h2 className="mb-3 font-semibold">Custom ပစ္စည်း ထည့်မယ်</h2>
        <AddCustom shopId={shopId} readOnly={readOnly} onAdded={reload} />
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
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/products?limit=100`), [shopId]);
  const [variantId, setVariantId] = useState('');
  const [movementType, setMovementType] = useState('purchase');
  const [quantity, setQuantity] = useState('');
  const { busy, error: submitError, done, run } = useSubmit();

  const variants = (data?.products || []).flatMap((p) =>
    p.variants.map((v) => ({ ...v, label: `${productName(p)} — ${variantName(v)} (stock ${v.quantityOnHand})` })));

  return (
    <div className="space-y-4">
      <section className={cardCls}>
        <h2 className="mb-3 font-semibold">Stock အခြေအနေ</h2>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && variants.length === 0 && <Empty text="Variant မရှိသေးပါ — ပစ္စည်းအရင် ထည့်ပါ" />}
        <ul className="divide-y divide-slate-100 text-sm">
          {variants.map((v) => (
            <li key={v.id} className="flex justify-between py-2">
              <span>{v.label}</span>
              <span className={v.quantityOnHand <= 0 ? 'font-bold text-red-700' : ''}>{v.quantityOnHand}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className={cardCls}>
        <h2 className="mb-3 font-semibold">Stock အဝင်/အထွက်</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const qty = Number(quantity);
            if (!variantId || !Number.isInteger(qty) || qty === 0) {
              run(async () => { throw new Error('Variant နဲ့ အရေအတွက် (0 မဟုတ်) ထည့်ပါ'); });
              return;
            }
            const delta = movementType === 'sale' ? -Math.abs(qty) : qty;
            run(async () => {
              await api.post(`/shops/${shopId}/variants/${variantId}/movements`,
                { movementType, quantityDelta: delta });
              setQuantity('');
              reload();
            }, 'သိမ်းပြီးပြီ');
          }}
        >
          <Field label="Variant">
            <select className={inputCls} required value={variantId} disabled={readOnly}
              onChange={(e) => setVariantId(e.target.value)}>
              <option value="">ရွေးပါ</option>
              {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="အမျိုးအစား">
            <select className={inputCls} value={movementType} disabled={readOnly}
              onChange={(e) => setMovementType(e.target.value)}>
              {MOVEMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Field label="အရေအတွက် (ညှိခြင်းဆို အနှုတ်လည်း ထည့်နိုင်)">
            <input className={inputCls} type="number" required value={quantity} disabled={readOnly}
              onChange={(e) => setQuantity(e.target.value)} />
          </Field>
          <button className={btnCls} disabled={busy || readOnly}>သိမ်းမယ်</button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}
