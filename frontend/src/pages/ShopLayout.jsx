import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { asList, fmtDate, pick, pickMinor } from '../lib/shape.js';
import { LangToggle, useI18n } from '../lib/i18n.jsx';
import { HeaderControls, useTheme } from '../lib/theme.jsx';
import { formatMinor } from '../lib/money.js';
import {
  IconAlert, IconBag, IconBox, IconChart, IconChevronRight, IconCrown,
  IconHome, IconLayers, IconMoney, IconMore, IconPlus, IconReceipt,
  IconCheck, IconLogout, IconMoon, IconSettings, IconShield, IconSparkles, IconStore, IconSun, IconUser, IconUsers, IconWallet,
} from '../components/icons.jsx';
import {
  Empty, ErrorBox, Loading, PageHeader, PlanCard, ProfileCard, SubmitFeedback, SummaryPanel,
  btnCls, btnGhostCls, cardCls, chipCls, eyebrowCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

// Mobile: 5 icon+label bottom tabs; desktop: 240px sidebar (Figma design).
const NAV = [
  ['', 'ပင်မ', IconHome],
  ['products', 'ပစ္စည်း', IconBox],
  ['orders', 'အော်ဒါ', IconBag],
  ['assistant', 'AI အကူ', IconSparkles],
  ['more', 'နောက်ထပ်', IconMore],
];
const MORE_PATHS = ['more', 'inventory', 'customers', 'finance', 'subscription', 'storefront-settings', 'members'];
const SIDE_WORKSPACE = [
  ['', 'ပင်မ', IconHome], ['products', 'ပစ္စည်း', IconBox],
  ['inventory', 'လက်ကျန်', IconLayers], ['orders', 'အော်ဒါ', IconBag],
  ['customers', 'ဝယ်သူ', IconUsers], ['assistant', 'AI အကူ', IconSparkles],
];
const SIDE_MANAGE = [
  ['more', 'ဆိုင် setting', IconSettings],
  ['members', 'ဆိုင်အဖွဲ့ဝင်များ', IconUsers],
  ['storefront-settings', 'ဆိုင် လင့်ခ် နဲ့ ငွေလွှဲ', IconStore],
  ['subscription', 'Subscription', IconCrown],
];

function SectionHeading({ icon: Icon, children }) {
  return (
    <h3 className={`flex items-center gap-3 ${sectionTitleCls}`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
        <Icon className="h-4 w-4" />
      </span>
      {children}
    </h3>
  );
}

export default function ShopLayout() {
  const { isPlatformAdmin } = useAuth();
  const { shopId } = useParams();
  const { pathname } = useLocation();
  const { t } = useI18n();
  const inMore = MORE_PATHS.some((p) => pathname.endsWith(`/${p}`));
  const { loading, data, error, reload } = useLoad(async () => {
    const [shopRes, subRes] = await Promise.all([
      api.get(`/shops/${shopId}`),
      api.get(`/shops/${shopId}/subscription`),
    ]);
    return { shop: shopRes.shop, role: shopRes.role, subscription: subRes.subscription };
  }, [shopId]);

  if (loading) return <Loading />;
  if (error) return <main className="mx-auto max-w-2xl px-4 sm:px-5 py-6"><ErrorBox error={error} onRetry={reload} /></main>;

  const { shop, role, subscription } = data;
  const readOnly = subscription.readOnly;
  const planName = subscription.subscription?.planName;
  const initial = (shop.name || 'C').trim().charAt(0).toUpperCase();

  const sideLink = ([path, label, Icon]) => (
    <NavLink
      key={path || 'home'}
      to={path ? `/shops/${shopId}/${path}` : `/shops/${shopId}`}
      end={path === ''}
      className={({ isActive }) =>
        `flex min-h-12 items-center gap-3 rounded-control px-3 text-sm ${
          isActive ? 'bg-tint font-semibold text-primary' : 'text-ink hover:bg-background'}`}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className="truncate">{t(label)}</span>
    </NavLink>
  );

  return (
    <div className="min-h-dvh lg:flex">
      {/* Desktop sidebar — 240px */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface px-4 py-6 lg:flex">
        <Link to="/shops" className="px-2" aria-label={t('ဆိုင်များ')}>
          <span className="block text-xl font-bold tracking-wide text-primary">COSMATIC</span>
          <span className="mt-0.5 block text-[9px] font-medium uppercase tracking-[0.2em] text-muted">
            Shop Management
          </span>
        </Link>
        <div className="mt-5 flex items-center px-2">
          <HeaderControls />
        </div>
        <p className={`${eyebrowCls} mb-2 mt-8 px-3`}>Workspace</p>
        <nav className="space-y-1">{SIDE_WORKSPACE.map(sideLink)}</nav>
        <p className={`${eyebrowCls} mb-2 mt-6 px-3`}>Manage</p>
        <nav className="space-y-1">{SIDE_MANAGE.map(sideLink)}</nav>
        <nav className="mt-6 space-y-1">
          <NavLink to="/account"
            className={({ isActive }) =>
              `flex min-h-12 items-center gap-3 rounded-control px-3 text-sm ${
                isActive ? 'bg-tint font-semibold text-primary' : 'text-ink hover:bg-background'}`}>
            <IconUser className="h-5 w-5 shrink-0" />
            <span className="truncate">{t('အကောင့်')}</span>
          </NavLink>
          {isPlatformAdmin && (
            <NavLink to="/platform"
              className={({ isActive }) =>
                `flex min-h-12 items-center gap-3 rounded-control px-3 text-sm ${
                  isActive ? 'bg-tint font-semibold text-primary' : 'text-ink hover:bg-background'}`}>
              <IconShield className="h-5 w-5 shrink-0" />
              <span className="truncate">{t('Platform စီမံခန့်ခွဲမှု')}</span>
            </NavLink>
          )}
        </nav>
        <div className="mt-auto rounded-card bg-primary p-5 text-on-primary">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-lime text-primary-deep">
            <IconCrown className="h-5 w-5" />
          </span>
          <p className="mt-3 text-eyebrow font-semibold uppercase tracking-[0.08em] text-lime">
            {planName || 'Trial'} plan
          </p>
          <p className="mt-2 text-sm font-medium">{t('သင့်ဆိုင် တိုးတက်လာနေပါတယ်။')}</p>
          <Link to={`/shops/${shopId}/subscription`}
            className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-lime">
            {t('Plan စီမံမယ်')}
            <IconChevronRight className="h-4 w-4" />
          </Link>
        </div>
      </aside>

      <div className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-5 lg:px-10 lg:pb-10 lg:pt-8">
        {/* Mobile top bar / desktop identity header */}
        <header className="mb-5 flex items-center justify-between gap-3">
          <Link to="/shops" className="lg:hidden" aria-label={t('ဆိုင်များ')}>
            <span className="text-lg font-bold tracking-wide text-primary">COSMATIC</span>
          </Link>
          <div className="hidden lg:block">
            <p className="text-sm text-muted">{shop.name} · {shop.currency_code}</p>
          </div>
          <div className="flex items-center gap-2">
            <HeaderControls className="lg:hidden" />
            <AvatarMenu initial={initial} shopId={shopId} shopName={shop.name}
              roleLabel={role === 'OWNER' ? t('ပိုင်ရှင်') : 'Manager'} planName={planName} />
          </div>
        </header>

        {readOnly && (
          <p className="mb-4 rounded-card border border-warning-soft bg-warning-soft/60 p-3 text-sm text-warning">
            {t('Subscription က read-only ဖြစ်နေတယ်')} ({subscription.effectiveStatus}) —{' '}
            {t('ကြည့်လို့ပဲရမယ်၊ ပြင်လို့မရပါ။ Subscription စာမျက်နှာမှာ အသေးစိတ် ကြည့်ပါ။')}
          </p>
        )}

        <Outlet context={{ shop, role, subscription, readOnly, reloadShop: reload }} />
      </div>

      {/* Mobile bottom nav — icon above label */}
      <nav className="fixed inset-x-0 bottom-0 z-10 flex min-h-16 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {NAV.map(([path, label, Icon]) => (
          <NavLink
            key={path || 'home'}
            to={path ? `/shops/${shopId}/${path}` : `/shops/${shopId}`}
            end={path === ''}
            className={({ isActive }) => {
              const active = isActive || (path === 'more' && inMore);
              return `flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-eyebrow leading-tight ${
                active ? 'font-semibold text-primary' : 'text-muted'}`;
            }}
          >
            {({ isActive }) => {
              const active = isActive || (path === 'more' && inMore);
              return (
                <>
                  <span className={`flex items-center justify-center rounded-full px-3 py-0.5 ${
                    active ? 'bg-tint text-primary' : ''}`}>
                    <Icon className="h-5 w-5 shrink-0" />
                  </span>
                  <span className="max-w-full truncate whitespace-nowrap">{t(label)}</span>
                </>
              );
            }}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** Tappable header avatar -> Account / Switch shop / Language /
 *  Theme / Logout (audit U4 + slice 2/5). Logout lives here, never
 *  only inside /account. */
function AvatarMenu({ initial, shopId, shopName, roleLabel, planName }) {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [shops, setShops] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && shops === null) {
      try {
        const res = await api.get('/shops');
        setShops(res.shops || []);
      } catch { setShops([]); }
    }
  };

  const itemCls = 'flex min-h-12 w-full items-center gap-3 rounded-control px-3 text-left text-sm text-ink hover:bg-background';
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('အကောင့်')}
        className="flex min-h-12 shrink-0 items-center gap-2.5 rounded-full border border-line bg-surface py-1 pl-1 pr-3"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime text-sm font-bold text-primary-deep">{initial}</span>
        <span className="hidden min-w-0 text-left sm:block">
          <span className="block max-w-36 truncate text-sm font-semibold leading-snug text-ink">{shopName}</span>
          <span className="block truncate text-meta leading-snug text-muted">
            {roleLabel}{planName ? ` · ${planName} plan` : ''}
          </span>
        </span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-72 rounded-card border border-line bg-surface p-2 shadow-lg max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:mt-0 max-sm:w-full max-sm:rounded-b-none max-sm:p-4 max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {user && (
            <div className="border-b border-line px-3 py-3">
              <p className="truncate text-sm font-semibold text-ink">{user.displayName || user.email}</p>
              <p className="truncate text-meta text-muted">{user.email}</p>
            </div>
          )}
          <Link to="/account" role="menuitem" className={itemCls} onClick={() => setOpen(false)}>
            <IconUser className="h-5 w-5 shrink-0" /> {t('အကောင့်')}
          </Link>
          {shops && shops.length > 1 && (
            <div className="border-t border-line py-1">
              <p className={`${eyebrowCls} px-3 py-1`}>{t('ဆိုင်ပြောင်းမယ်')}</p>
              {shops.map((shop) => (
                <Link
                  key={shop.id}
                  to={`/shops/${shop.id}`}
                  role="menuitem"
                  className={itemCls}
                  onClick={() => setOpen(false)}
                >
                  <IconStore className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{shop.name}</span>
                  {shop.id === shopId && <IconCheck className="h-4 w-4 shrink-0 text-brand" />}
                </Link>
              ))}
            </div>
          )}
          <div className="flex min-h-12 items-center justify-between gap-3 border-t border-line px-3 py-2">
            <span className="text-sm text-ink">{t('ဘာသာစကား')}</span>
            <LangToggle />
          </div>
          <button type="button" role="menuitem" className={itemCls} onClick={toggleTheme} aria-pressed={theme === 'dark'}>
            {theme === 'dark' ? <IconSun className="h-5 w-5 shrink-0" /> : <IconMoon className="h-5 w-5 shrink-0" />}
            {t(theme === 'dark' ? 'အလင်း theme' : 'အမှောင် theme')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${itemCls} border-t border-line text-danger`}
            onClick={async () => { setOpen(false); await signOut(); navigate('/login'); }}
          >
            <IconLogout className="h-5 w-5 shrink-0" /> {t('ထွက်')}
          </button>
        </div>
      )}
    </div>
  );
}

export function DemoSeedButton({ shopId, readOnly, onSeeded }) {
  const { t } = useI18n();
  const { busy, error, done, run } = useSubmit();
  return (
    <span className="inline-block">
      <button
        className={btnCls}
        disabled={busy || readOnly}
        onClick={() => run(async () => {
          const res = await api.post(`/shops/${shopId}/demo-seed`, {});
          onSeeded?.(res);
        }, t('နမူနာပစ္စည်းများ ထည့်ပြီးပြီ'))}
      >
        <IconSparkles className="h-4 w-4" />
        {t('နမူနာပစ္စည်းများ ထည့်မယ်')}
      </button>
      <SubmitFeedback error={error} done={done} />
    </span>
  );
}

export function MorePage() {
  const { shopId } = useParams();
  const { t } = useI18n();
  const { isPlatformAdmin, user } = useAuth();
  const { shop, role, subscription } = useOutletContext();
  const plan = subscription?.subscription;
  const ordersCheck = subscription?.checks?.orders_per_month;
  const links = [
    ['customers', 'ဝယ်သူများ', 'ဝယ်သူ စာရင်း ကြည့်ရန် / ထည့်ရန်', IconUsers],
    ['inventory', 'လက်ကျန်', 'ပစ္စည်း လက်ကျန် နဲ့ အဝင်/အထွက်', IconLayers],
    ['finance', 'ငွေစာရင်း', 'ဝင်ငွေ / ထွက်ငွေ မှတ်တမ်း', IconWallet],
    ['subscription', 'Subscription', 'Plan နဲ့ limit အသုံးပြုမှု', IconCrown],
    ['storefront-settings', 'ဆိုင် လင့်ခ် နဲ့ ငွေလွှဲ',
      'အများပြည်သူ ဆိုင်စာမျက်နှာနဲ့ KBZPay/WavePay', IconStore],
    ['members', 'ဆိုင်အဖွဲ့ဝင်များ', 'အဖွဲ့ဝင်များ နဲ့ ခွင့်ပြုချက်များ', IconUsers],
  ];
  const accountLinks = [
    ['/account', 'အကောင့်', 'ကိုယ်ရေးအချက်အလက်၊ password နဲ့ စက်များ', IconUser],
    ...(isPlatformAdmin
      ? [['/platform', 'Platform စီမံခန့်ခွဲမှု', 'ဆိုင်များ၊ catalog၊ plan နဲ့ invoice များ', IconShield]]
      : []),
  ];
  return (
    <div className="space-y-5">
      <div className="pb-1">
        <PageHeader title={t('နောက်ထပ်')} />
      </div>
      <ProfileCard
        name={user?.displayName || shop?.name}
        email={user?.email}
        phone={user?.phone}
        roleLabel={role === 'OWNER' ? t('ပိုင်ရှင်') : 'Manager'}
        planLabel={plan ? `${plan.planName} plan` : null}
        action={<>
          <Link to="/account" className={btnCls}>{t('ကိုယ်ရေးအချက်အလက်')}</Link>
          <Link to="/shops" className={btnGhostCls}>{t('ဆိုင်ပြောင်းမယ်')}</Link>
        </>}
      />
      <PlanCard
        planName={plan?.planName}
        priceLabel={plan ? `${formatMinor(plan.priceMinor, plan.currencyCode)} / ${t('လ')}` : null}
        statusLabel={plan ? `${t('အခြေအနေ')}: ${subscription.effectiveStatus}` : null}
        usage={ordersCheck ? { label: t('ဒီလ Order'), used: ordersCheck.used, limit: ordersCheck.limit } : null}
        renewLabel={plan ? `${t('သက်တမ်း')}: ${new Date(plan.currentPeriodEnd).toLocaleDateString()}` : null}
        emptyLabel={t('Subscription မရှိပါ')}
        action={<Link to={`/shops/${shopId}/subscription`}
          className="inline-flex min-h-12 items-center gap-1 rounded-control bg-lime px-4 text-sm font-semibold text-primary-deep">
          {t('Plan စီမံမယ်')}<IconChevronRight className="h-4 w-4" /></Link>}
      />
      {[...links.map(([path, label, desc, Icon]) => [`/shops/${shopId}/${path}`, label, desc, Icon]),
        ...accountLinks].map(([path, label, desc, Icon]) => (
        <Link key={path} to={path}
          className={`${cardCls} flex min-h-12 items-center gap-3 hover:border-brand/40`}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
            <Icon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-ink">{t(label)}</span>
            <span className="block text-sm text-muted">{t(desc)}</span>
          </span>
          <IconChevronRight className="h-5 w-5 shrink-0 text-muted" />
        </Link>
      ))}
    </div>
  );
}

const ORDER_STATUS_MY = {
  draft: 'မူကြမ်း', confirmed: 'အတည်ပြုပြီး',
  completed: 'ပြီးဆုံး', cancelled: 'ပယ်ဖျက်',
  pending_verification: 'ငွေလွှဲ စစ်ဆေးဆဲ', delivering: 'ပို့ဆောင်ဆဲ',
};
const RANGES = [['7D', 7], ['30D', 30], ['90D', 90], ['12M', 365]];

function compactMinor(minor, currency) {
  if (minor == null) return '—';
  const exp = currency === 'JPY' ? 0 : 2;
  const major = minor / 10 ** exp;
  if (Math.abs(major) >= 1e6) return `${(major / 1e6).toFixed(2)}M`;
  if (Math.abs(major) >= 1e3) return `${(major / 1e3).toFixed(1)}K`;
  return formatMinor(minor, currency);
}

function SalesChart({ orders, days }) {
  const { t } = useI18n();
  const buckets = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const stepDays = days > 90 ? 30 : days > 30 ? 7 : 1;
  const n = Math.ceil(days / stepDays);
  for (let i = n - 1; i >= 0; i--) {
    const from = new Date(today); from.setDate(from.getDate() - (i + 1) * stepDays + 1);
    const to = new Date(today); to.setDate(to.getDate() - i * stepDays + 1);
    const total = orders
      .filter((o) => o.status !== 'cancelled')
      .filter((o) => { const d = new Date(o.created_at); return d >= from && d < to; })
      .reduce((sum, o) => sum + o.total_minor, 0);
    buckets.push(total);
  }
  const max = Math.max(...buckets, 1);
  const W = 560; const H = 160; const PAD = 8;
  const pts = buckets.map((v, i) => [
    PAD + (i * (W - PAD * 2)) / Math.max(buckets.length - 1, 1),
    H - PAD - (v / max) * (H - PAD * 2),
  ]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${PAD},${H - PAD} ${line} ${W - PAD},${H - PAD}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-40 w-full" role="img"
      aria-label={t('အရောင်း chart')}>
      <polygon points={area} fill="var(--color-chart)" />
      <polyline points={line} fill="none" stroke="var(--color-brand)" strokeWidth="2" />
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3" fill="var(--color-brand)" />
      ))}
    </svg>
  );
}

export function Dashboard() {
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { lang, t } = useI18n();
  const [range, setRange] = useState('7D');
  const { loading, data, error, reload } = useLoad(async () => {
    const [shopRes, subRes, productsRes, ordersRes] = await Promise.all([
      api.get(`/shops/${shopId}`),
      api.get(`/shops/${shopId}/subscription`),
      api.get(`/shops/${shopId}/products?limit=100`),
      api.get(`/shops/${shopId}/orders?limit=100`),
    ]);
    return {
      shop: shopRes.shop, role: shopRes.role, sub: subRes.subscription,
      products: productsRes.products, orders: ordersRes.orders,
      orderTotal: ordersRes.total ?? ordersRes.orders.length,
    };
  }, [shopId]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { shop, sub, products, orders, orderTotal } = data;
  const cur = shop.currency_code;
  const salesOrders = orders.filter((o) => o.status !== 'cancelled');
  const totalSales = salesOrders.reduce((sum, o) => sum + o.total_minor, 0);
  const avgOrder = salesOrders.length ? Math.round(totalSales / salesOrders.length) : 0;
  const lowStockItems = products.filter((p) => (p.stockQuantity ?? 0) <= 5);
  const statusCounts = ['pending_verification', 'draft', 'confirmed', 'delivering', 'completed', 'cancelled'].map((st) => [
    st, orders.filter((o) => o.status === st).length,
  ]);
  const days = RANGES.find(([label]) => label === range)[1];

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${t('မင်္ဂလာပါ')}, ${shop.name}`}
        subtitle={t('ယနေ့ ဆိုင်အခြေအနေကို တစ်ချက်ကြည့်ပါ')}
      />

      <SummaryPanel
        eyebrow={shop.name}
        heroLabel={lang === 'en' ? 'Total sales' : t('စုစုပေါင်း အရောင်း')}
        heroValue={formatMinor(totalSales, cur)}
        heroSub={compactMinor(totalSales, cur)}
        stats={[
          { label: t('အော်ဒါ'), value: orderTotal, sub: t('အော်ဒါ စုစုပေါင်း') },
          { label: lang === 'en' ? 'Avg. order' : t('ပျမ်းမျှ အော်ဒါ တန်ဖိုး'),
            value: compactMinor(avgOrder, cur),
            sub: salesOrders.length ? formatMinor(avgOrder, cur) : t('အော်ဒါ မရှိသေးပါ') },
          { label: lang === 'en' ? 'Low stock' : t('Stock နည်းတဲ့ ပစ္စည်းများ'),
            value: lowStockItems.length, sub: t('stock ၅ ခု နှင့် အောက်') },
        ]}
        alert={lowStockItems.length > 0 ? (
          <Link to={`/shops/${shopId}/inventory`}
            className="mt-4 flex min-h-12 items-center gap-2 rounded-control bg-warning-soft px-3 text-sm font-medium text-warning">
            <IconAlert className="h-5 w-5 shrink-0" />
            {lang === 'en' ? `${lowStockItems.length} items need attention` : t('Stock သတိပေးချက်')}
            <IconChevronRight className="ml-auto h-4 w-4 shrink-0" />
          </Link>
        ) : null}
      />

      {products.length === 0 && (
        <section className={cardCls}>
          <SectionHeading icon={IconStore}>{t('နမူနာပစ္စည်းများဖြင့် စတင်ပါ')}</SectionHeading>
          <p className="mb-3 mt-2 text-sm text-muted">
            {t('ပစ္စည်း မရှိသေးပါ — နမူနာ ၁၂ မျိုး ထည့်ပြီး စမ်းကြည့်ပါ။')}
          </p>
          <DemoSeedButton shopId={shopId} readOnly={readOnly} onSeeded={reload} />
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className={`${cardCls} lg:col-span-2`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionHeading icon={IconChart}>{t('အရောင်း အကျဉ်း')}</SectionHeading>
            <div className="flex gap-1 text-meta">
              {RANGES.map(([label]) => (
                <button key={label} type="button" onClick={() => setRange(label)}
                  className={`rounded-full px-2.5 py-1 ${
                    range === label ? 'bg-tint font-semibold text-primary' : 'text-muted'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <SalesChart orders={orders} days={days} />
        </section>

        <section className={cardCls}>
          <SectionHeading icon={IconBag}>{t('အော်ဒါ အခြေအနေ')}</SectionHeading>
          <div className="mt-3 space-y-3">
            {statusCounts.map(([st, count]) => (
              <div key={st} className="text-sm">
                <div className="flex justify-between">
                  <span>{t(ORDER_STATUS_MY[st])}</span>
                  <span className="font-medium">{count}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-background">
                  <div className="h-2 rounded-full bg-brand"
                    style={{ width: `${orders.length ? (count / orders.length) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted">
            {sub.subscription
              ? `${sub.subscription.planName} plan — ${sub.effectiveStatus}`
              : t('Subscription မရှိပါ')}
            {' · '}
            <Link className="inline-flex items-center gap-0.5 font-medium text-primary"
              to={`/shops/${shopId}/subscription`}>
              {t('အသေးစိတ်')}
              <IconChevronRight className="h-4 w-4" />
            </Link>
          </p>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={cardCls}>
          <div className="flex items-center justify-between gap-2">
            <SectionHeading icon={IconReceipt}>{t('နောက်ဆုံး အော်ဒါများ')}</SectionHeading>
            <Link className="inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-primary"
              to={`/shops/${shopId}/orders`}>
              {t('အားလုံး')}
              <IconChevronRight className="h-4 w-4" />
            </Link>
          </div>
          {orders.length === 0
            ? <p className="mt-3 text-sm text-muted">{t('အော်ဒါ မရှိသေးပါ')}</p>
            : (
              <ul className="mt-2 divide-y divide-line text-sm">
                {orders.slice(0, 5).map((o) => (
                  <li key={o.id}>
                    <Link to={`/shops/${shopId}/orders/${o.id}`}
                      className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink">{o.order_number}</span>
                        <span className="block truncate text-muted">
                          {o.customer_name || t('ဝယ်သူ မရွေးထား')} ·{' '}
                          {new Date(o.created_at).toLocaleDateString()}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-semibold text-ink">
                          {formatMinor(o.total_minor, o.currency_code || cur)}
                        </span>
                        <span className={`${chipCls} ${
                          o.status === 'completed' ? 'bg-success-soft text-success'
                            : o.status === 'cancelled' ? 'bg-danger-soft text-danger'
                              : o.status === 'confirmed' || o.status === 'delivering' ? 'bg-pending-soft text-ink'
                                : 'bg-warning-soft text-warning'}`}>
                          {ORDER_STATUS_MY[o.status] ? t(ORDER_STATUS_MY[o.status]) : o.status}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section className={cardCls}>
          <div className="flex items-center justify-between gap-2">
            <SectionHeading icon={IconAlert}>{t('Stock သတိပေးချက်')}</SectionHeading>
            <Link className="inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-primary"
              to={`/shops/${shopId}/inventory`}>
              {t('လက်ကျန်')}
              <IconChevronRight className="h-4 w-4" />
            </Link>
          </div>
          {lowStockItems.length === 0
            ? <p className="mt-3 text-sm text-muted">{t('Stock နည်းတဲ့ ပစ္စည်း မရှိပါ')}</p>
            : (
              <ul className="mt-2 divide-y divide-line text-sm">
                {lowStockItems.slice(0, 5).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0 truncate font-medium text-ink">
                      {p.display_name_override || p.custom_name || p.central_name || t('(အမည်မရှိ)')}
                    </span>
                    <span className={`${chipCls} shrink-0 ${
                      (p.stockQuantity ?? 0) <= 0
                        ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                      {(p.stockQuantity ?? 0) <= 0
                        ? t('Stock ကုန်')
                        : (lang === 'en' ? `${p.stockQuantity} left` : `ကျန် ${p.stockQuantity} ခု`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          <p className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <Link className="inline-flex items-center gap-1 font-medium text-primary"
              to={`/shops/${shopId}/orders`}>
              <IconPlus className="h-4 w-4" />{t('Order အသစ်')}
            </Link>
            <Link className="inline-flex items-center gap-1 font-medium text-primary"
              to={`/shops/${shopId}/assistant`}>
              <IconSparkles className="h-4 w-4" />{t('AI အကူ')}
            </Link>
            <Link className="inline-flex items-center gap-1 font-medium text-primary"
              to={`/shops/${shopId}/finance`}>
              <IconWallet className="h-4 w-4" />{t('ငွေစာရင်း')}
            </Link>
          </p>
        </section>
      </div>
    </div>
  );
}

function SubscriptionInvoices({ shopId }) {
  const { t, lang } = useI18n();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/subscription/invoices`), [shopId]);
  const invoices = asList(data, 'invoices');
  return (
    <section className={cardCls}>
      <h2 className={`mb-3 ${sectionTitleCls}`}>{t('Invoice များ')}</h2>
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
                    {fmtDate(pick(inv, 'dueAt', 'due_at', 'createdAt', 'created_at'), lang)}
                  </span>
                </span>
                <span className="font-semibold text-ink">
                  {amountMinor != null ? formatMinor(amountMinor, currency) : '—'}
                </span>
                <span className={`${chipCls} ${inv.status === 'paid'
                  ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                  {inv.status || '—'}
                </span>
              </div>
              {payments.length > 0 && (
                <ul className="mt-2 space-y-1 pl-3 text-meta text-muted">
                  {payments.map((pay) => (
                    <li key={pay.id}>
                      {pick(pay, 'method', 'paymentMethod', 'payment_method') || '—'} ·{' '}
                      {pickMinor(pay, 'amountMinor', 'amount_minor') != null
                        ? formatMinor(pickMinor(pay, 'amountMinor', 'amount_minor'), currency) : '—'} ·{' '}
                      {fmtDate(pick(pay, 'paidAt', 'paid_at', 'createdAt', 'created_at'), lang)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SubscriptionPage() {
  const { shopId } = useParams();
  const { t } = useI18n();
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
    <div className="space-y-5">
      {sub.readOnly && (
        <p className="rounded-card border border-warning-soft bg-warning-soft/60 p-3 text-sm text-warning">
          {t('Read-only အခြေအနေ')} ({sub.effectiveStatus}) —{' '}
          {t('ငွေပေးချေမှု အတည်ပြုပြီးမှ ပြန်ပြင်လို့ရမယ်။')}
        </p>
      )}
      <PlanCard
        planName={sub.subscription?.planName}
        priceLabel={sub.subscription
          ? `${formatMinor(sub.subscription.priceMinor, sub.subscription.currencyCode)} / ${t('လ')}` : null}
        statusLabel={sub.subscription ? `${t('အခြေအနေ')}: ${sub.effectiveStatus}` : null}
        usage={sub.checks?.orders_per_month
          ? { label: t('ဒီလ Order'), used: sub.checks.orders_per_month.used, limit: sub.checks.orders_per_month.limit } : null}
        renewLabel={sub.subscription
          ? `${t('သက်တမ်း')}: ${new Date(sub.subscription.currentPeriodStart).toLocaleDateString()} — ${new Date(sub.subscription.currentPeriodEnd).toLocaleDateString()}${sub.graceEndsAt ? ` · ${t('Grace ကုန်မည့်ရက်')}: ${new Date(sub.graceEndsAt).toLocaleDateString()}` : ''}` : null}
        emptyLabel={t('Subscription မရှိပါ')}
      />
      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>{t('Limit အသုံးပြုမှု')}</h2>
        {rows.map(([label, check]) => (
          <div key={label} className="mb-2 text-sm">
            <div className="flex justify-between">
              <span>{t(label)}</span>
              <span>{check ? `${check.used} / ${check.limit ?? t('အကန့်အသတ်မရှိ')}` : '—'}</span>
            </div>
            {check?.limit != null && (
              <div className="mt-2 h-2 rounded-full bg-background">
                <div
                  className={`h-2 rounded-full ${check.exceeded ? 'bg-danger' : 'bg-brand'}`}
                  style={{ width: `${Math.min(100, (check.used / check.limit) * 100)}%` }}
                />
              </div>
            )}
          </div>
        ))}
        <p className="mt-3 text-sm text-muted">
          {t('Plan ပြောင်းရန် ဆိုင်ပိုင်ရှင်က KBZPay/WavePay ဖြင့် ပေးချေပြီး အတည်ပြုပေးပါမည်။ Trial ၁၄ ရက် အခမဲ့ · Basic 15,000 MMK/လ · Pro 30,000 MMK/လ။')}
        </p>
      </section>
      <SubscriptionInvoices shopId={shopId} />
    </div>
  );
}
