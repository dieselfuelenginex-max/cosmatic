import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import {
  ErrorBox, Loading, SubmitFeedback, btnCls, cardCls, useLoad, useSubmit,
} from '../components/ui.jsx';

// 5 clean bottom tabs; the rest live under နောက်ထပ် (More).
const NAV = [
  ['', 'ပင်မ'],
  ['products', 'ပစ္စည်း'],
  ['orders', 'အော်ဒါ'],
  ['assistant', 'AI အကူ'],
  ['more', 'နောက်ထပ်'],
];
const MORE_PATHS = ['more', 'inventory', 'customers', 'finance', 'subscription'];

export default function ShopLayout() {
  const { shopId } = useParams();
  const { pathname } = useLocation();
  const inMore = MORE_PATHS.some((p) => pathname.endsWith(`/${p}`));
  const { loading, data, error, reload } = useLoad(async () => {
    const [shopRes, subRes] = await Promise.all([
      api.get(`/shops/${shopId}`),
      api.get(`/shops/${shopId}/subscription`),
    ]);
    return { shop: shopRes.shop, role: shopRes.role, subscription: subRes.subscription };
  }, [shopId]);

  if (loading) return <Loading />;
  if (error) return <main className="mx-auto max-w-2xl px-4 py-6"><ErrorBox error={error} onRetry={reload} /></main>;

  const { shop, role, subscription } = data;
  const readOnly = subscription.readOnly;

  return (
    <div className="mx-auto max-w-4xl px-4 pb-24 pt-4 md:pb-8">
      <header className="mb-4 flex items-center justify-between">
        <div>
          <Link to="/shops" className="text-sm text-primary-dark">← ဆိုင်များ</Link>
          <h1 className="text-xl font-bold">{shop.name}</h1>
          <p className="text-sm text-muted">
            {shop.currency_code} · {role === 'OWNER' ? 'ပိုင်ရှင်' : 'Manager'}
          </p>
        </div>
      </header>

      {readOnly && (
        <p className="mb-4 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
          Subscription က read-only ဖြစ်နေတယ် ({subscription.effectiveStatus}) —
          ကြည့်လို့ပဲရမယ်၊ ပြင်လို့မရပါ။ Subscription စာမျက်နှာမှာ အသေးစိတ် ကြည့်ပါ။
        </p>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)] md:static md:mb-4 md:rounded-xl md:border md:pb-0">
        {NAV.map(([path, label]) => (
          <NavLink
            key={path}
            to={path ? `/shops/${shopId}/${path}` : `/shops/${shopId}`}
            end={path === ''}
            className={({ isActive }) => {
              const active = isActive || (path === 'more' && inMore);
              return `flex min-h-12 min-w-0 flex-1 items-center justify-center whitespace-nowrap px-1 py-3 text-center text-xs sm:text-sm ${active ? 'bg-primary-soft font-bold text-primary-dark' : 'text-muted'}`;
            }}
          >
            {label}
          </NavLink>
        ))}
      </nav>

      <Outlet context={{ shop, role, subscription, readOnly, reloadShop: reload }} />
    </div>
  );
}

export function DemoSeedButton({ shopId, readOnly, onSeeded }) {
  const { busy, error, done, run } = useSubmit();
  return (
    <span className="inline-block">
      <button
        className={btnCls}
        disabled={busy || readOnly}
        onClick={() => run(async () => {
          const res = await api.post(`/shops/${shopId}/demo-seed`, {});
          onSeeded?.(res);
        }, 'နမူနာပစ္စည်းများ ထည့်ပြီးပြီ')}
      >
        နမူနာပစ္စည်းများ ထည့်မယ်
      </button>
      <SubmitFeedback error={error} done={done} />
    </span>
  );
}

export function MorePage() {
  const { shopId } = useParams();
  const links = [
    ['customers', 'ဝယ်သူများ', 'ဝယ်သူ စာရင်း ကြည့်ရန် / ထည့်ရန်'],
    ['inventory', 'Stock', 'ပစ္စည်း လက်ကျန် နဲ့ အဝင်/အထွက်'],
    ['finance', 'ငွေစာရင်း', 'ဝင်ငွေ / ထွက်ငွေ မှတ်တမ်း'],
    ['subscription', 'Subscription', 'Plan နဲ့ limit အသုံးပြုမှု'],
  ];
  return (
    <div className="space-y-3">
      {links.map(([path, label, desc]) => (
        <Link key={path} to={`/shops/${shopId}/${path}`}
          className={`${cardCls} flex min-h-12 items-center justify-between gap-3`}>
          <span>
            <span className="block font-semibold text-ink">{label}</span>
            <span className="block text-sm text-muted">{desc}</span>
          </span>
          <span className="shrink-0 text-primary-dark">→</span>
        </Link>
      ))}
    </div>
  );
}

export function Dashboard() {
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(async () => {
    const [shopRes, subRes, productsRes, ordersRes, financeRes] = await Promise.all([
      api.get(`/shops/${shopId}`),
      api.get(`/shops/${shopId}/subscription`),
      api.get(`/shops/${shopId}/products?limit=100`),
      api.get(`/shops/${shopId}/orders?limit=1`),
      api.get(`/shops/${shopId}/finance/transactions?limit=100`),
    ]);
    const today = new Date().toDateString();
    const todayIncome = (financeRes.transactions || [])
      .filter((t) => t.direction === 'income' && new Date(t.occurred_at).toDateString() === today)
      .reduce((sum, t) => sum + t.amount_minor, 0);
    return {
      shop: shopRes.shop, role: shopRes.role, sub: subRes.subscription,
      products: productsRes.products, orderTotal: ordersRes.total ?? 0, todayIncome,
    };
  }, [shopId]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { shop, role, sub, products, orderTotal, todayIncome } = data;
  const variantCount = products.reduce((n, p) => n + p.variants.length, 0);
  const lowStock = products.flatMap((p) => p.variants).filter((v) => v.quantityOnHand <= 0).length;
  const stats = [
    ['ပစ္စည်း', `${products.length} မျိုး`, `/shops/${shopId}/products`],
    ['အော်ဒါ', `${orderTotal} ခု`, `/shops/${shopId}/orders`],
    ['ယနေ့ ဝင်ငွေ', formatMinor(todayIncome, shop.currency_code), `/shops/${shopId}/finance`],
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        {stats.map(([label, value, to]) => (
          <Link key={label} to={to} className={`${cardCls} block text-center`}>
            <span className="block text-xs text-muted">{label}</span>
            <span className="mt-1 block truncate font-bold text-primary-dark">{value}</span>
          </Link>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
      <section className={cardCls}>
        <h2 className="font-semibold text-ink">ဆိုင်အချက်အလက်</h2>
        <p className="mt-2 text-sm text-muted">
          {shop.name} ({shop.slug})<br />
          ငွေကြေး: {shop.currency_code} · အခန်းကဏ္ဍ: {role}
        </p>
      </section>
      <section className={cardCls}>
        <h2 className="font-semibold text-ink">Subscription</h2>
        <p className="mt-2 text-sm text-muted">
          {sub.subscription
            ? `${sub.subscription.planName} — ${sub.effectiveStatus}` +
              ` (${formatMinor(sub.subscription.priceMinor, sub.subscription.currencyCode)}/လ)`
            : 'Subscription မရှိပါ'}
        </p>
        <Link className="text-sm text-primary-dark" to={`/shops/${shopId}/subscription`}>အသေးစိတ် →</Link>
      </section>
      <section className={cardCls}>
        <h2 className="font-semibold text-ink">ပစ္စည်း</h2>
        <p className="mt-2 text-sm text-muted">
          ပစ္စည်း {products.length} မျိုး · variant {variantCount} ခု
          {lowStock > 0 && <span className="text-red-700"> · stock ကုန် {lowStock} ခု</span>}
        </p>
        <Link className="text-sm text-primary-dark" to={`/shops/${shopId}/products`}>ပစ္စည်းများ →</Link>
        {products.length === 0 && (
          <p className="mt-3">
            <DemoSeedButton shopId={shopId} readOnly={readOnly} onSeeded={reload} />
          </p>
        )}
      </section>
      <section className={cardCls}>
        <h2 className="font-semibold text-ink">အမြန်လမ်းကြောင်း</h2>
        <p className="mt-2 space-x-3 text-sm">
          <Link className="text-primary-dark" to={`/shops/${shopId}/orders`}>Order အသစ်</Link>
          <Link className="text-primary-dark" to={`/shops/${shopId}/inventory`}>Stock ထည့်</Link>
          <Link className="text-primary-dark" to={`/shops/${shopId}/finance`}>ငွေစာရင်း</Link>
        </p>
      </section>
      </div>
    </div>
  );
}

export function SubscriptionPage() {
  const { shopId } = useParams();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/subscription`), [shopId]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const sub = data.subscription;
  const rows = [
    ['Manager', sub.checks?.managers],
    ['ပစ္စည်း', sub.checks?.products],
    ['ဒီလ Order', sub.checks?.orders_per_month],
  ];

  return (
    <div className="space-y-3">
      {sub.readOnly && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
          Read-only အခြေအနေ ({sub.effectiveStatus}) — ငွေပေးချေမှု အတည်ပြုပြီးမှ ပြန်ပြင်လို့ရမယ်။
        </p>
      )}
      <section className={cardCls}>
        <h2 className="font-semibold text-ink">လက်ရှိ Plan</h2>
        {sub.subscription ? (
          <p className="mt-2 text-sm text-muted">
            {sub.subscription.planName} —{' '}
            {formatMinor(sub.subscription.priceMinor, sub.subscription.currencyCode)}/လ<br />
            အခြေအနေ: {sub.effectiveStatus}<br />
            သက်တမ်း: {new Date(sub.subscription.currentPeriodStart).toLocaleDateString()} —{' '}
            {new Date(sub.subscription.currentPeriodEnd).toLocaleDateString()}
            {sub.graceEndsAt && <><br />Grace ကုန်မည့်ရက်: {new Date(sub.graceEndsAt).toLocaleDateString()}</>}
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted">Subscription မရှိပါ</p>
        )}
      </section>
      <section className={cardCls}>
        <h2 className="mb-2 font-semibold text-ink">Limit အသုံးပြုမှု</h2>
        {rows.map(([label, check]) => (
          <div key={label} className="mb-2 text-sm">
            <div className="flex justify-between">
              <span>{label}</span>
              <span>{check ? `${check.used} / ${check.limit ?? 'အကန့်အသတ်မရှိ'}` : '—'}</span>
            </div>
            {check?.limit != null && (
              <div className="mt-1 h-2 rounded bg-background">
                <div
                  className={`h-2 rounded ${check.exceeded ? 'bg-red-500' : 'bg-primary'}`}
                  style={{ width: `${Math.min(100, (check.used / check.limit) * 100)}%` }}
                />
              </div>
            )}
          </div>
        ))}
        <p className="mt-3 text-sm text-muted">
          Plan ပြောင်းရန် ဆိုင်ပိုင်ရှင်က KBZPay/WavePay ဖြင့် ပေးချေပြီး
          အတည်ပြုပေးပါမည်။ Trial ၁၄ ရက် အခမဲ့ · Basic 15,000 MMK/လ ·
          Pro 30,000 MMK/လ။
        </p>
      </section>
    </div>
  );
}
