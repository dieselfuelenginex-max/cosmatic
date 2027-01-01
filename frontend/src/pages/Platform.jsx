import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { api, setMfaChallengeHandler } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from '../lib/money.js';
import { asList, fmtDate, fmtDateTime, pick, pickMinor } from '../lib/shape.js';
import {
  buildCatalogCreatePayload, buildCatalogPatchPayload, buildPlanPatchPayload,
  CATALOG_STATUSES, FormValidationError, PLAN_LIMIT_KEYS,
} from '../lib/platform-forms.js';
import {
  IconBag, IconBox, IconChart, IconChevronRight, IconCrown, IconKey,
  IconPlus, IconReceipt, IconShield, IconStore,
} from '../components/icons.jsx';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, PermissionBox, SubmitFeedback,
  chipCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

/* Pink premium (mockup hifi-mockup-pink-full screen 19): purple/pink
   gradient stat hero, pink bar chart, rounded shadow rows. */
const btnCls =
  'inline-flex min-h-11 max-w-full shrink-0 items-center justify-center gap-1.5 rounded-full text-center '
  + 'bg-[linear-gradient(90deg,#8b3dff,#d8115f)] px-5 text-sm font-bold leading-[1.35] text-white '
  + 'shadow-[0_8px_20px_rgba(139,61,255,0.30)] transition hover:brightness-105 active:scale-[0.99] '
  + 'disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none';
const btnGhostCls =
  'inline-flex min-h-11 max-w-full shrink-0 items-center justify-center gap-1.5 rounded-full text-center '
  + 'border border-line-strong bg-surface px-5 text-sm font-bold leading-[1.35] text-primary '
  + 'shadow-sm transition hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40';
const cardCls =
  'min-w-0 rounded-[22px] border border-line bg-surface p-4 '
  + 'shadow-[0_12px_32px_rgba(190,40,100,0.09)] sm:p-5';
const inputCls =
  'min-h-[50px] w-full min-w-0 rounded-[16px] border-[1.5px] border-line bg-surface px-4 text-base '
  + 'text-ink shadow-sm placeholder:text-muted focus:border-brand disabled:bg-background';
const searchCls =
  'min-h-[52px] w-full min-w-0 rounded-full border-[1.5px] border-line bg-surface px-5 text-base '
  + 'text-ink shadow-[0_10px_26px_rgba(190,40,100,0.08)] placeholder:text-muted focus:border-brand';
const rowCls =
  'flex min-w-0 flex-wrap items-center gap-3 rounded-[18px] border border-line '
  + 'bg-[linear-gradient(165deg,var(--color-surface),var(--color-surface-2))] px-4 py-3.5 '
  + 'shadow-[0_8px_22px_rgba(190,40,100,0.07)] transition hover:border-line-strong';
function RowAvatar({ name }) {
  return (
    <span aria-hidden="true"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#ffd9e7,#f3e8ff)] font-extrabold text-primary-deep shadow-[0_0_0_4px_var(--color-primary-soft)]">
      {(name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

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

/**
 * MFA challenge modal (FE-04). Registers the api client's MFA
 * handler while the platform area is mounted: a destructive
 * action rejected by the MFA gate opens this modal, the admin
 * enters a 6-digit code, POST /platform/mfa/challenge sets the
 * signed challenge cookie, and the api client retries the
 * original action once. Cancelling surfaces the original error.
 */
function MfaChallengeModal() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const resolverRef = useRef(null);

  useEffect(() => {
    setMfaChallengeHandler(() => new Promise((resolve) => {
      resolverRef.current = resolve;
      setCode('');
      setError(null);
      setOpen(true);
    }));
    return () => {
      setMfaChallengeHandler(null);
      resolverRef.current?.(false);
      resolverRef.current = null;
    };
  }, []);

  function finish(result) {
    setOpen(false);
    setBusy(false);
    resolverRef.current?.(result);
    resolverRef.current = null;
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-center"
      role="dialog" aria-modal="true" aria-label={t('MFA အတည်ပြုရန် လိုအပ်ပါတယ်')}>
      <form
        className="max-h-[calc(100dvh-2rem)] w-full min-w-0 max-w-sm space-y-3 overflow-y-auto overscroll-contain rounded-[24px] border border-line bg-surface p-5 shadow-[0_24px_54px_rgba(139,61,255,0.28)]"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.post('/platform/mfa/challenge', { code: code.trim() });
            finish(true);
          } catch (err) {
            setError(err);
            setBusy(false);
          }
        }}
      >
        <h2 className="flex min-w-0 items-center gap-3 break-words text-base font-extrabold text-ink">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#8b3dff,#d8115f)] text-white shadow-[0_10px_22px_rgba(139,61,255,0.32)]">
            <IconKey className="h-5 w-5" />
          </span>
          {t('MFA အတည်ပြုရန် လိုအပ်ပါတယ်')}
        </h2>
        <p className="break-words text-sm text-muted">
          {t('Authenticator app က ကုဒ် ၆ လုံး (သို့) recovery code ထည့်ပါ — ပြီးရင် လုပ်ဆောင်ချက်ကို ဆက်လုပ်ပေးပါမယ်')}
        </p>
        <Field label={t('ကုဒ် ၆ လုံး / recovery code')}>
          <input className={inputCls} required autoFocus
            autoComplete="one-time-code" maxLength={32}
            value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        {error && <p className="break-words text-sm text-danger">{error.message}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={btnCls} disabled={busy}>
            {busy ? t('ခဏစောင့်ပါ…') : t('အတည်ပြုမယ်')}
          </button>
          <button type="button" className={btnGhostCls} disabled={busy}
            onClick={() => finish(false)}>
            {t('မလုပ်တော့ပါ')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function PlatformLayout() {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/platform/overview'));

  return (
    <div className="mx-auto min-h-dvh w-full min-w-0 max-w-6xl px-4 pb-[calc(4rem+env(safe-area-inset-bottom))] pt-5 sm:px-5 lg:px-10 lg:pt-8">
      <MfaChallengeModal />
      <header className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to="/shops" className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line bg-surface px-4 text-sm font-bold text-brand shadow-sm transition hover:bg-surface-2">
            <IconChevronRight className="h-4 w-4 rotate-180" />
            {t('ဆိုင်များ')}
          </Link>
          <HeaderControls />
        </div>
        <h1 className="mt-3 flex items-center gap-3.5 text-[28px] font-extrabold leading-tight tracking-tight text-ink">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-[linear-gradient(140deg,#8b3dff,#d8115f)] text-white shadow-[0_14px_30px_rgba(139,61,255,0.34)]">
            <IconShield className="h-6 w-6" />
          </span>
          <span className="min-w-0 break-words">{t('Platform စီမံခန့်ခွဲမှု')}</span>
        </h1>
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
          <nav className="-mx-1 mb-5 flex snap-x gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 sm:flex-wrap sm:overflow-visible" aria-label={t('Platform စီမံခန့်ခွဲမှု')}>
            {TABS.map(([path, label, Icon]) => (
              <NavLink
                key={path || 'overview'}
                to={path ? `/platform/${path}` : '/platform'}
                end={path === ''}
                className={({ isActive }) => (isActive
                  ? 'inline-flex min-h-12 shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-full bg-[linear-gradient(90deg,#8b3dff,#d8115f)] px-4 py-2 text-meta font-extrabold text-white shadow-[0_10px_24px_rgba(139,61,255,0.34)]'
                  : 'inline-flex min-h-12 shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface px-4 py-2 text-meta font-semibold text-muted shadow-sm transition hover:border-line-strong hover:text-primary')}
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

  const overview = data.overview ?? data;
  const hero = known.find(([key]) => key === 'shops') || known[0];
  const heroSub = known.find(([key]) => key === 'activeSubscriptions');
  const statCards = known.filter(([key]) => key !== hero?.[0]);
  const chartMax = Math.max(...known.map(([key]) => overview[key]), 1);

  return (
    <div className="space-y-5">
      <PageHeader title={t('အကျဉ်း')} subtitle={t('Platform အခြေအနေ')} />
      {entries.length === 0 && <Empty text={t('အချက်အလက် မရှိသေးပါ')} />}
      {hero && (
        <section className="relative overflow-hidden rounded-[24px] bg-[linear-gradient(130deg,#8b3dff,#6d28d9_45%,#d8115f)] p-5 text-white shadow-[0_20px_44px_rgba(109,40,217,0.34)] sm:p-6">
          <span aria-hidden="true" className="pointer-events-none absolute -right-[50px] -top-[80px] h-[200px] w-[200px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.30),transparent_68%)]" />
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-[80px] -left-[30px] h-[170px] w-[170px] rounded-full bg-[radial-gradient(circle,rgba(255,185,210,0.40),transparent_68%)]" />
          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-white/80">
                {hero[1]}
              </p>
              <p className="mt-1 text-[42px] font-extrabold leading-[1.1] tabular-nums">
                {overview[hero[0]]}
              </p>
              {heroSub && (
                <p className="mt-2 inline-flex max-w-full items-center gap-1.5 break-words rounded-full bg-white/20 px-3 py-1.5 text-[12.5px] font-bold leading-[1.4]">
                  {heroSub[1]} · {overview[heroSub[0]]}
                </p>
              )}
            </div>
            <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[18px] bg-white/20 shadow-inner">
              <IconStore className="h-7 w-7" />
            </span>
          </div>
        </section>
      )}
      {statCards.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {statCards.map(([key, label]) => (
            <div key={key}
              className="min-w-0 rounded-[22px] border border-line bg-[linear-gradient(165deg,var(--color-surface),var(--color-surface-2))] p-4 shadow-[0_12px_30px_rgba(190,40,100,0.10)]">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[linear-gradient(140deg,#f3e8ff,var(--color-primary-soft))] text-[#6d28d9]">
                <IconChart className="h-5 w-5" />
              </span>
              <p className="mt-3 truncate text-[12px] font-semibold leading-[1.45] text-muted">
                {label}
              </p>
              <p className="truncate text-[24px] font-extrabold leading-[1.2] tabular-nums text-ink">
                {overview[key]}
              </p>
            </div>
          ))}
        </div>
      )}
      {known.length > 1 && (
        <section className={cardCls}>
          <h3 className="text-base font-extrabold leading-[1.25] text-ink">
            {t('Platform အခြေအနေ')}
          </h3>
          <div className="mt-4 flex h-44 items-end gap-2.5 sm:gap-4" role="img"
            aria-label={known.map(([key, label]) => `${label}: ${overview[key]}`).join(', ')}>
            {known.map(([key, label], i) => (
              <div key={key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
                <span className="text-[12px] font-extrabold tabular-nums text-primary">
                  {overview[key]}
                </span>
                <span aria-hidden="true"
                  className={`w-full max-w-[54px] rounded-t-[10px] ${
                    i % 2
                      ? 'bg-[linear-gradient(180deg,#a78bfa,#6d28d9)]'
                      : 'bg-[linear-gradient(180deg,#f48fb8,#e91e7a)]'}`}
                  style={{
                    height: `${Math.max(overview[key] > 0 ? 6 : 1.5, (overview[key] / chartMax) * 100)}%`,
                    boxShadow: '0 8px 18px rgba(190,40,100,0.20)',
                  }} />
                <span className="w-full truncate text-center text-[11px] font-semibold leading-[1.4] text-muted">
                  {label}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {rest.length > 0 && (
        <section className={cardCls}>
          <dl className="flex flex-col gap-2.5 text-sm">
            {rest.map(([key, value]) => (
              <div key={key} className={rowCls}>
                <dt className="min-w-0 flex-1 truncate text-muted">{key}</dt>
                <dd className="min-w-0 max-w-[55%] truncate text-right font-extrabold tabular-nums text-ink">{String(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

const SHOP_STATUSES = ['active', 'suspended', 'closed'];

export function PlatformShops() {
  const { t, lang } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/platform/shops?limit=100'));
  const { busy, error: submitError, done, run } = useSubmit();
  const [search, setSearch] = useState('');
  const shops = asList(data, 'shops').filter((s) =>
    `${s.name || ''} ${s.slug || ''} ${s.ownerEmail || s.owner_email || ''}`
      .toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-5">
      <PageHeader title={t('ဆိုင်များ')} subtitle={t('ဆိုင် အခြေအနေ စီမံမယ်')} />
      <input className={searchCls} placeholder={t('ဆိုင် ရှာမယ်…')} value={search}
        onChange={(e) => setSearch(e.target.value)} />
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && shops.length === 0 && <Empty text={t('ဆိုင် မတွေ့ပါ')} />}
      {data && shops.length > 0 && (
        <section className={cardCls}>
          <ul className="flex flex-col gap-2.5 text-sm">
            {shops.map((shop) => (
              <li key={shop.id} className={rowCls}>
                <RowAvatar name={shop.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-ink">{shop.name}</span>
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
                  className="min-h-11 w-auto max-w-full rounded-full border-[1.5px] border-line bg-surface px-3.5 text-base text-ink shadow-sm focus:border-brand disabled:bg-background"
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

const EMPTY_CATALOG_FORM = {
  name: '', nameMy: '', slug: '', description: '', descriptionMy: '',
  categoryId: '', brandId: '', parentId: '', status: '',
  variants: [{ name: '', sku: '', barcode: '' }],
};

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
  const [form, setForm] = useState(EMPTY_CATALOG_FORM);
  const [editingId, setEditingId] = useState(null);
  const items = asList(data?.main ?? data, kind, 'items');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setVariant = (index, k) => (e) => setForm((f) => ({
    ...f,
    variants: f.variants.map((v, i) => (i === index ? { ...v, [k]: e.target.value } : v)),
  }));

  const hasSlug = kind === 'categories' || kind === 'brands';
  const hasDescriptionMy = editingId && (kind === 'categories' || kind === 'products');

  function startEdit(item) {
    setEditingId(item.id);
    setForm({
      ...EMPTY_CATALOG_FORM,
      name: item.name || '',
      nameMy: pick(item, 'nameMy', 'name_my') || '',
      slug: hasSlug ? (item.slug || '') : '',
      description: item.description || '',
      descriptionMy: pick(item, 'descriptionMy', 'description_my') || '',
      categoryId: pick(item, 'categoryId', 'category_id') || '',
      brandId: pick(item, 'brandId', 'brand_id') || '',
      parentId: pick(item, 'parentId', 'parent_id') || '',
      status: item.status || '',
    });
  }

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_CATALOG_FORM);
  }

  return (
    <div className="space-y-5">
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && items.length === 0 && <Empty text={t('အချက်အလက် မရှိသေးပါ')} />}
        <ul className="flex flex-col gap-2.5 text-sm">
          {items.map((item) => (
            <li key={item.id} className={rowCls}>
              <RowAvatar name={pick(item, 'name', 'title')} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-ink">
                  {pick(item, 'name', 'title') || '(အမည်မရှိ)'}
                </span>
                <span className="block truncate text-muted">
                  {[item.slug, pick(item, 'status'),
                    pick(item, 'categoryName', 'category_name'),
                    pick(item, 'brandName', 'brand_name')]
                    .filter(Boolean).join(' · ') || item.id}
                </span>
              </span>
              <button className={btnGhostCls} disabled={busy} onClick={() => startEdit(item)}>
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
              let body;
              try {
                body = editingId
                  ? buildCatalogPatchPayload(kind, form)
                  : buildCatalogCreatePayload(kind, form);
              } catch (err) {
                if (err instanceof FormValidationError) throw new Error(t(err.messageKey));
                throw err;
              }
              if (editingId) await api.patch(`/platform/${kind}/${editingId}`, body);
              else await api.post(`/platform/${kind}`, body);
              resetForm();
              reload();
            }, t('သိမ်းပြီးပြီ'));
          }}
        >
          <Field label={t('နာမည်')}>
            <input className={inputCls} required maxLength={200} value={form.name} onChange={set('name')} />
          </Field>
          <Field label={t('မြန်မာနာမည် (မထည့်လည်းရ)')}>
            <input className={inputCls} maxLength={200} value={form.nameMy} onChange={set('nameMy')} />
          </Field>
          {hasSlug && (
            <Field label={t('Slug (ဗလာထားရင် နာမည်ကနေ အလိုအလျောက် လုပ်ပေးမယ်)')}>
              <input className={inputCls} maxLength={80} value={form.slug} onChange={set('slug')}
                placeholder="e.g. skin-care" />
            </Field>
          )}
          <Field label={t('ဖော်ပြချက်')}>
            <textarea className={inputCls} rows={3}
              maxLength={kind === 'products' ? 5000 : 2000}
              value={form.description} onChange={set('description')} />
          </Field>
          {hasDescriptionMy && (
            <Field label={t('မြန်မာဖော်ပြချက် (မထည့်လည်းရ)')}>
              <textarea className={inputCls} rows={3} maxLength={kind === 'products' ? 5000 : 2000}
                value={form.descriptionMy} onChange={set('descriptionMy')} />
            </Field>
          )}
          {kind === 'categories' && (
            <Field label={t('အပေါ် category (မရွေးလည်းရ)')}>
              <select className={inputCls} value={form.parentId} onChange={set('parentId')}>
                <option value="">{t('မရွေးထား')}</option>
                {items.filter((c) => c.id !== editingId).map((c) => (
                  <option key={c.id} value={c.id}>{c.name || c.id}</option>
                ))}
              </select>
            </Field>
          )}
          {kind === 'products' && (
            <>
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
              {!editingId && (
                <fieldset className="space-y-3 rounded-[18px] border border-line bg-surface-2/40 p-3.5">
                  <legend className="px-1 text-sm font-medium text-ink">
                    {t('Variant များ (အနည်းဆုံး ၁ ခု)')}
                  </legend>
                  <p className="text-meta text-muted">
                    {t('Variant နာမည် ဗလာထားရင် ပစ္စည်းနာမည်ကိုပဲ သုံးပေးပါမယ်')}
                  </p>
                  {form.variants.map((variant, index) => (
                    <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Field label={`${t('Variant နာမည်')} ${index + 1}`}>
                        <input className={inputCls} maxLength={200} value={variant.name}
                          placeholder={t('ဥပမာ 50ml')} onChange={setVariant(index, 'name')} />
                      </Field>
                      <Field label="SKU">
                        <input className={inputCls} maxLength={100} value={variant.sku}
                          onChange={setVariant(index, 'sku')} />
                      </Field>
                      <Field label="Barcode">
                        <input className={inputCls} maxLength={100} value={variant.barcode}
                          onChange={setVariant(index, 'barcode')} />
                      </Field>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button" className={btnGhostCls} disabled={busy || form.variants.length >= 50}
                      onClick={() => setForm((f) => ({
                        ...f, variants: [...f.variants, { name: '', sku: '', barcode: '' }],
                      }))}
                    >
                      <IconPlus className="h-4 w-4" />
                      {t('Variant ထပ်ထည့်မယ်')}
                    </button>
                    {form.variants.length > 1 && (
                      <button
                        type="button" className={`${btnGhostCls} text-danger`} disabled={busy}
                        onClick={() => setForm((f) => ({ ...f, variants: f.variants.slice(0, -1) }))}
                      >
                        {t('နောက်ဆုံး variant ဖယ်မယ်')}
                      </button>
                    )}
                  </div>
                </fieldset>
              )}
            </>
          )}
          {editingId && (
            <Field label={t('အခြေအနေ')}>
              <select className={inputCls} value={form.status} onChange={set('status')}>
                {CATALOG_STATUSES[kind].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <button className={btnCls} disabled={busy}>
              <IconPlus className="h-4 w-4" />
              {editingId ? t('သိမ်းမယ်') : t('ထည့်မယ်')}
            </button>
            {editingId && (
              <button type="button" className={btnGhostCls} disabled={busy} onClick={resetForm}>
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
    <div className="space-y-5">
      <PageHeader title="Catalog" subtitle={t('အလယ်ပစ္စည်းစာရင်း စီမံမယ်')} />
      <div className="flex flex-wrap gap-2">
        {CATALOG_KINDS.map(([value, label]) => (
          <button key={value} type="button" onClick={() => setKind(value)}
            className={kind === value
              ? 'min-h-12 max-w-full break-words rounded-full bg-[linear-gradient(90deg,#8b3dff,#d8115f)] px-4 py-2 text-meta font-extrabold text-white shadow-[0_10px_24px_rgba(139,61,255,0.34)]'
              : 'min-h-12 max-w-full break-words rounded-full border border-line bg-surface px-4 py-2 text-meta font-semibold text-muted shadow-sm transition hover:border-line-strong hover:text-primary'}>
            {t(label)}
          </button>
        ))}
      </div>
      <CatalogKind key={kind} kind={kind} />
    </div>
  );
}

const PLAN_LIMIT_LABELS = {
  managers: 'Manager အရေအတွက်',
  products: 'ပစ္စည်း အရေအတွက်',
  orders_per_month: 'တစ်လ အော်ဒါ အရေအတွက်',
  trial_days: 'Trial ရက်',
  grace_days: 'Grace ရက်',
};

export function PlatformPlans() {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(() => api.get('/platform/plans'));
  const { busy, error: submitError, done, run } = useSubmit();
  const [form, setForm] = useState(null);
  const [editing, setEditing] = useState(null); // {id, code, currency}
  const plans = asList(data, 'plans');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setLimit = (k) => (e) => setForm((f) => ({
    ...f, limits: { ...f.limits, [k]: e.target.value },
  }));

  function startEdit(plan) {
    const priceMinor = pickMinor(plan, 'priceMinor', 'price_minor');
    const currency = pick(plan, 'currencyCode', 'currency_code') || 'MMK';
    const limits = plan.limits && typeof plan.limits === 'object' ? plan.limits : {};
    setEditing({ id: plan.id, code: plan.code || '', currency });
    setForm({
      name: plan.name || '',
      price: priceMinor != null ? minorToMajorInput(priceMinor, currency) : '',
      billingPeriod: pick(plan, 'billingPeriod', 'billing_period') || 'monthly',
      status: plan.status || 'active',
      limits: Object.fromEntries(PLAN_LIMIT_KEYS.map((k) => [
        k, limits[k] === null || limits[k] === undefined ? '' : String(limits[k]),
      ])),
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader title={t('Plan များ')} subtitle={t('Subscription plan များ စီမံမယ်')} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && plans.length === 0 && <Empty text={t('Plan မရှိသေးပါ')} />}
        <ul className="flex flex-col gap-2.5 text-sm">
          {plans.map((plan) => {
            const priceMinor = pickMinor(plan, 'priceMinor', 'price_minor');
            const currency = pick(plan, 'currencyCode', 'currency_code') || 'MMK';
            const period = pick(plan, 'billingPeriod', 'billing_period') || 'monthly';
            return (
              <li key={plan.id} className={rowCls}>
                <RowAvatar name={plan.name || plan.code} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-ink">{plan.name || plan.code || plan.id}</span>
                  <span className="block truncate text-muted">
                    {[priceMinor != null
                      ? `${formatMinor(priceMinor, currency)}/${period === 'yearly' ? t('နှစ်') : t('လ')}`
                      : null,
                      pick(plan, 'status'), plan.code].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <button className={btnGhostCls} disabled={busy} onClick={() => startEdit(plan)}>
                  {t('ပြင်မယ်')}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>{t('Plan ပြင်မယ်')}</h2>
        {!editing || !form ? (
          <p className="text-sm text-muted">
            {t('ပြင်ချင်တဲ့ plan ကို အပေါ်က ရွေးပါ — Plan အသစ် ဆောက်လို့ မရပါ')}
          </p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                let body;
                try {
                  body = buildPlanPatchPayload(form, editing.currency);
                } catch (err) {
                  if (err instanceof FormValidationError) throw new Error(t(err.messageKey));
                  throw err;
                }
                await api.patch(`/platform/plans/${editing.id}`, body);
                setEditing(null);
                setForm(null);
                reload();
              }, t('သိမ်းပြီးပြီ'));
            }}
          >
            <p className="text-sm text-muted">
              {editing.code} · {editing.currency}
            </p>
            <Field label={t('နာမည်')}>
              <input className={inputCls} required maxLength={200} value={form.name} onChange={set('name')} />
            </Field>
            <Field label={`${t('ဈေးနှုန်း')} (${editing.currency})`}>
              <input className={inputCls} inputMode="decimal" required value={form.price} onChange={set('price')} />
            </Field>
            <Field label={t('သက်တမ်း')}>
              <select className={inputCls} value={form.billingPeriod} onChange={set('billingPeriod')}>
                <option value="monthly">{t('လစဉ်')}</option>
                <option value="yearly">{t('နှစ်စဉ်')}</option>
              </select>
            </Field>
            <Field label={t('အခြေအနေ')}>
              <select className={inputCls} value={form.status} onChange={set('status')}>
                <option value="active">active</option>
                <option value="archived">archived</option>
              </select>
            </Field>
            <fieldset className="space-y-3 rounded-[18px] border border-line bg-surface-2/40 p-3.5">
              <legend className="px-1 text-sm font-medium text-ink">Limits</legend>
              <p className="text-meta text-muted">
                {t('ဗလာထားရင် အကန့်အသတ်မရှိ ဖြစ်ပါမယ်')}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {PLAN_LIMIT_KEYS.map((key) => (
                  <Field key={key} label={t(PLAN_LIMIT_LABELS[key])}>
                    <input className={inputCls} inputMode="numeric" value={form.limits[key]}
                      onChange={setLimit(key)} />
                  </Field>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <button className={btnCls} disabled={busy}>{t('သိမ်းမယ်')}</button>
              <button type="button" className={btnGhostCls} disabled={busy}
                onClick={() => { setEditing(null); setForm(null); }}>
                {t('မပြင်တော့ပါ')}
              </button>
            </div>
            <SubmitFeedback error={submitError} done={done} />
          </form>
        )}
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
    <div className="space-y-5">
      <PageHeader title={t('Subscription များ')} subtitle={t('ဆိုင်တိုင်းရဲ့ subscription')} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && subs.length === 0 && <Empty text={t('Subscription မရှိသေးပါ')} />}
        <ul className="flex flex-col gap-2.5 text-sm">
          {subs.map((sub) => (
            <li key={sub.id} className={rowCls}>
              <RowAvatar name={pick(sub, 'shopName', 'shop_name')} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-ink">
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
    <div className="space-y-5">
      <PageHeader title={t('Invoice များ')} subtitle={t('Subscription invoice နဲ့ ငွေပေးချေမှု')} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && invoices.length === 0 && <Empty text={t('Invoice မရှိသေးပါ')} />}
        <ul className="flex flex-col gap-2.5 text-sm">
          {invoices.map((inv) => {
            const amountMinor = pickMinor(inv, 'amountMinor', 'amount_minor', 'totalMinor', 'total_minor');
            const currency = pick(inv, 'currencyCode', 'currency_code') || 'MMK';
            const payments = asList(inv, 'payments');
            return (
              <li key={inv.id} className={`${rowCls} flex-col items-stretch`}>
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
                  <span className="min-w-0 break-words font-extrabold tabular-nums text-primary">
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
                  <ul className="mt-2 space-y-1 pl-3 text-meta text-muted">
                    {payments.map((p) => (
                      <li key={p.id} className="min-w-0 break-words">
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
                    className="mt-3 space-y-3 rounded-[18px] border border-line bg-surface-2/70 p-3.5"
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
    <div className="space-y-5">
      <PageHeader title={t('Audit မှတ်တမ်း')} subtitle={t('Platform လုပ်ဆောင်ချက်များ')} />
      <input className={searchCls} placeholder={t('ရှာမယ်…')} value={search}
        onChange={(e) => setSearch(e.target.value)} />
      <section className={cardCls}>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && logs.length === 0 && <Empty text={t('မှတ်တမ်း မရှိသေးပါ')} />}
        <ul className="flex flex-col gap-2.5 text-sm">
          {logs.map((log) => (
            <li key={log.id || `${log.action}-${log.created_at || log.createdAt}`}
              className={`${rowCls} flex-col items-stretch gap-1`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`${chipCls} bg-tint text-primary`}>{log.action || '—'}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-ink">
                  {pick(log, 'actorEmail', 'actor_email', 'actorId', 'actor_id') || '—'}
                </span>
                <span className="ml-auto shrink-0 text-right text-muted">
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
  const { t, lang } = useI18n();
  const { loading, data: status, error, reload } = useLoad(() => api.get('/platform/mfa'));
  const { busy, error: submitError, done, run } = useSubmit();
  const [enrollment, setEnrollment] = useState(null);
  const [code, setCode] = useState('');
  const [rotateCode, setRotateCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  // Plaintext recovery codes are returned exactly once (verify /
  // regenerate); keep them visible until the admin dismisses.
  const [shownRecoveryCodes, setShownRecoveryCodes] = useState([]);
  const [copied, setCopied] = useState(null);

  const mfaEnabled = Boolean(status?.mfaEnabled ?? status?.mfa_enabled);
  const enrolled = Boolean(status?.enrolled) || mfaEnabled;
  const secret = enrollment && pick(enrollment, 'secret', 'totpSecret', 'totp_secret');
  const otpauthUrl = enrollment && pick(enrollment, 'otpauthUrl', 'otpauth_url', 'uri');
  const recoveryCodes = enrollment
    ? asList(enrollment, 'recoveryCodes', 'recovery_codes')
    : [];

  async function copyText(value, key) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
    } catch { setCopied(null); }
  }

  function recoveryCodesBlock(codes, onDismiss) {
    if (!codes.length) return null;
    return (
      <div>
        <p className="text-muted">
          {t('Recovery code တွေကို လုံခြုံတဲ့နေရာမှာ သိမ်းထားပါ — တစ်ခါပဲ ပြပါမယ်')}
        </p>
        <ul className="mt-1 grid grid-cols-1 gap-1 rounded-[16px] border border-line bg-surface-2 px-3.5 py-2.5 font-mono text-meta text-ink sm:grid-cols-2">
          {codes.map((recovery) => (
            <li key={String(recovery)} className="min-w-0 break-all">{String(recovery)}</li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={btnGhostCls}
            onClick={() => copyText(codes.join('\n'), 'recovery')}>
            {copied === 'recovery' ? t('ကူးပြီးပြီ') : t('Recovery code များ ကူးမယ်')}
          </button>
          {onDismiss && (
            <button type="button" className={btnGhostCls} onClick={onDismiss}>
              {t('သိမ်းပြီးပြီ')}
            </button>
          )}
        </div>
      </div>
    );
  }

  function startEnroll(currentCode) {
    run(async () => {
      const res = await api.post(
        '/platform/mfa/enroll',
        currentCode ? { code: currentCode.trim() } : {},
      );
      setEnrollment(res?.enrollment ?? res);
      setCode('');
      setRotateCode('');
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader title="MFA" subtitle={t('Authenticator app ဖြင့် နှစ်ဆင့် အတည်ပြုမှု')} />
      <section className={cardCls}>
        <h2 className={`mb-3 flex min-w-0 items-center gap-2 break-words ${sectionTitleCls}`}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#8b3dff,#d8115f)] text-white shadow-[0_10px_22px_rgba(139,61,255,0.32)]">
            <IconKey className="h-5 w-5" />
          </span>
          {t('MFA သတ်မှတ်မယ်')}
        </h2>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {status && !enrollment && (
          <div className="space-y-3 text-sm">
            <p>
              <span className={`${chipCls} ${mfaEnabled
                ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                {mfaEnabled ? t('MFA ဖွင့်ထားတယ်') : t('MFA မဖွင့်ရသေးပါ')}
              </span>
              {mfaEnabled && pick(status, 'mfaEnabledAt', 'mfa_enabled_at') && (
                <span className="ml-2 text-muted">
                  {fmtDate(pick(status, 'mfaEnabledAt', 'mfa_enabled_at'), lang)}
                </span>
              )}
            </p>
            {mfaEnabled ? (
              <>
                <p className="text-muted">
                  {t('အရေးကြီးတဲ့ လုပ်ဆောင်ချက်တွေမှာ ကုဒ် ၆ လုံး တောင်းပါမယ်။ Secret အသစ် ပြန်လုပ်ချင်ရင် လက်ရှိ ကုဒ်ကို အရင် ထည့်ပါ။')}
                </p>
                <form
                  className="space-y-3"
                  onSubmit={(e) => { e.preventDefault(); startEnroll(rotateCode); }}
                >
                  <Field label={t('လက်ရှိ ကုဒ် ၆ လုံး')}>
                    <input className={inputCls} required inputMode="numeric"
                      autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                      value={rotateCode} onChange={(e) => setRotateCode(e.target.value)} />
                  </Field>
                  <button className={btnGhostCls} disabled={busy}>
                    {t('Secret အသစ် ပြန်လုပ်မယ်')}
                  </button>
                </form>
                {typeof status.recoveryCodesRemaining === 'number' && (
                  <p className="text-muted">
                    {t('ကျန်တဲ့ recovery code')}: {status.recoveryCodesRemaining}
                  </p>
                )}
                {status.lockedUntil && (
                  <p className="text-warning">
                    {t('MFA ခဏ ပိတ်ထားပါတယ် — ပြန်ကြိုးစားနိုင်ချိန်')}:{' '}
                    {fmtDateTime(status.lockedUntil, lang)}
                  </p>
                )}
                {recoveryCodesBlock(shownRecoveryCodes, () => setShownRecoveryCodes([]))}
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      const res = await api.post('/platform/mfa/recovery-codes',
                        { code: recoveryCode.trim() });
                      setShownRecoveryCodes(asList(res, 'recoveryCodes', 'recovery_codes'));
                      setRecoveryCode('');
                      reload();
                    }, t('Recovery code အသစ် ဆောက်ပြီးပြီ'));
                  }}
                >
                  <Field label={t('Recovery code အသစ် ဆောက်ရန် လက်ရှိ ကုဒ်')}>
                    <input className={inputCls} required autoComplete="one-time-code"
                      maxLength={32} value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)} />
                  </Field>
                  <button className={btnGhostCls} disabled={busy}>
                    {t('Recovery code အသစ် ဆောက်မယ်')}
                  </button>
                </form>
              </>
            ) : (
              <>
                <p className="text-muted">
                  {enrolled
                    ? t('MFA စတင်ထားပြီး မအတည်ပြုရသေးပါ — အသစ် ပြန်စပြီး ကုဒ် ထည့်အတည်ပြုပါ။')
                    : t('Authenticator app (ဥပမာ Google Authenticator) နဲ့ ချိတ်ဆက်ပြီး ကုဒ် ၆ လုံး ထည့်ပေးပါ။')}
                </p>
                <button className={btnCls} disabled={busy} onClick={() => startEnroll()}>
                  {busy ? t('ခဏစောင့်ပါ…') : t('MFA စတင်သတ်မှတ်မယ်')}
                </button>
              </>
            )}
          </div>
        )}
        {enrollment && (
          <div className="space-y-3 text-sm">
            {secret && (
              <div>
                <p className="text-muted">{t('Secret key ကို authenticator app မှာ ထည့်ပါ')}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 break-all rounded-[16px] border border-line bg-surface-2 px-3.5 py-2.5 font-mono text-meta text-ink">
                    {secret}
                  </p>
                  <button type="button" className={btnGhostCls}
                    onClick={() => copyText(secret, 'secret')}>
                    {copied === 'secret' ? t('ကူးပြီးပြီ') : t('ကူးမယ်')}
                  </button>
                </div>
              </div>
            )}
            {otpauthUrl && (
              <p className="break-all text-meta">
                <a className="inline-flex min-h-11 max-w-full items-center break-words font-medium text-brand underline" href={otpauthUrl}>
                  {t('Authenticator app မှာ ဖွင့်မယ်')}
                </a>
                <span className="mt-1 block text-muted">{otpauthUrl}</span>
              </p>
            )}
            {!secret && !otpauthUrl && (
              <p className="text-warning">{t('Server က secret မပို့ပါ — ပြန်ကြိုးစားပါ')}</p>
            )}
            {recoveryCodesBlock(recoveryCodes)}
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const res = await api.post('/platform/mfa/verify', { code: code.trim() });
                  setShownRecoveryCodes(asList(res, 'recoveryCodes', 'recovery_codes'));
                  setEnrollment(null);
                  setCode('');
                  reload();
                }, t('MFA အတည်ပြုပြီးပြီ'));
              }}
            >
              <Field label={t('ကုဒ် ၆ လုံး')}>
                <input className={inputCls} required inputMode="numeric" autoComplete="one-time-code"
                  pattern="[0-9]{6}" maxLength={6} value={code}
                  onChange={(e) => setCode(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <button className={btnCls} disabled={busy}>{t('အတည်ပြုမယ်')}</button>
                <button type="button" className={btnGhostCls} disabled={busy}
                  onClick={() => { setEnrollment(null); setCode(''); reload(); }}>
                  {t('မလုပ်တော့ပါ')}
                </button>
              </div>
            </form>
          </div>
        )}
        <SubmitFeedback error={submitError} done={done} />
      </section>
    </div>
  );
}
