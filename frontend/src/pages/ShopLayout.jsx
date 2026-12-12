import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import { ErrorBox, Loading, cardCls, useLoad } from '../components/ui.jsx';

const NAV = [
  ['', 'Dashboard'],
  ['products', 'ပစ္စည်းများ'],
  ['inventory', 'Stock'],
  ['customers', 'ဝယ်သူ'],
  ['orders', 'Order'],
  ['finance', 'ငွေစာရင်း'],
  ['subscription', 'Subscription'],
];

export default function ShopLayout() {
  const { shopId } = useParams();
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
          <Link to="/shops" className="text-sm text-pink-700">← ဆိုင်များ</Link>
          <h1 className="text-xl font-bold">{shop.name}</h1>
          <p className="text-sm text-slate-500">
            {shop.currency_code} · {role === 'OWNER' ? 'ပိုင်ရှင်' : 'Manager'}
          </p>
        </div>
      </header>

      {readOnly && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Subscription က read-only ဖြစ်နေတယ် ({subscription.effectiveStatus}) —
          ကြည့်လို့ပဲရမယ်၊ ပြင်လို့မရပါ။ Subscription စာမျက်နှာမှာ အသေးစိတ် ကြည့်ပါ။
        </p>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-10 flex overflow-x-auto border-t border-slate-200 bg-white md:static md:mb-4 md:rounded-xl md:border">
        {NAV.map(([path, label]) => (
          <NavLink
            key={path}
            to={path ? `/shops/${shopId}/${path}` : `/shops/${shopId}`}
            end={path === ''}
            className={({ isActive }) =>
              `flex-1 whitespace-nowrap px-3 py-3 text-center text-sm ${isActive ? 'font-bold text-pink-700' : 'text-slate-600'}`}
          >
            {label}
          </NavLink>
        ))}
      </nav>

      <Outlet context={{ shop, role, subscription, readOnly, reloadShop: reload }} />
    </div>
  );
}

export function Dashboard() {
  const { shopId } = useParams();
  const { loading, data, error, reload } = useLoad(async () => {
    const [shopRes, subRes, productsRes] = await Promise.all([
      api.get(`/shops/${shopId}`),
      api.get(`/shops/${shopId}/subscription`),
      api.get(`/shops/${shopId}/products?limit=100`),
    ]);
    return { shop: shopRes.shop, role: shopRes.role, sub: subRes.subscription, products: productsRes.products };
  }, [shopId]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { shop, role, sub, products } = data;
  const variantCount = products.reduce((n, p) => n + p.variants.length, 0);
  const lowStock = products.flatMap((p) => p.variants).filter((v) => v.quantityOnHand <= 0).length;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <section className={cardCls}>
        <h2 className="font-semibold">ဆိုင်အချက်အလက်</h2>
        <p className="mt-2 text-sm text-slate-600">
          {shop.name} ({shop.slug})<br />
          ငွေကြေး: {shop.currency_code} · အခန်းကဏ္ဍ: {role}
        </p>
      </section>
      <section className={cardCls}>
        <h2 className="font-semibold">Subscription</h2>
        <p className="mt-2 text-sm text-slate-600">
          {sub.subscription
            ? `${sub.subscription.planName} — ${sub.effectiveStatus}` +
              ` (${formatMinor(sub.subscription.priceMinor, sub.subscription.currencyCode)}/လ)`
            : 'Subscription မရှိပါ'}
        </p>
        <Link className="text-sm text-pink-700" to={`/shops/${shopId}/subscription`}>အသေးစိတ် →</Link>
      </section>
      <section className={cardCls}>
        <h2 className="font-semibold">ပစ္စည်း</h2>
        <p className="mt-2 text-sm text-slate-600">
          ပစ္စည်း {products.length} မျိုး · variant {variantCount} ခု
          {lowStock > 0 && <span className="text-red-700"> · stock ကုန် {lowStock} ခု</span>}
        </p>
        <Link className="text-sm text-pink-700" to={`/shops/${shopId}/products`}>ပစ္စည်းများ →</Link>
      </section>
      <section className={cardCls}>
        <h2 className="font-semibold">အမြန်လမ်းကြောင်း</h2>
        <p className="mt-2 space-x-3 text-sm">
          <Link className="text-pink-700" to={`/shops/${shopId}/orders`}>Order အသစ်</Link>
          <Link className="text-pink-700" to={`/shops/${shopId}/inventory`}>Stock ထည့်</Link>
          <Link className="text-pink-700" to={`/shops/${shopId}/finance`}>ငွေစာရင်း</Link>
        </p>
      </section>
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
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Read-only အခြေအနေ ({sub.effectiveStatus}) — ငွေပေးချေမှု အတည်ပြုပြီးမှ ပြန်ပြင်လို့ရမယ်။
        </p>
      )}
      <section className={cardCls}>
        <h2 className="font-semibold">လက်ရှိ Plan</h2>
        {sub.subscription ? (
          <p className="mt-2 text-sm text-slate-600">
            {sub.subscription.planName} —{' '}
            {formatMinor(sub.subscription.priceMinor, sub.subscription.currencyCode)}/လ<br />
            အခြေအနေ: {sub.effectiveStatus}<br />
            သက်တမ်း: {new Date(sub.subscription.currentPeriodStart).toLocaleDateString()} —{' '}
            {new Date(sub.subscription.currentPeriodEnd).toLocaleDateString()}
            {sub.graceEndsAt && <><br />Grace ကုန်မည့်ရက်: {new Date(sub.graceEndsAt).toLocaleDateString()}</>}
          </p>
        ) : (
          <p className="mt-2 text-sm text-slate-600">Subscription မရှိပါ</p>
        )}
      </section>
      <section className={cardCls}>
        <h2 className="mb-2 font-semibold">Limit အသုံးပြုမှု</h2>
        {rows.map(([label, check]) => (
          <div key={label} className="mb-2 text-sm">
            <div className="flex justify-between">
              <span>{label}</span>
              <span>{check ? `${check.used} / ${check.limit ?? 'အကန့်အသတ်မရှိ'}` : '—'}</span>
            </div>
            {check?.limit != null && (
              <div className="mt-1 h-2 rounded bg-slate-100">
                <div
                  className={`h-2 rounded ${check.exceeded ? 'bg-red-500' : 'bg-pink-500'}`}
                  style={{ width: `${Math.min(100, (check.used / check.limit) * 100)}%` }}
                />
              </div>
            )}
          </div>
        ))}
        <p className="mt-3 text-sm text-slate-500">
          Plan ပြောင်းရန် / ငွေပေးချေရန် API route မရှိသေးပါ (manual KBZPay/WavePay
          verification — နောက် slice)။ Trial ၁၄ ရက် အခမဲ့ · Basic 15,000 MMK/လ ·
          Pro 30,000 MMK/လ။
        </p>
      </section>
    </div>
  );
}
