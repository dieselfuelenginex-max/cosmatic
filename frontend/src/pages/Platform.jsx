import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { api } from '../lib/api.js';
import { LangToggle, useI18n } from '../lib/i18n.jsx';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from '../lib/money.js';
import { asList, fmtDate, fmtDateTime, pick, pickMinor } from '../lib/shape.js';
import {
  IconBag, IconBox, IconChart, IconChevronRight, IconCrown, IconKey,
  IconPlus, IconReceipt, IconShield, IconStore,
} from '../components/icons.jsx';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, PermissionBox, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

// Platform admin — visible only when GET /platform/overview
// succeeds for the signed-in user (server-derived, never a
// client-side role flag). Otherwise a permission state is shown.
const TABS = [
  ['', 'အကျဉ်း', IconChart],
  ['shops', 'ဆိုင်များ', IconStore],
  ['catalog', 'Catalog', IconBox],
  ['plans', 'Plan များ', IconCrown],
  ['subscriptions', 'Subscription များ', IconReceipt],
  ['invoices', 'Invoice များ', IconBag],
  ['audit', 'Audit မှတ်တမ်း', IconShield],
  ['mfa', 'MFA', IconKey],
];

export default function PlatformLayout() {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/platform/overview'));

  return (
    <div className="mx-auto min-h-dvh w-full max-w-6xl px-5 pb-16 pt-5 lg:px-10 lg:pt-8">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/shops" className="inline-flex items-center gap-1 text-sm font-medium text-brand">
            <IconChevronRight className="h-4 w-4 rotate-180" />
            {t('ဆိုင်များ')}
          </Link>
          <h1 className="mt-1 flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-ink">
            <span className="flex h-9 w-9 items-center justify-center rounded-control bg-primary text-white">
              <IconShield className="h-5 w-5" />
            </span>
            {t('Platform စီမံခန့်ခွဲမှု')}
          </h1>
        </div>
        <LangToggle />
      </header>

      {loading && <Loading />}
      {error && (error.status === 403 || error.status === 404) && (
        <PermissionBox text={t('ဒီအပိုင်းကို platform admin သာ သုံးနိုင်ပါတယ်')} />
      )}
      {error && error.status !== 403 && error.status !== 404 && (
        <ErrorBox error={error} onRetry={reload} />
      )}
      {data && (
        <>
          <nav className="mb-5 flex flex-wrap gap-2" aria-label={t('Platform စီမံခန့်ခွဲမှု')}>
            {TABS.map(([path, label, Icon]) => (
              <NavLink
                key={path || 'overview'}
                to={path ? `/platform/${path}` : '/platform'}
                end={path === ''}
                className={({ isActive }) => (isActive
                  ? 'inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 py-2 text-[13px] font-medium text-white'
                  : 'inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] text-muted')}
              >
                <Icon className="h-4 w-4" />
                {t(label)}
              </NavLink>
            ))}
          </nav>
          <Outlet context={{ overview: data }} />
        </>
      )}
    </div>
  );
}

function scalarEntries(obj) {
  if (!obj || typeof obj !== 'object') return [];
  const source = obj.overview && typeof obj.overview === 'object' ? obj.overview : obj;
  return Object.entries(source).filter(([, v]) =>
    ['string', 'number', 'boolean'].includes(typeof v));
}

export function PlatformOverview() {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/platform/overview'));
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const entries = scalarEntries(data);
  const known = [
    ['shops', t('ဆိုင်များ')], ['users', t('အသုံးပြုသူများ')],
    ['orders', t('အော်ဒါ')], ['products', t('ပစ္စည်း')],
    ['activeSubscriptions', 'Active subscriptions'],
    ['openInvoices', t('မပေးရသေးတဲ့ invoice')],
  ].filter(([key]) => typeof (data?.overview ?? data)?.[key] === 'number');
  const rest = entries.filter(([key]) => !known.some(([k]) => k === key));

  return (
    <div className="space-y-4">
      <PageHeader title={t('အကျဉ်း')} subtitle={t('Platform အခြေအနေ')} />
      {entries.length === 0 && <Empty text={t('အချက်အလက် မရှိသေးပါ')} />}
      {known.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {known.map(([key, label]) => (
            <KpiCard key={key} label={label} value={(data.overview ?? data)[key]} icon={IconChart} />
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <section className={cardCls}>
          <dl className="divide-y divide-line text-sm">
            {rest.map(([key, value]) => (
              <div key={key} className="flex items-center justify-between gap-3 py-2.5">
                <dt className="truncate text-muted">{key}</dt>
                <dd className="shrink-0 font-medium text-ink">{String(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

const SHOP_STATUSES = ['active', 'suspended', 'disabled'];

export function PlatformShops() {
  const { t, lang } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/platform/shops?limit=100'));
  const { busy, error: submitError, done, run } = useSubmit();
  const [search, setSearch] = useState('');
  const shops = asList(data, 'shops').filter((s) =>
    `${s.name || ''} ${s.slug || ''} ${s.ownerEmail || s.owner_email || ''}`
      .toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-4">
      <PageHeader title={t('ဆိုင်များ')} subtitle={t('ဆိုင် အခြေအနေ စီမံမယ်')} />
      <input className={inputCls} placeholder={t('ဆိုင် ရှာမယ်…')} value={search}
        onChange={(e) => setSearch(e.target.value)} />
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && shops.length === 0 && <Empty text={t('ဆိုင် မတွေ့ပါ')} />}
      {data && shops.length > 0 && (
        <section className={cardCls}>
          <ul className="divide-y divide-line text-sm">
            {shops.map((shop) => (
              <li key={shop.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{shop.name}</span>
                  <span className="block truncate text-muted">
                    {[shop.slug, pick(shop, 'ownerEmail', 'owner_email'),
                      fmtDate(pick(shop, 'createdAt', 'created_at'), lang)]
                      .filter((v) => v && v !== '—').join(' · ')}
                  </span>
                </span>
                <span className={`${chipCls} ${shop.status === 'active'
                  ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                  {shop.status || '—'}
                </span>
                <select
                  aria-label={t('အခြေအနေ')}
                  className={`${inputCls} h-10 w-auto`}
                  value={shop.status || 'active'}
                  disabled={busy}
                  onChange={(e) => {
                    const status = e.target.value;
                    if (!window.confirm(`${shop.name} → ${status}?`)) { reload(); return; }
                    run(async () => {
                      const reason = window.prompt(t('အကြောင်းရင်း')) || 'status change';
                      await api.patch(`/platform/shops/${shop.id}/status`, { status, reason });
                      reload();
                    }, t('သိမ်းပြီးပြီ'));
                  }}
                >
                  {shop.status && !SHOP_STATUSES.includes(shop.status) && (
                    <option value={shop.status}>{shop.status}</option>
                  )}
                  {SHOP_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </li>
            ))}
          </ul>
          <SubmitFeedback error={submitError} done={done} />
        </section>
      )}
    </div>
  );
}

// ---- Central catalog CRUD (categories / brands / products / ingredients)
const CATALOG_KINDS = [
  ['categories', 'Category များ'],
  ['brands', 'Brand များ'],
  ['products', 'ပစ္စည်း'],
  ['ingredients', 'ပါဝင်ပစ္စည်းများ'],
];

function CatalogKind({ kind }) {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(async () => {
    const main = await api.get(`/platform/${kind}?limit=100`);
    if (kind !== 'products') return { main, categories: [], brands: [] };
    const [categories, brands] = await Promise.all([
      api.get('/platform/categories?limit=100').catch(() => ({ categories: [] })),
      api.get('/platform/brands?limit=100').catch(() => ({ brands: [] })),
    ]);
    return { main, categories: asList(categories, 'categories'), brands: asList(brands, 'brands') };
  }, [kind]);
  const { busy, error: submitError, done, run } = useSubmit();
  const [form, setForm] = useState({ name: '', slug: '', description: '', categoryId: '', brandId: '' });
  const [editingId, setEditingId] = useState(null);
  const items = asList(data?.main ?? data, kind, 'items');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function payload() {
    const body = { name: form.name.trim() };
    if (form.slug.trim()) body.slug = form.slug.trim();
    if (kind === 'products') {
      if (form.description.trim()) body.description = form.description.trim();
      if (form.categoryId.trim()) body.categoryId = form.categoryId.trim();
      if (form.brandId.trim()) body.brandId = form.brandId.trim();
    }
    return body;
  }

  return (
    <div className="space-y-4">
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && items.length === 0 && <Empty text={t('အချက်အလက် မရှိသေးပါ')} />}
        <ul className="divide-y divide-line text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">
                  {pick(item, 'name', 'title') || '(အမည်မရှိ)'}
                </span>
                <span className="block truncate text-muted">
                  {[item.slug, pick(item, 'status'),
                    pick(item, 'categoryName', 'category_name'),
                    pick(item, 'brandName', 'brand_name')]
                    .filter(Boolean).join(' · ') || item.id}
                </span>
              </span>
              <button
                className={btnGhostCls}
                disabled={busy}
                onClick={() => {
                  setEditingId(item.id);
                  setForm({
                    name: item.name || '', slug: item.slug || '',
                    description: item.description || '',
                    categoryId: pick(item, 'categoryId', 'category_id') || '',
                    brandId: pick(item, 'brandId', 'brand_id') || '',
                  });
                }}
              >
                {t('ပြင်မယ်')}
              </button>
              <button
                className={`${btnGhostCls} text-danger`}
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(t('ဖျက်မှာ သေချာလား?'))) return;
                  run(async () => {
                    await api.delete(`/platform/${kind}/${item.id}`);
                    reload();
                  }, t('ဖျက်ပြီးပြီ'));
                }}
              >
                {t('ဖျက်မယ်')}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>
          {editingId ? t('ပြင်မယ်') : t('အသစ် ထည့်မယ်')}
        </h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              if (editingId) await api.patch(`/platform/${kind}/${editingId}`, payload());
              else await api.post(`/platform/${kind}`, payload());
              setForm({ name: '', slug: '', description: '', categoryId: '', brandId: '' });
              setEditingId(null);
              reload();
            }, t('သိမ်းပြီးပြီ'));
          }}
        >
          <Field label={t('နာမည်')}>
            <input className={inputCls} required maxLength={200} value={form.name} onChange={set('name')} />
          </Field>
          <Field label="Slug">
            <input className={inputCls} maxLength={200} value={form.slug} onChange={set('slug')} />
          </Field>
          {kind === 'products' && (
            <>
              <Field label={t('ဖော်ပြချက်')}>
                <input className={inputCls} maxLength={2000} value={form.description} onChange={set('description')} />
              </Field>
              <Field label={t('အမျိုးအစား')}>
                <select className={inputCls} value={form.categoryId} onChange={set('categoryId')}>
                  <option value="">{t('မရွေးထား')}</option>
                  {(data?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name || c.id}</option>
                  ))}
                </select>
              </Field>
              <Field label="Brand">
                <select className={inputCls} value={form.brandId} onChange={set('brandId')}>
                  <option value="">{t('မရွေးထား')}</option>
                  {(data?.brands || []).map((b) => (
                    <option key={b.id} value={b.id}>{b.name || b.id}</option>
                  ))}
                </select>
              </Field>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <button className={btnCls} disabled={busy}>
              <IconPlus className="h-4 w-4" />
              {editingId ? t('သိမ်းမယ်') : t('ထည့်မယ်')}
            </button>
            {editingId && (
              <button type="button" className={btnGhostCls} disabled={busy}
                onClick={() => { setEditingId(null); setForm({ name: '', slug: '', description: '', categoryId: '', brandId: '' }); }}>
                {t('မပြင်တော့ပါ')}
              </button>
            )}
          </div>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}

export function PlatformCatalog() {
  const { t } = useI18n();
  const [kind, setKind] = useState('categories');
  return (
    <div className="space-y-4">
      <PageHeader title="Catalog" subtitle={t('အလယ်ပစ္စည်းစာရင်း စီမံမယ်')} />
      <div className="flex flex-wrap gap-2">
        {CATALOG_KINDS.map(([value, label]) => (
          <button key={value} type="button" onClick={() => setKind(value)}
            className={kind === value
              ? 'min-h-10 whitespace-nowrap rounded-full bg-primary px-3.5 py-2 text-[13px] font-medium text-white'
              : 'min-h-10 whitespace-nowrap rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] text-muted'}>
            {t(label)}
          </button>
        ))}
      </div>
      <CatalogKind key={kind} kind={kind} />
    </div>
  );
}

export function PlatformPlans() {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/platform/plans'));
  const { busy, error: submitError, done, run } = useSubmit();
  const [form, setForm] = useState({ name: '', price: '', currencyCode: 'MMK' });
  const [editingId, setEditingId] = useState(null);
  const plans = asList(data, 'plans');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <PageHeader title={t('Plan များ')} subtitle={t('Subscription plan များ စီမံမယ်')} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && plans.length === 0 && <Empty text={t('Plan မရှိသေးပါ')} />}
        <ul className="divide-y divide-line text-sm">
          {plans.map((plan) => {
            const priceMinor = pickMinor(plan, 'priceMinor', 'price_minor');
            const currency = pick(plan, 'currencyCode', 'currency_code') || 'MMK';
            return (
              <li key={plan.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{plan.name || plan.code || plan.id}</span>
                  <span className="block truncate text-muted">
                    {[priceMinor != null ? `${formatMinor(priceMinor, currency)}/${t('လ')}` : null,
                      pick(plan, 'status'), plan.code].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <button className={btnGhostCls} disabled={busy}
                  onClick={() => {
                    setEditingId(plan.id);
                    setForm({
                      name: plan.name || '',
                      price: priceMinor != null ? minorToMajorInput(priceMinor, currency) : '',
                      currencyCode: currency,
                    });
                  }}>
                  {t('ပြင်မယ်')}
                </button>
                
              </li>
            );
          })}
        </ul>
      </section>
      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>{editingId ? t('ပြင်မယ်') : t('Plan အသစ်')}</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const priceMinor = parseMajorToMinor(form.price || '0', form.currencyCode);
            if (priceMinor === null) {
              run(async () => { throw new Error(t('ဈေးနှုန်း မမှန်ပါ')); });
              return;
            }
            run(async () => {
              const body = { name: form.name.trim(), priceMinor, currencyCode: form.currencyCode };
              if (!editingId) throw new Error(t('Plan အသစ် မဆောက်နိုင်ပါ — ရှိပြီးသား plan ကို ပြင်ပါ'));
              await api.patch(`/platform/plans/${editingId}`, body);
              setForm({ name: '', price: '', currencyCode: 'MMK' });
              setEditingId(null);
              reload();
            }, t('သိမ်းပြီးပြီ'));
          }}
        >
          <Field label={t('နာမည်')}>
            <input className={inputCls} required maxLength={200} value={form.name} onChange={set('name')} />
          </Field>
          <Field label={`${t('ဈေးနှုန်း')} / ${t('လ')}`}>
            <input className={inputCls} inputMode="decimal" value={form.price} onChange={set('price')} />
          </Field>
          <Field label={t('ငွေကြေး')}>
            <input className={inputCls} maxLength={3} value={form.currencyCode} onChange={set('currencyCode')} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button className={btnCls} disabled={busy}>
              {editingId ? t('သိမ်းမယ်') : t('ထည့်မယ်')}
            </button>
            {editingId && (
              <button type="button" className={btnGhostCls} disabled={busy}
                onClick={() => { setEditingId(null); setForm({ name: '', price: '', currencyCode: 'MMK' }); }}>
                {t('မပြင်တော့ပါ')}
              </button>
            )}
          </div>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}

export function PlatformSubscriptions() {
  const { t, lang } = useI18n();
  const { loading, data, error, reload } = useLoad(async () => {
    const [subs, shops, plans] = await Promise.all([
      api.get('/platform/subscriptions?limit=100'),
      api.get('/platform/shops?limit=100').catch(() => ({ shops: [] })),
      api.get('/platform/plans').catch(() => ({ plans: [] })),
    ]);
    return { subs, shops: asList(shops, 'shops'), plans: asList(plans, 'plans') };
  });
  const { busy, error: submitError, done, run } = useSubmit();
  const [shopId, setShopId] = useState('');
  const [planId, setPlanId] = useState('');
  const subs = asList(data?.subs, 'subscriptions');

  return (
    <div className="space-y-4">
      <PageHeader title={t('Subscription များ')} subtitle={t('ဆိုင်တိုင်းရဲ့ subscription')} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && subs.length === 0 && <Empty text={t('Subscription မရှိသေးပါ')} />}
        <ul className="divide-y divide-line text-sm">
          {subs.map((sub) => (
            <li key={sub.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">
                  {pick(sub, 'shopName', 'shop_name') || pick(sub, 'shopId', 'shop_id') || sub.id}
                </span>
                <span className="block truncate text-muted">
                  {[pick(sub, 'planName', 'plan_name'),
                    fmtDate(pick(sub, 'currentPeriodEnd', 'current_period_end'), lang)]
                    .filter((v) => v && v !== '—').join(' · ')}
                </span>
              </span>
              <span className={`${chipCls} bg-tint text-primary`}>
                {pick(sub, 'effectiveStatus', 'status') || '—'}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>{t('ဆိုင်ကို plan သတ်မှတ်မယ်')}</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.post(`/platform/shops/${shopId}/subscription`, { action: 'change', planId, reason: 'plan assignment from platform admin' });
              reload();
            }, t('သိမ်းပြီးပြီ'));
          }}
        >
          <Field label={t('ဆိုင်')}>
            <select className={inputCls} required value={shopId} onChange={(e) => setShopId(e.target.value)}>
              <option value="">{t('ရွေးပါ')}</option>
              {(data?.shops || []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.slug})</option>)}
            </select>
          </Field>
          <Field label="Plan">
            <select className={inputCls} required value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">{t('ရွေးပါ')}</option>
              {(data?.plans || []).map((p) => <option key={p.id} value={p.id}>{p.name || p.code || p.id}</option>)}
            </select>
          </Field>
          <button className={btnCls} disabled={busy}>{t('သတ်မှတ်မယ်')}</button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}

export function PlatformInvoices() {
  const { t, lang } = useI18n();
  const { loading, data, error, reload } = useLoad(async () => {
    const [invoices, shops] = await Promise.all([
      api.get('/platform/invoices?limit=100'),
      api.get('/platform/shops?limit=100').catch(() => ({ shops: [] })),
    ]);
    return { invoices, shops: asList(shops, 'shops') };
  });
  const { busy, error: submitError, done, run } = useSubmit();
  const [form, setForm] = useState({ shopId: '', amount: '', currencyCode: 'MMK' });
  const [payFor, setPayFor] = useState(null);
  const [pay, setPay] = useState({ amount: '', method: 'kbzpay', reference: '' });
  const invoices = asList(data?.invoices, 'invoices');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setPayField = (k) => (e) => setPay((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <PageHeader title={t('Invoice များ')} subtitle={t('Subscription invoice နဲ့ ငွေပေးချေမှု')} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && invoices.length === 0 && <Empty text={t('Invoice မရှိသေးပါ')} />}
        <ul className="divide-y divide-line text-sm">
          {invoices.map((inv) => {
            const amountMinor = pickMinor(inv, 'amountMinor', 'amount_minor', 'totalMinor', 'total_minor');
            const currency = pick(inv, 'currencyCode', 'currency_code') || 'MMK';
            const payments = asList(inv, 'payments');
            return (
              <li key={inv.id} className="py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">
                      {pick(inv, 'invoiceNumber', 'invoice_number', 'number') || inv.id}
                    </span>
                    <span className="block truncate text-muted">
                      {[pick(inv, 'shopName', 'shop_name') || pick(inv, 'shopId', 'shop_id'),
                        fmtDate(pick(inv, 'dueAt', 'due_at', 'createdAt', 'created_at'), lang)]
                        .filter((v) => v && v !== '—').join(' · ')}
                    </span>
                  </span>
                  <span className="font-semibold text-ink">
                    {amountMinor != null ? formatMinor(amountMinor, currency) : '—'}
                  </span>
                  <span className={`${chipCls} ${inv.status === 'paid'
                    ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                    {inv.status || '—'}
                  </span>
                  <button className={btnGhostCls} disabled={busy}
                    onClick={() => setPayFor(payFor === inv.id ? null : inv.id)}>
                    {t('ငွေပေးချေမှု မှတ်မယ်')}
                  </button>
                </div>
                {payments.length > 0 && (
                  <ul className="mt-2 space-y-1 pl-3 text-[13px] text-muted">
                    {payments.map((p) => (
                      <li key={p.id}>
                        {pick(p, 'method', 'paymentMethod', 'payment_method') || '—'} ·{' '}
                        {pickMinor(p, 'amountMinor', 'amount_minor') != null
                          ? formatMinor(pickMinor(p, 'amountMinor', 'amount_minor'), currency) : '—'} ·{' '}
                        {fmtDate(pick(p, 'paidAt', 'paid_at', 'createdAt', 'created_at'), lang)}
                        {pick(p, 'reference') ? ` · ${pick(p, 'reference')}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
                {payFor === inv.id && (
                  <form
                    className="mt-3 space-y-3 rounded-control bg-tint/50 p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const amountMinor2 = parseMajorToMinor(pay.amount, currency);
                      if (!amountMinor2) {
                        run(async () => { throw new Error(t('ပမာဏ မမှန်ပါ')); });
                        return;
                      }
                      run(async () => {
                        await api.post(`/platform/invoices/${inv.id}/payments`, {
                          amountMinor: amountMinor2,
                          paymentMethod: pay.method,
                          ...(pay.reference.trim() ? { externalReference: pay.reference.trim() } : {}),
                        });
                        setPay({ amount: '', method: 'kbzpay', reference: '' });
                        setPayFor(null);
                        reload();
                      }, t('ငွေပေးချေမှု မှတ်ပြီးပြီ'));
                    }}
                  >
                    <Field label={`${t('ပမာဏ')} (${currency})`}>
                      <input className={inputCls} inputMode="decimal" required value={pay.amount}
                        onChange={setPayField('amount')} />
                    </Field>
                    <Field label={t('နည်းလမ်း')}>
                      <select className={inputCls} value={pay.method} onChange={setPayField('method')}>
                        <option value="kbzpay">KBZPay</option>
                        <option value="wavepay">WavePay</option>
                        <option value="cash">{t('ငွေသား')}</option>
                        <option value="bank_transfer">Bank transfer</option>
                        <option value="other">{t('အခြား')}</option>
                      </select>
                    </Field>
                    <Field label={t('အကိုးအကား (reference)')}>
                      <input className={inputCls} maxLength={200} value={pay.reference}
                        onChange={setPayField('reference')} />
                    </Field>
                    <button className={btnCls} disabled={busy}>{t('မှတ်မယ်')}</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        <SubmitFeedback error={submitError} done={done} />
      </section>

      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>{t('Invoice အသစ်')}</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const amountMinor = parseMajorToMinor(form.amount, form.currencyCode);
            if (!amountMinor) {
              run(async () => { throw new Error(t('ပမာဏ မမှန်ပါ')); });
              return;
            }
            run(async () => {
              await api.post('/platform/invoices', { shopId: form.shopId });
              setForm({ shopId: '', amount: '', currencyCode: 'MMK' });
              reload();
            }, t('ထည့်ပြီးပြီ'));
          }}
        >
          <Field label={t('ဆိုင်')}>
            <select className={inputCls} required value={form.shopId} onChange={set('shopId')}>
              <option value="">{t('ရွေးပါ')}</option>
              {(data?.shops || []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.slug})</option>)}
            </select>
          </Field>
          <Field label={`${t('ပမာဏ')} (${form.currencyCode})`}>
            <input className={inputCls} inputMode="decimal" required value={form.amount} onChange={set('amount')} />
          </Field>
          <Field label={t('ငွေကြေး')}>
            <input className={inputCls} maxLength={3} value={form.currencyCode} onChange={set('currencyCode')} />
          </Field>
          <button className={btnCls} disabled={busy}>
            <IconPlus className="h-4 w-4" />
            {t('ထည့်မယ်')}
          </button>
        </form>
      </section>
    </div>
  );
}

export function PlatformAudit() {
  const { t, lang } = useI18n();
  const { loading, data, error, reload } = useLoad(
    () => api.get('/platform/audit-logs?limit=100'));
  const [search, setSearch] = useState('');
  const logs = asList(data, 'auditLogs', 'audit_logs', 'logs').filter((log) =>
    JSON.stringify(log).toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-4">
      <PageHeader title={t('Audit မှတ်တမ်း')} subtitle={t('Platform လုပ်ဆောင်ချက်များ')} />
      <input className={inputCls} placeholder={t('ရှာမယ်…')} value={search}
        onChange={(e) => setSearch(e.target.value)} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && logs.length === 0 && <Empty text={t('မှတ်တမ်း မရှိသေးပါ')} />}
        <ul className="divide-y divide-line text-sm">
          {logs.map((log) => (
            <li key={log.id || `${log.action}-${log.created_at || log.createdAt}`} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`${chipCls} bg-tint text-primary`}>{log.action || '—'}</span>
                <span className="truncate font-medium text-ink">
                  {pick(log, 'actorEmail', 'actor_email', 'actorId', 'actor_id') || '—'}
                </span>
                <span className="ml-auto shrink-0 text-muted">
                  {fmtDateTime(pick(log, 'createdAt', 'created_at'), lang)}
                </span>
              </div>
              <p className="mt-1 truncate text-muted">
                {[pick(log, 'entityType', 'entity_type'), pick(log, 'entityId', 'entity_id'),
                  pick(log, 'shopName', 'shop_name') || pick(log, 'shopId', 'shop_id')]
                  .filter(Boolean).join(' · ')}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function PlatformMfa() {
  const { t } = useI18n();
  const { busy, error, done, run } = useSubmit();
  const [enrollment, setEnrollment] = useState(null);
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(false);

  const secret = enrollment && pick(enrollment, 'secret', 'totpSecret', 'totp_secret');
  const otpauthUrl = enrollment && pick(enrollment, 'otpauthUrl', 'otpauth_url', 'uri');

  return (
    <div className="space-y-4">
      <PageHeader title="MFA" subtitle={t('Authenticator app ဖြင့် နှစ်ဆင့် အတည်ပြုမှု')} />
      <section className={cardCls}>
        <h2 className={`mb-3 flex items-center gap-2 ${sectionTitleCls}`}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
            <IconKey className="h-4 w-4" />
          </span>
          {t('MFA သတ်မှတ်မယ်')}
        </h2>
        {verified ? (
          <p className="text-sm text-success">{t('MFA အတည်ပြုပြီးပြီ')}</p>
        ) : !enrollment ? (
          <>
            <p className="mb-3 text-sm text-muted">
              {t('Authenticator app (ဥပမာ Google Authenticator) နဲ့ ချိတ်ဆက်ပြီး ကုဒ် ၆ လုံး ထည့်ပေးပါ။')}
            </p>
            <button
              className={btnCls}
              disabled={busy}
              onClick={() => run(async () => {
                const res = await api.post('/platform/mfa/enroll', {});
                setEnrollment(res?.enrollment ?? res);
              })}
            >
              {busy ? t('ခဏစောင့်ပါ…') : t('MFA စတင်သတ်မှတ်မယ်')}
            </button>
          </>
        ) : (
          <div className="space-y-3 text-sm">
            {secret && (
              <div>
                <p className="text-muted">{t('Secret key ကို authenticator app မှာ ထည့်ပါ')}</p>
                <p className="mt-1 break-all rounded-control bg-tint/60 px-3 py-2 font-mono text-[13px] text-ink">
                  {secret}
                </p>
              </div>
            )}
            {otpauthUrl && (
              <p className="break-all text-[13px] text-muted">{otpauthUrl}</p>
            )}
            {!secret && !otpauthUrl && (
              <p className="text-warning">{t('Server က secret မပို့ပါ — ပြန်ကြိုးစားပါ')}</p>
            )}
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await api.post('/platform/mfa/verify', { code: code.trim() });
                  setVerified(true);
                  setEnrollment(null);
                  setCode('');
                }, t('MFA အတည်ပြုပြီးပြီ'));
              }}
            >
              <Field label={t('ကုဒ် ၆ လုံး')}>
                <input className={inputCls} required inputMode="numeric" autoComplete="one-time-code"
                  maxLength={10} value={code} onChange={(e) => setCode(e.target.value)} />
              </Field>
              <button className={btnCls} disabled={busy}>{t('အတည်ပြုမယ်')}</button>
            </form>
          </div>
        )}
        <SubmitFeedback error={error} done={done} />
      </section>
    </div>
  );
}
