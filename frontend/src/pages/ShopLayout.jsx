import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { asList, fmtDate, pick, pickMinor } from '../lib/shape.js';
import { LangToggle, useI18n } from '../lib/i18n.jsx';
import { HeaderControls, useTheme } from '../lib/theme.jsx';
import { formatMinor } from '../lib/money.js';
import {
  IconAlert, IconBag, IconBox, IconChart, IconChevronDown, IconChevronRight,
  IconChevronUp, IconCrown, IconHome, IconKey, IconLayers, IconLogout, IconMoney,
  IconMoon, IconMore, IconPlus, IconSettings, IconShield, IconSparkles,
  IconStore, IconSun, IconUser, IconUsers, IconWallet,
} from '../components/icons.jsx';
import {
  BrandWordmark, Empty, ErrorBox, Loading, PlanCard, ProfileCard, SubmitFeedback, SummaryPanel,
  cardCls, chipCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

/* Mockup v3 (docs/design/hifi-mockup-v3.html) shared pieces.
   Mobile <768: wordmark + bell, profile pill, 5-tab bottom nav.
   Tablet 768-1023: 76px rail. Desktop >=1024: 248px sidebar. */
/* Mobile-first nav (2027-01-01 redesign): Home/Orders/Products/
   Finance/More. AI Assistant lives in More + dashboard quick action. */
const NAV = [
  ['', 'ပင်မ', IconHome],
  ['orders', 'အော်ဒါ', IconBag],
  ['products', 'ပစ္စည်း', IconBox],
  ['finance', 'ငွေစာရင်း', IconChart],
  ['more', 'နောက်ထပ်', IconMore],
];
const MORE_PATHS = ['more', 'inventory', 'customers', 'assistant', 'subscription', 'storefront-settings', 'members', 'promotions'];
const SIDE_GROUPS = [
  ['နေ့စဉ်အလုပ်', [
    ['', 'ပင်မ', IconHome], ['orders', 'အော်ဒါ', IconBag],
    ['products', 'ပစ္စည်း', IconBox], ['inventory', 'လက်ကျန်', IconLayers],
  ]],
  ['ဆိုင်', [
    ['customers', 'ဝယ်သူ', IconUsers], ['finance', 'ငွေစာရင်း', IconChart],
    ['assistant', 'AI အကူ', IconSparkles], ['promotions', 'Promotion', IconSparkles],
  ]],
  ['စီမံရန်', [
    ['more', 'ဆိုင် setting', IconSettings],
    ['storefront-settings', 'ဆိုင် လင့်ခ် နဲ့ ငွေလွှဲ', IconStore],
    ['members', 'ဆိုင်အဖွဲ့ဝင်များ', IconUsers],
    ['subscription', 'Subscription', IconCrown],
  ]],
];
const RAIL = [
  ['', 'ပင်မ', IconHome], ['orders', 'အော်ဒါ', IconBag],
  ['products', 'ပစ္စည်း', IconBox], ['finance', 'ငွေစာရင်း', IconChart],
  ['more', 'နောက်ထပ်', IconMore],
];

export const groupCapCls =
  'mx-1 -mb-2 text-[11px] font-bold uppercase leading-[1.5] tracking-[0.13em] text-faint';
export const setGroupCls =
  'rounded-[22px] border border-line bg-surface px-4 py-[2px] shadow-[0_10px_30px_rgba(190,40,100,0.08)]';
/* Pink premium (mockup hifi-mockup-pink-full): gradient pill CTA,
   soft-shadow panel. Local to this file; ui.jsx tokens untouched. */
export const pillBtnCls =
  'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full '
  + 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] px-5 text-sm font-bold leading-[1.35] text-white '
  + 'shadow-[0_8px_20px_rgba(216,17,95,0.28)] transition hover:brightness-105 active:scale-[0.99] '
  + 'disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none';
export const panelCls =
  'min-w-0 rounded-[24px] border border-line bg-surface p-4 '
  + 'shadow-[0_12px_34px_rgba(190,40,100,0.10)] sm:p-5';
export const setRowCls =
  'flex min-h-[72px] items-center gap-3.5 border-b border-line py-4 last:border-b-0';
export const setIconCls =
  'flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl '
  + 'bg-[linear-gradient(135deg,var(--color-primary-soft),var(--color-surface-2))] text-brand';
export const rowNameCls = 'truncate text-sm font-[650] leading-[1.45] text-ink';
export const rowMetaCls = 'mt-[3px] truncate text-xs leading-[1.5] text-muted';

export function hostOf() {
  return typeof window !== 'undefined' ? window.location.host : '';
}
export function amountText(minor, currency) {
  return formatMinor(minor, currency).replace(` ${currency}`, '');
}
const AVATAR_BG = ['bg-[#ffd9e7]', 'bg-[#ffe3ee]', 'bg-[#f3e8ff]', 'bg-[#ffe9f1]', 'bg-[#ffd9e7]'];
export function InitialAvatar({ name, size = 42, index = 0, ring = false }) {
  const initial = (name || 'C').trim().charAt(0).toUpperCase();
  return (
    <span aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full font-extrabold text-primary-deep ${AVATAR_BG[index % AVATAR_BG.length]} ${ring ? 'shadow-[0_0_0_5px_var(--color-primary-soft)]' : ''}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      {initial}
    </span>
  );
}
/** Shop logo image with initial-letter fallback (branding 0021).
 *  Accepts a shop row (logo_url) or public view (logoUrl). */
export function ShopLogo({ shop, name, logoUrl, size = 42, index = 0, rounded = 'rounded-full' }) {
  const url = logoUrl || shop?.logo_url || shop?.logoUrl || null;
  const label = name || shop?.name || 'C';
  if (!url) return <InitialAvatar name={label} size={size} index={index} />;
  return (
    <img src={url} alt="" width={size} height={size}
      className={`shrink-0 border border-line bg-surface object-cover ${rounded}`}
      style={{ width: size, height: size }} />
  );
}
export function StatusChip({ tone = 'grey', children }) {
  const tones = {
    green: 'bg-success-soft text-success',
    amber: 'bg-warning-soft text-warning',
    rose: 'bg-danger-soft text-danger',
    blue: 'bg-pending-soft text-ink',
    grey: 'bg-surface-2 text-muted',
    dark: 'bg-primary-deep text-white',
  };
  return (
    <span className={`${chipCls} ${tones[tone] || tones.grey}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">{children}</span>
    </span>
  );
}
function Badge({ count, className = '' }) {
  if (!count) return null;
  return (
    <span className={`flex h-[19px] min-w-[19px] items-center justify-center rounded-full border-2 border-surface bg-[#e91e7a] px-[5px] text-[10.5px] font-extrabold leading-none text-white ${className}`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}
export function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className="flex min-h-11 w-[52px] shrink-0 items-center disabled:cursor-not-allowed disabled:opacity-40">
      <span aria-hidden="true"
        className={`relative block h-8 w-full rounded-full transition-colors ${checked ? 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)]' : 'bg-line-strong'}`}>
        <span className={`absolute top-[3px] h-[26px] w-[26px] rounded-full bg-white shadow transition-all ${checked ? 'right-[3px]' : 'left-[3px]'}`} />
      </span>
    </button>
  );
}
export function AmberAlert({ children, action }) {
  return (
    <div className="flex items-center gap-3 rounded-[20px] border border-warning-soft bg-warning-soft/40 px-4 py-3.5 shadow-[0_10px_26px_rgba(190,40,100,0.07)]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-warning-soft text-warning">
        <IconAlert className="h-5 w-5" />
      </span>
      <p className="min-w-0 flex-1 text-[13px] leading-[1.5] text-ink">{children}</p>
      {action}
    </div>
  );
}
function Wordmark({ className = '' }) {
  return <BrandWordmark className={className} />;
}

export default function ShopLayout() {
  const { isPlatformAdmin, user } = useAuth();
  const { shopId } = useParams();
  const { pathname } = useLocation();
  const { t } = useI18n();
  const inMore = MORE_PATHS.some((p) => pathname.endsWith(`/${p}`));
  const isHome = pathname === `/shops/${shopId}` || pathname === `/shops/${shopId}/`;
  const { loading, data, error, reload } = useLoad(async () => {
    const [shopRes, subRes, ordersRes] = await Promise.all([
      api.get(`/shops/${shopId}`),
      api.get(`/shops/${shopId}/subscription`),
      // Badge count only; a failed orders read must not break the shell.
      api.get(`/shops/${shopId}/orders?limit=100`).catch(() => ({ orders: [] })),
    ]);
    return {
      shop: shopRes.shop, role: shopRes.role,
      subscription: subRes.subscription, orders: ordersRes.orders || [],
    };
  }, [shopId]);

  if (loading) return <Loading />;
  if (error) return <main className="mx-auto max-w-2xl px-5 py-6"><ErrorBox error={error} onRetry={reload} /></main>;

  const { shop, role, subscription, orders } = data;
  const readOnly = subscription.readOnly;
  const plan = subscription.subscription;
  const planName = plan?.planName;
  const ordersCheck = subscription.checks?.orders_per_month;
  const pendingCount = orders.filter(
    (o) => o.status === 'pending_verification' && o.payment_method !== 'cod').length;
  const roleLabel = role === 'OWNER' ? t('ပိုင်ရှင်') : 'Manager';
  const shopLink = `${hostOf()}/s/${shop.slug}`;

  const sideLink = ([path, label, Icon]) => (
    <NavLink
      key={path || 'home'}
      to={path ? `/shops/${shopId}/${path}` : `/shops/${shopId}`}
      end={path === ''}
      className={({ isActive }) =>
        `flex min-h-[46px] items-center gap-3 rounded-[14px] px-3 text-sm leading-[1.5] transition ${
          isActive
            ? 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] font-extrabold text-white shadow-[0_8px_20px_rgba(216,17,95,0.30)]'
            : 'font-[550] text-muted hover:bg-surface-2 hover:text-primary'}`}
    >
      <Icon className="h-[19px] w-[19px] shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t(label)}</span>
      {path === 'orders' && pendingCount > 0 && (
        <span className="ml-auto rounded-full bg-white px-2 text-[11px] font-extrabold leading-[18px] text-[#d8115f] ring-1 ring-[#f6c9da]">
          {pendingCount > 99 ? '99+' : pendingCount}
        </span>
      )}
    </NavLink>
  );

  return (
    <div className="min-h-dvh md:flex">
      {/* Tablet rail — 76px */}
      <aside className="sticky top-0 hidden h-dvh w-[76px] shrink-0 flex-col items-center gap-1.5 border-r border-line bg-[linear-gradient(180deg,var(--color-surface),var(--color-surface-2))] px-2.5 py-5 md:flex lg:hidden">
        <Link to="/shops" aria-label={t('ဆိုင်များ')}
          className="mb-4 flex h-[46px] w-[46px] items-center justify-center rounded-[16px] bg-[linear-gradient(135deg,#ec2c7d,#8e1245)] text-[19px] font-extrabold text-white shadow-[0_10px_24px_rgba(216,17,95,0.32)]">
          C
        </Link>
        {RAIL.map(([path, label, Icon]) => (
          <NavLink key={path || 'home'}
            to={path ? `/shops/${shopId}/${path}` : `/shops/${shopId}`}
            end={path === ''}
            className={({ isActive }) => {
              const active = isActive || (path === 'more' && inMore);
              return `relative flex min-h-14 w-14 flex-col items-center justify-center gap-[3px] rounded-[16px] text-[9.5px] leading-[1.35] transition ${
                active
                  ? 'bg-[linear-gradient(160deg,#ec2c7d,#d8115f)] font-extrabold text-white shadow-[0_10px_22px_rgba(216,17,95,0.32)]'
                  : 'font-[650] text-faint hover:bg-surface-2 hover:text-primary'}`;
            }}>
            <Icon className="h-[21px] w-[21px]" />
            <span className="max-w-full truncate px-0.5">{t(label)}</span>
            {path === 'orders' && <Badge count={pendingCount} className="absolute right-1 top-0.5" />}
          </NavLink>
        ))}
        <Link to="/account" aria-label={t('အကောင့်')} className="mt-auto">
          <InitialAvatar name={user?.displayName || shop.name} size={44} />
        </Link>
      </aside>

      {/* Desktop sidebar — 248px */}
      <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col overflow-y-auto border-r border-line bg-[linear-gradient(180deg,var(--color-surface),var(--color-surface-2))] px-4 py-6 lg:flex">
        <Link to="/shops" className="px-2" aria-label={t('ဆိုင်များ')}>
          <Wordmark />
        </Link>
        <Link to="/shops"
          className="mt-[22px] flex items-center gap-[11px] rounded-[18px] border border-line bg-surface p-3 shadow-[0_8px_22px_rgba(190,40,100,0.08)] transition hover:border-line-strong">
          <ShopLogo shop={shop} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-[650] leading-[1.45] text-ink">{shop.name}</span>
            <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">{shopLink}</span>
          </span>
          <span className="flex shrink-0 flex-col text-faint" aria-hidden="true">
            <IconChevronUp className="h-[13px] w-[13px]" />
            <IconChevronDown className="-mt-1 h-[13px] w-[13px]" />
          </span>
        </Link>
        <nav className="mt-[26px] flex flex-col gap-0.5">
          {SIDE_GROUPS.map(([cap, links], gi) => (
            <div key={cap} className="flex flex-col gap-0.5">
              <p className={`mx-3 mb-2 text-[10.5px] font-extrabold uppercase leading-[1.5] tracking-[0.14em] text-faint ${gi === 0 ? 'mt-0' : 'mt-5'}`}>
                {t(cap)}
              </p>
              {links.map(sideLink)}
            </div>
          ))}
          <p className="mx-3 mb-2 mt-5 text-[10.5px] font-extrabold uppercase leading-[1.5] tracking-[0.14em] text-faint">
            {t('အကောင့်')}
          </p>
          <NavLink to="/account"
            className={({ isActive }) =>
              `flex min-h-[46px] items-center gap-3 rounded-[14px] px-3 text-sm leading-[1.5] transition ${
                isActive
                  ? 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] font-extrabold text-white shadow-[0_8px_20px_rgba(216,17,95,0.30)]'
                  : 'font-[550] text-muted hover:bg-surface-2 hover:text-primary'}`}>
            <IconUser className="h-[19px] w-[19px] shrink-0" />
            <span className="truncate">{t('အကောင့်')}</span>
          </NavLink>
          {isPlatformAdmin && (
            <NavLink to="/platform"
              className={({ isActive }) =>
                `flex min-h-[46px] items-center gap-3 rounded-[11px] px-3 text-sm leading-[1.5] ${
                  isActive ? 'bg-tint font-extrabold text-primary' : 'font-[550] text-muted hover:bg-background'}`}>
              <IconShield className="h-[19px] w-[19px] shrink-0" />
              <span className="truncate">{t('Platform စီမံခန့်ခွဲမှု')}</span>
            </NavLink>
          )}
        </nav>
        <div className="relative mt-auto overflow-hidden rounded-[22px] bg-[linear-gradient(135deg,#ec2c7d,#8e1245)] p-[18px] text-[#fff0f5] shadow-[0_16px_36px_rgba(216,17,95,0.32)]">
          <span aria-hidden="true"
            className="pointer-events-none absolute -right-[60px] -top-[80px] h-[190px] w-[190px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.28),transparent_68%)]" />
          <span aria-hidden="true"
            className="pointer-events-none absolute -bottom-[70px] -left-[40px] h-[150px] w-[150px] rounded-full bg-[radial-gradient(circle,rgba(255,185,210,0.35),transparent_68%)]" />
          <div className="relative">
            <p className="text-[10.5px] font-extrabold uppercase leading-[1.5] tracking-[0.14em] text-[#ffd9e7]">
              {(planName || 'Trial')} plan
            </p>
            <p className="mt-1.5 text-sm font-[650] leading-[1.5]">{t('သင့်ဆိုင် တိုးတက်လာနေပါတယ်။')}</p>
            {ordersCheck && (
              <>
                <div className="mt-[13px] h-[7px] overflow-hidden rounded-full bg-white/20">
                  <div className="h-full rounded-full bg-white"
                    style={{ width: `${ordersCheck.limit ? Math.min(100, (ordersCheck.used / ordersCheck.limit) * 100) : 100}%` }} />
                </div>
                <small className="mt-[7px] block text-[11.5px] leading-[1.5] text-[#ffd9e7]">
                  {ordersCheck.limit != null
                    ? `${ordersCheck.used} of ${ordersCheck.limit} ${t('ဒီလ အော်ဒါ အသုံးပြုထားတယ်')}`
                    : `${ordersCheck.used} ${t('ဒီလ အော်ဒါ အသုံးပြုထားတယ်')}`}
                </small>
              </>
            )}
            <Link to={`/shops/${shopId}/subscription`}
              className="mt-2 inline-flex min-h-11 items-center gap-1 text-[13px] font-extrabold text-white underline decoration-white/50 underline-offset-4">
              {t('Plan စီမံမယ်')} →
            </Link>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-3.5 min-[414px]:px-5 md:px-[30px] md:pb-10 md:pt-[26px] lg:px-[38px] lg:pb-[38px] lg:pt-[30px]">
        <header className="mb-5 flex flex-col gap-5">
          <div className="flex min-h-12 items-center justify-between gap-3">
            <Link to="/shops" className="md:hidden" aria-label={t('ဆိုင်များ')}>
              <Wordmark />
            </Link>
            <p className="hidden min-w-0 truncate text-[13px] leading-[1.55] text-muted md:block lg:hidden">
              {shop.name} · {shopLink}
            </p>
            <p className="hidden min-w-0 truncate text-[13px] leading-[1.55] text-muted lg:block">
              {shop.name} · {shop.currency_code}
            </p>
            <div className="flex shrink-0 items-center gap-2.5">
              <span className="hidden lg:inline-flex"><HeaderControls /></span>
              <Link to={`/shops/${shopId}/orders`}
                aria-label={t('အသိပေးချက်များ')}
                className="relative flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-brand shadow-[0_8px_20px_rgba(190,40,100,0.12)] transition hover:bg-surface-2">
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9Z" /><path d="M10 20a2.2 2.2 0 0 0 4 0" />
                </svg>
                {pendingCount > 0 && (
                  <span aria-hidden="true"
                    className="absolute right-[11px] top-2.5 h-[9px] w-[9px] rounded-full border-2 border-surface bg-[#e91e7a]" />
                )}
              </Link>
              <div className="hidden md:block">
                <AvatarMenu shop={shop} roleLabel={roleLabel} planName={planName}
                  subscription={subscription} variant="who" />
              </div>
            </div>
          </div>
          {(isHome || inMore) && (
            <div className="md:hidden">
              <AvatarMenu shop={shop} roleLabel={roleLabel} planName={planName}
                subscription={subscription} variant="pill" />
            </div>
          )}
        </header>

        {readOnly && (
          <div className="mb-5">
            <AmberAlert>
              <b className="font-extrabold">{t('Subscription က read-only ဖြစ်နေတယ်')}</b>{' '}
              ({subscription.effectiveStatus}) —{' '}
              {t('ကြည့်လို့ပဲရမယ်၊ ပြင်လို့မရပါ။ Subscription စာမျက်နှာမှာ အသေးစိတ် ကြည့်ပါ။')}
            </AmberAlert>
          </div>
        )}

        <Outlet context={{ shop, role, subscription, readOnly, reloadShop: reload }} />
      </div>

      {/* Mobile bottom nav — pill indicator + orders badge */}
      <nav className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-10 grid grid-cols-5 rounded-[26px] border border-line bg-surface/95 px-2 py-2 shadow-[0_18px_42px_rgba(190,40,100,0.20)] backdrop-blur md:hidden">
        {NAV.map(([path, label, Icon]) => (
          <NavLink
            key={path || 'home'}
            to={path ? `/shops/${shopId}/${path}` : `/shops/${shopId}`}
            end={path === ''}
            className={({ isActive }) => {
              const active = isActive || (path === 'more' && inMore);
              return `relative flex min-h-[52px] min-w-0 flex-col items-center gap-[3px] px-0.5 pb-0.5 pt-1 text-[11px] leading-[1.35] ${
                active ? 'font-extrabold text-primary' : 'font-[550] text-faint'}`;
            }}
          >
            {({ isActive }) => {
              const active = isActive || (path === 'more' && inMore);
              return (
                <>
                  {path === 'orders' && (
                    <Badge count={pendingCount} className="absolute right-[calc(50%-26px)] top-0" />
                  )}
                  <span className={`flex h-[32px] w-[54px] items-center justify-center rounded-full transition ${
                    active
                      ? 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] text-white shadow-[0_8px_18px_rgba(216,17,95,0.34)]'
                      : ''}`}>
                    <Icon className="h-[22px] w-[22px] shrink-0" />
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

/** Profile pill / desktop "who" -> profile sheet (mockup screen 12):
 *  identity, Owner role, plan usage, account actions, sign out. */
function AvatarMenu({ shop, roleLabel, planName, subscription, variant }) {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { shopId } = useParams();
  const [open, setOpen] = useState(false);
  const [shops, setShops] = useState(null);
  const ref = useRef(null);
  const displayName = user?.displayName || shop.name;
  const plan = subscription?.subscription;
  const ordersCheck = subscription?.checks?.orders_per_month;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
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

  const sheetRow = (to, Icon, name, meta) => (
    <Link key={name} to={to} className={setRowCls} onClick={() => setOpen(false)}>
      <span className={setIconCls}><Icon className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className={`block ${rowNameCls}`}>{name}</span>
        {meta && <span className={`block ${rowMetaCls}`}>{meta}</span>}
      </span>
      <IconChevronRight className="h-[19px] w-[19px] shrink-0 text-faint" />
    </Link>
  );

  return (
    <div className="relative" ref={ref}>
      {variant === 'pill' ? (
        <button type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={open}
          aria-label={t('အကောင့်')}
          className="flex min-h-[54px] w-full items-center gap-[11px] rounded-full border border-line bg-surface py-[5px] pl-[5px] pr-4 text-left shadow-[0_10px_26px_rgba(190,40,100,0.10)]">
          <InitialAvatar name={displayName} size={44} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-extrabold leading-[1.35] text-ink">{displayName}</span>
            <span className="block truncate text-[11.5px] leading-[1.4] text-muted">
              {roleLabel}{planName ? ` · ${planName} plan` : ''}
            </span>
          </span>
          <IconChevronRight className="h-[19px] w-[19px] shrink-0 text-faint" />
        </button>
      ) : (
        <button type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={open}
          aria-label={t('အကောင့်')}
          className="flex min-h-12 shrink-0 items-center gap-3 rounded-full text-left">
          <span className="hidden min-w-0 text-right sm:block">
            <span className="block max-w-40 truncate text-sm font-bold leading-[1.45] text-ink">{displayName}</span>
            <span className="block truncate text-xs leading-[1.5] text-muted">
              {roleLabel}{planName ? ` · ${planName} plan` : ''}
            </span>
          </span>
          <InitialAvatar name={displayName} size={44} />
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center"
          role="dialog" aria-modal="true" aria-label={t('ကိုယ်ရေးအချက်အလက်')}>
          <button type="button" aria-label={t('ပိတ်မယ်')} onClick={() => setOpen(false)}
            className="absolute inset-0 bg-[rgba(61,10,32,0.45)]" />
          <div className="relative max-h-[86dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-surface px-5 pb-[calc(26px+env(safe-area-inset-bottom))] pt-3 shadow-[0_-18px_44px_rgba(190,40,100,0.28)] sm:rounded-[28px] sm:pb-[26px]">
            <div aria-hidden="true" className="mx-auto mb-4 h-[5px] w-11 rounded-full bg-line-strong sm:hidden" />
            <button type="button" onClick={() => setOpen(false)} aria-label={t('ပိတ်မယ်')}
              className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-primary">
              <span aria-hidden="true" className="text-lg leading-none">×</span>
            </button>
            <div className="pt-1 text-center">
              <div className="flex justify-center">
                <InitialAvatar name={displayName} size={76} ring />
              </div>
              <h3 className="mt-3.5 truncate text-xl font-extrabold leading-[1.3] tracking-[-0.01em] text-ink">
                {displayName}
              </h3>
              {user && (
                <p className="mt-[3px] break-words text-[13px] leading-[1.6] text-muted">
                  {user.email}{user.phone ? ` · ${user.phone}` : ''}
                </p>
              )}
              <p className="mt-3 flex flex-wrap justify-center gap-[7px]">
                <span className={`${chipCls} bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] px-3 py-1.5 text-xs text-white shadow-[0_6px_16px_rgba(216,17,95,0.30)]`}>★ {roleLabel}</span>
                {planName && <StatusChip tone="green">{planName} plan</StatusChip>}
                <StatusChip tone="grey">{shop.name}</StatusChip>
              </p>
            </div>
            <div className={`${setGroupCls} mt-5`}>
              {sheetRow('/account', IconUser, t('ကိုယ်ရေးပြင်မယ်'), t('အမည်၊ ပုံ၊ ဖုန်း'))}
              {sheetRow('/shops', IconStore, t('ဆိုင်ပြောင်းမယ်'),
                shops && shops.length > 1 ? shops.map((s) => s.name).join(' · ') : shop.name)}
              {sheetRow(`/shops/${shopId}/subscription`, IconCrown,
                planName ? `${planName} plan` : 'Subscription',
                ordersCheck
                  ? `${ordersCheck.used}${ordersCheck.limit != null ? ` of ${ordersCheck.limit}` : ''} ${t('အော်ဒါ အသုံးပြုထားတယ်')}${plan ? ` · ${t('သက်တမ်း ကုန်ဆုံးမည့်ရက်')} ${new Date(plan.currentPeriodEnd).toLocaleDateString()}` : ''}`
                  : null)}
              {sheetRow('/account', IconKey, t('Password နဲ့ လုံခြုံရေး'), t('Session များ၊ နှစ်ဆင့် စစ်ဆေးမှု'))}
              <div className={setRowCls}>
                <span className={setIconCls}>
                  {theme === 'dark' ? <IconSun className="h-5 w-5" /> : <IconMoon className="h-5 w-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block ${rowNameCls}`}>{t('အမှောင် theme')}</span>
                  <span className={`block ${rowMetaCls}`}>{t('ဖုန်းအတိုင်း အလိုအလျောက်')}</span>
                </span>
                <Switch checked={theme === 'dark'} onChange={toggleTheme} label={t('အမှောင် theme')} />
              </div>
              <div className={setRowCls}>
                <span className="min-w-0 flex-1 pl-[58px]">
                  <span className={`block ${rowNameCls}`}>{t('ဘာသာစကား')}</span>
                </span>
                <LangToggle />
              </div>
            </div>
            <button type="button"
              className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-danger-soft bg-surface px-[18px] text-[15px] font-bold text-danger shadow-sm"
              onClick={async () => { setOpen(false); await signOut(); navigate('/login'); }}>
              <IconLogout className="h-[18px] w-[18px]" /> {t('ထွက်')}
            </button>
          </div>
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
        className={pillBtnCls}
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

/** More tab (mockup 13) merged with Settings head (mockup 7):
 *  profile card, plan card, then destinations grouped by job. */
export function MorePage() {
  const { shopId } = useParams();
  const { t } = useI18n();
  const { isPlatformAdmin, user } = useAuth();
  const { shop, role, subscription } = useOutletContext();
  const plan = subscription?.subscription;
  const ordersCheck = subscription?.checks?.orders_per_month;
  const groups = [
    ['ဆိုင်လည်ပတ်ရန်', [
      [`/shops/${shopId}/inventory`, 'လက်ကျန်', 'ပစ္စည်း လက်ကျန် နဲ့ အဝင်/အထွက်', IconLayers, null],
      [`/shops/${shopId}/customers`, 'ဝယ်သူများ', 'ဝယ်သူ စာရင်း ကြည့်ရန် / ထည့်ရန်', IconUsers, null],
      [`/shops/${shopId}/finance`, 'ငွေစာရင်း', 'ဝင်ငွေ / ထွက်ငွေ မှတ်တမ်း', IconChart, null],
      [`/shops/${shopId}/assistant`, 'AI အကူ', 'ပစ္စည်း အကြံပေးချက် နဲ့ ဝယ်သူ မေးခွန်းများ', IconSparkles, null],
      [`/shops/${shopId}/promotions`, 'Promotion နဲ့ Loyalty', 'Promo code၊ loyalty မှတ်၊ သက်တမ်းသတိပေးချက်', IconSparkles, null],
    ]],
    ['ဆိုင် နဲ့ အကောင့်', [
      [`/shops/${shopId}/storefront-settings`, 'ဆိုင် လင့်ခ် နဲ့ ငွေလွှဲ',
        `${hostOf()}/s/${shop.slug}`, IconStore, 'live'],
      [`/shops/${shopId}/subscription`, 'Subscription',
        plan
          ? `${plan.planName}${ordersCheck ? ` · ${ordersCheck.used}${ordersCheck.limit != null ? ` of ${ordersCheck.limit}` : ''} ${t('အော်ဒါ အသုံးပြုထားတယ်')}` : ''}`
          : 'Plan နဲ့ limit အသုံးပြုမှု', IconCrown, null],
      [`/shops/${shopId}/members`, 'ဆိုင်အဖွဲ့ဝင်များ', 'အဖွဲ့ဝင်များ နဲ့ ခွင့်ပြုချက်များ', IconUsers, null],
      ['/account', 'အကောင့်', 'ကိုယ်ရေးအချက်အလက်၊ password နဲ့ စက်များ', IconUser, null],
      ...(isPlatformAdmin
        ? [['/platform', 'Platform စီမံခန့်ခွဲမှု', 'ဆိုင်များ၊ catalog၊ plan နဲ့ invoice များ', IconShield, null]]
        : []),
    ]],
  ];
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-[23px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink lg:text-[26px]">
          {t('နောက်ထပ်')}
        </h2>
        <p className="mt-[5px] text-[13px] leading-[1.55] text-muted">
          {t('ကျန်တာအားလုံး အလုပ်အလိုက် စုထားပါတယ်')}
        </p>
      </div>

      <p className={groupCapCls}>{t('ကိုယ်ရေးအချက်အလက်')}</p>
      <ProfileCard
        name={user?.displayName || shop?.name}
        email={user?.email}
        phone={user?.phone}
        roleLabel={role === 'OWNER' ? t('ပိုင်ရှင်') : 'Manager'}
        planLabel={plan ? `${plan.planName} plan` : null}
        action={<>
          <Link to="/account"
            className="inline-flex min-h-11 min-w-0 flex-1 basis-0 items-center justify-center whitespace-nowrap rounded-full border border-line-strong bg-surface px-2 py-2.5 text-center text-sm font-bold leading-[1.45] text-primary shadow-sm transition hover:bg-surface-2">
            {t('ကိုယ်ရေးပြင်မယ်')}
          </Link>
          <Link to="/shops"
            className="inline-flex min-h-11 min-w-0 flex-1 basis-0 items-center justify-center whitespace-nowrap rounded-full border border-line-strong bg-surface px-2 py-2.5 text-center text-sm font-bold leading-[1.45] text-primary shadow-sm transition hover:bg-surface-2">
            {t('ဆိုင်ပြောင်းမယ်')}
          </Link>
        </>}
      />

      <p className={groupCapCls}>Subscription</p>
      <PlanCard
        planName={plan?.planName}
        priceLabel={plan ? `${formatMinor(plan.priceMinor, plan.currencyCode)} / ${t('လ')}` : null}
        statusLabel={plan ? `${t('အခြေအနေ')}: ${subscription.effectiveStatus}` : null}
        usage={ordersCheck ? { label: t('ဒီလ Order'), used: ordersCheck.used, limit: ordersCheck.limit } : null}
        renewLabel={plan ? `${t('သက်တမ်း ကုန်ဆုံးမည့်ရက်')} ${new Date(plan.currentPeriodEnd).toLocaleDateString()}` : null}
        emptyLabel={t('Subscription မရှိပါ')}
        action={<Link to={`/shops/${shopId}/subscription`}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-white px-[18px] text-[15px] font-extrabold text-[#b30f57] shadow-[0_10px_24px_rgba(0,0,0,0.18)] transition hover:brightness-95">
          {t('Plan စီမံမယ်')}</Link>}
      />

      {groups.map(([cap, links]) => (
        <div key={cap} className="contents">
          <p className={groupCapCls}>{t(cap)}</p>
          <div className={setGroupCls}>
            {links.map(([path, label, desc, Icon, chip]) => (
              <Link key={path} to={path} className={setRowCls}>
                <span className={setIconCls}><Icon className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className={`block ${rowNameCls}`}>{t(label)}</span>
                  <span className={`block ${rowMetaCls}`}>{t(desc)}</span>
                </span>
                {chip === 'live'
                  ? <StatusChip tone="green">{t('ဖွင့်ထားဆဲ')}</StatusChip>
                  : <IconChevronRight className="h-[19px] w-[19px] shrink-0 text-faint" />}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const ORDER_STATUS_MY = {
  draft: 'မူကြမ်း', confirmed: 'အတည်ပြုပြီး',
  completed: 'ပြီးဆုံး', cancelled: 'ပယ်ဖျက်',
  pending_verification: 'ငွေလွှဲ စစ်ဆေးဆဲ', delivering: 'ပို့ဆောင်ဆဲ',
};
const PAYMENT_LABEL = {
  cash: 'ငွေသား', kbzpay: 'KBZPay', wavepay: 'WavePay', cb_pay: 'CB Pay',
  bank_transfer: 'Bank transfer', cod: 'COD', other: 'အခြား',
};
const RANGES = [['7D', 7], ['30D', 30], ['90D', 90], ['12M', 365]];

function statusTone(st) {
  return st === 'completed' ? 'green'
    : st === 'cancelled' ? 'rose'
      : st === 'delivering' || st === 'confirmed' ? 'blue' : 'amber';
}
function statusLabel(t, order) {
  if (order.status === 'pending_verification' && order.payment_method !== 'cod') {
    return t('slip စစ်မယ်');
  }
  return ORDER_STATUS_MY[order.status] ? t(ORDER_STATUS_MY[order.status]) : order.status;
}
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

function SalesChart({ orders, days }) {
  const { t } = useI18n();
  const buckets = [];
  const today = startOfDay(new Date());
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
  const W = 560; const H = 208; const PAD = 8; const TOP = 14; const BOT = 24;
  const pts = buckets.map((v, i) => [
    PAD + (i * (W - PAD * 2)) / Math.max(buckets.length - 1, 1),
    H - BOT - (v / max) * (H - TOP - BOT),
  ]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${PAD},${H - BOT} ${line} ${W - PAD},${H - BOT}`;
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3.5 h-52 w-full" role="img"
      aria-label={t('အရောင်း chart')}>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <line key={f} x1={PAD} x2={W - PAD}
          y1={H - BOT - f * (H - TOP - BOT)} y2={H - BOT - f * (H - TOP - BOT)}
          stroke="var(--color-line)" strokeWidth="1" />
      ))}
      <defs>
        <linearGradient id="dash-sales-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ec2c7d" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#ec2c7d" stopOpacity="0.03" />
        </linearGradient>
        <linearGradient id="dash-sales-line" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#f48fb8" />
          <stop offset="100%" stopColor="#d8115f" />
        </linearGradient>
      </defs>
      <polygon points={area} fill="url(#dash-sales-fill)" />
      <polyline points={line} fill="none" stroke="url(#dash-sales-line)" strokeWidth="3"
        strokeLinecap="round" strokeLinejoin="round" />
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3" fill="var(--color-surface)"
          stroke="#e91e7a" strokeWidth="2" />
      ))}
      {last && (
        <circle cx={last[0]} cy={last[1]} r="5.5" fill="#d8115f"
          stroke="var(--color-surface)" strokeWidth="2.5" />
      )}
    </svg>
  );
}

export function Dashboard() {
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { user } = useAuth();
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
  const { shop, products, orders, orderTotal } = data;
  const cur = shop.currency_code;
  const salesOrders = orders.filter((o) => o.status !== 'cancelled');
  const today = startOfDay(new Date());
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
  const onDay = (o, day) => {
    const d = new Date(o.created_at);
    return d >= day && d < new Date(day.getTime() + 86400000);
  };
  const todayOrders = salesOrders.filter((o) => onDay(o, today));
  const salesToday = todayOrders.reduce((sum, o) => sum + o.total_minor, 0);
  const salesYesterday = salesOrders.filter((o) => onDay(o, yesterday))
    .reduce((sum, o) => sum + o.total_minor, 0);
  const deltaPct = salesYesterday > 0
    ? ((salesToday - salesYesterday) / salesYesterday) * 100 : null;
  const avgOrder = todayOrders.length ? Math.round(salesToday / todayOrders.length) : 0;
  const lowStockItems = products.filter((p) => (p.stockQuantity ?? 0) <= 5);
  const pending = orders.filter(
    (o) => o.status === 'pending_verification' && o.payment_method !== 'cod');
  const pendingMethods = [...new Set(pending.map((o) => PAYMENT_LABEL[o.payment_method]).filter(Boolean))];
  const days = RANGES.find(([label]) => label === range)[1];
  const rangeFrom = new Date(today); rangeFrom.setDate(rangeFrom.getDate() - days + 1);
  const rangeTotal = salesOrders
    .filter((o) => new Date(o.created_at) >= rangeFrom)
    .reduce((sum, o) => sum + o.total_minor, 0);
  const statusRows = [
    ['pending_verification', '#e8a13a'], ['delivering', '#8b5cf6'],
    ['completed', '#e91e7a'], ['cancelled', '#e0655a'],
    ['confirmed', '#f48fb8'], ['draft', 'var(--color-line-strong)'],
  ].map(([st, color]) => [st, color, orders.filter((o) => o.status === st).length]);
  const hour = new Date().getHours();
  const greeting = t(hour < 12 ? 'မင်္ဂလာနံနက်ခင်းပါ' : hour < 17 ? 'မင်္ဂလာနေ့လယ်ခင်းပါ' : 'မင်္ဂလာညနေခင်းပါ');
  const firstName = (user?.displayName || shop.name).trim().split(/\s+/)[0];
  const dateLine = new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'my-MM',
    { weekday: 'long', day: 'numeric', month: 'long' });
  const quick = [
    [`/shops/${shopId}/products`, 'ပစ္စည်း ထည့်မယ်', IconPlus],
    [`/shops/${shopId}/orders`, 'Order အသစ်', IconBag],
    [`/shops/${shopId}/inventory`, 'ပြန်ဖြည့်မယ်', IconLayers],
    [`/shops/${shopId}/assistant`, 'AI အကူ', IconSparkles],
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="order-1 flex items-center gap-4">
        <span className="min-w-0 flex-1">
          <h2 className="text-[25px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink lg:text-[30px]">
            {greeting}, {firstName}
          </h2>
          <p className="mt-[5px] flex flex-wrap items-center gap-2 text-[13px] leading-[1.55] text-muted">
            <span className="truncate font-semibold text-ink">{shop.name}</span>
            <span className="inline-flex items-center rounded-full bg-primary-soft px-2.5 py-1 text-[11.5px] font-bold leading-[1.35] text-primary">
              {dateLine}
            </span>
          </p>
        </span>
        <span className="shrink-0 shadow-[0_12px_28px_rgba(190,40,100,0.18)] [&>img]:rounded-[18px] [&>span]:!rounded-[18px]">
          <ShopLogo shop={shop} size={54} rounded="rounded-[18px]" />
        </span>
      </div>

      <div className="order-2 flex flex-col gap-3.5">
        <div className="overflow-hidden rounded-[24px] shadow-[0_18px_40px_rgba(216,17,95,0.30)]">
        <SummaryPanel
          eyebrow={shop.name}
          heroLabel={t('ယနေ့ အရောင်း')}
          heroValue={<>
            {amountText(salesToday, cur)}{' '}
            <small className="text-sm font-[650] tracking-[0.04em] text-[#ffd9e7]">{cur}</small>
          </>}
          heroSub={deltaPct != null ? (
            <span className="mt-2.5 inline-flex items-center gap-[5px] rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold leading-[1.5] text-white">
              {deltaPct >= 0 ? '▲' : '▼'} {Math.abs(deltaPct).toFixed(1)}%{' '}
              <span className="font-[550] text-[#ffd9e7]">
                {t('မနေ့ကနဲ့ ယှဉ်ရင်')} ({amountText(salesYesterday, cur)})
              </span>
            </span>
          ) : null}
        />
        </div>
        {/* KPI cards — same real figures the panel used to divide. */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            {
              label: t('ယနေ့ အော်ဒါ'), value: todayOrders.length, Icon: IconBag,
              sub: `${t('ပျမ်းမျှ အော်ဒါ')} ${amountText(avgOrder, cur)} ${cur}`,
              hero: true,
            },
            {
              label: `${t('ပျမ်းမျှ အော်ဒါ')} · ${cur}`,
              value: amountText(avgOrder, cur), Icon: IconMoney, sub: shop.name,
            },
            {
              label: t('stock နည်းနေတယ်'), value: lowStockItems.length,
              Icon: IconLayers,
              sub: t('ပစ္စည်း အရေအတွက် (items)'),
            },
            {
              label: t('slip စစ်မယ်'), value: pending.length, Icon: IconWallet,
              sub: pendingMethods.join(' / ') || t('ငွေလွှဲ စစ်ဆေးရန် ရှိတယ်'),
            },
          ].map(({ label, value, Icon, sub, hero }) => (
            <div key={label}
              className={hero
                ? 'relative min-w-0 overflow-hidden rounded-[22px] bg-[linear-gradient(140deg,#ec2c7d,#b30f57)] p-4 text-white shadow-[0_16px_34px_rgba(216,17,95,0.32)]'
                : 'min-w-0 rounded-[22px] border border-line bg-[linear-gradient(165deg,var(--color-surface),var(--color-surface-2))] p-4 shadow-[0_12px_30px_rgba(190,40,100,0.10)]'}>
              <span className={`flex h-10 w-10 items-center justify-center rounded-full ${
                hero ? 'bg-white/20 text-white' : 'bg-primary-soft text-brand'}`}>
                <Icon className="h-5 w-5" />
              </span>
              <p className={`mt-3 truncate text-[12px] font-semibold leading-[1.45] ${
                hero ? 'text-[#ffd9e7]' : 'text-muted'}`}>{label}</p>
              <p className={`truncate text-[24px] font-extrabold leading-[1.2] tabular-nums ${
                hero ? 'text-white' : 'text-ink'}`}>{value}</p>
              <p className={`mt-0.5 truncate text-[11.5px] leading-[1.45] ${
                hero ? 'text-[#ffd9e7]' : 'text-faint'}`}>{sub}</p>
            </div>
          ))}
        </div>
      </div>

      {pending.length > 0 && (
        <div className="order-3">
          <AmberAlert action={(
            <Link to={`/shops/${shopId}/orders`}
              className="-my-3 whitespace-nowrap px-1 py-3 text-[13px] font-extrabold text-primary">
              {t('စစ်ဆေးမယ်')} →
            </Link>
          )}>
            <b className="font-extrabold">
              {pending.length} {t('ငွေလွှဲ စစ်ဆေးရန် ရှိတယ်')}။
            </b>
            {pendingMethods.length > 0 && (
              <><br />{pendingMethods.join(' / ')} {t('ငွေလွှဲ စစ်ဆေးရန် စောင့်နေပါတယ်။')}</>
            )}
          </AmberAlert>
        </div>
      )}

      <div className="order-4 grid grid-cols-4 gap-2.5">
        {quick.map(([to, label, Icon]) => (
          <Link key={label} to={to}
            className="flex min-h-[86px] flex-col items-center justify-center gap-[8px] rounded-[20px] border border-line bg-surface px-1 pb-[12px] pt-3.5 text-center text-[11.5px] font-[650] leading-[1.4] text-ink shadow-[0_10px_26px_rgba(190,40,100,0.09)] transition hover:border-line-strong hover:bg-surface-2">
            <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-[linear-gradient(140deg,#f48fb8,#e91e7a)] text-white shadow-[0_8px_18px_rgba(216,17,95,0.30)]">
              <Icon className="h-5 w-5" />
            </span>
            {t(label)}
          </Link>
        ))}
      </div>

      {products.length === 0 && (
        <section className={`${panelCls} order-5`}>
          <h3 className={sectionTitleCls}>{t('နမူနာပစ္စည်းများဖြင့် စတင်ပါ')}</h3>
          <p className="mb-4 mt-2 text-sm leading-[1.6] text-muted">
            {t('ပစ္စည်း မရှိသေးပါ — နမူနာ ၁၂ မျိုး ထည့်ပြီး စမ်းကြည့်ပါ။')}
          </p>
          <DemoSeedButton shopId={shopId} readOnly={readOnly} onSeeded={reload} />
        </section>
      )}

      {/* Desktop: chart + order status; mobile keeps them below recent orders. */}
      <div className="order-7 grid items-start gap-5 lg:order-6 lg:grid-cols-[1.9fr_1fr]">
        <section className={`${panelCls} bg-[linear-gradient(180deg,var(--color-surface),var(--color-surface-2))]`}>
          <div className="flex flex-wrap items-center justify-between gap-3.5">
            <div>
              <h3 className="text-base font-extrabold leading-[1.25] text-ink">{t('အရောင်း အကျဉ်း')}</h3>
              <p className="mt-[3px] text-[13px] leading-[1.55] text-muted">
                <b className="font-bold text-ink">{formatMinor(rangeTotal, cur)}</b> · {range}
              </p>
            </div>
            <div className="flex gap-1 rounded-full border border-line bg-surface p-1 shadow-sm">
              {RANGES.map(([label]) => (
                <button key={label} type="button" onClick={() => setRange(label)}
                  aria-pressed={range === label}
                  className={`flex min-h-11 items-center rounded-full px-4 py-2 text-[12.5px] leading-[1.4] transition ${
                    range === label
                      ? 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] font-extrabold text-white shadow-[0_8px_18px_rgba(216,17,95,0.30)]'
                      : 'font-[650] text-muted hover:bg-surface-2 hover:text-primary'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <SalesChart orders={orders} days={days} />
        </section>

        <section className={panelCls}>
          <h3 className="text-base font-extrabold leading-[1.25] text-ink">{t('အော်ဒါ အခြေအနေ')}</h3>
          {statusRows.map(([st, color, count]) => (
            <div key={st} className="mt-[15px]">
              <div className="flex items-baseline justify-between gap-3 text-[13px] leading-[1.55]">
                <span className="text-muted">
                  {st === 'pending_verification' ? t('slip စစ်မယ်') : t(ORDER_STATUS_MY[st])}
                </span>
                <b className="font-bold tabular-nums text-ink">{count}</b>
              </div>
              <div className="mt-[7px] h-2.5 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full transition-all"
                  style={{
                    width: `${orders.length ? (count / orders.length) * 100 : 0}%`,
                    background: `linear-gradient(90deg, ${color}, ${color})`,
                    boxShadow: '0 3px 8px rgba(190,40,100,0.18)',
                  }} />
              </div>
            </div>
          ))}
          {lowStockItems.length > 0 && (
            <div className="mt-5">
              <AmberAlert action={(
                <Link to={`/shops/${shopId}/inventory`}
                  className="-my-3 whitespace-nowrap px-1 py-3 text-[13px] font-extrabold text-primary">
                  {t('ပြန်ဖြည့်မယ်')} →
                </Link>
              )}>
                <b className="font-extrabold">{t('လက်ကျန် နည်းတဲ့ ပစ္စည်း')}:</b>{' '}
                {lowStockItems.length === 1
                  ? `${lowStockItems[0].display_name_override || lowStockItems[0].custom_name || lowStockItems[0].central_name || ''} — ${lowStockItems[0].stockQuantity ?? 0} ${t('ခု ကျန်တယ်')}.`
                  : `${lowStockItems.length} ${t('ပစ္စည်း အရေအတွက် (items)')}`}
              </AmberAlert>
            </div>
          )}
        </section>
      </div>

      <div className="order-6 flex flex-col gap-5 lg:order-7">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-extrabold leading-[1.25] tracking-[-0.01em] text-ink">
            {t('နောက်ဆုံး အော်ဒါများ')}
          </h3>
          <Link to={`/shops/${shopId}/orders`}
            className="-my-3 inline-flex min-h-11 items-center rounded-full bg-primary-soft px-3.5 py-3 text-[13px] font-extrabold text-primary">
            {t('အားလုံး ကြည့်မယ်')} →
          </Link>
        </div>
        {orders.length === 0 ? (
          <Empty text={t('အော်ဒါ မရှိသေးပါ')} />
        ) : (
          <>
            <div className="flex flex-col gap-3 lg:hidden">
              {orders.slice(0, 3).map((o, i) => (
                <Link key={o.id} to={`/shops/${shopId}/orders/${o.id}`}
                  className="flex min-h-[76px] items-center gap-[13px] rounded-[20px] border border-line bg-surface px-4 py-3.5 shadow-[0_10px_26px_rgba(190,40,100,0.09)] transition hover:border-line-strong">
                  <InitialAvatar name={o.customer_name || o.order_number} index={i} />
                  <span className="min-w-0 flex-1">
                    <span className={`block ${rowNameCls}`}>{o.customer_name || t('ဝယ်သူ မရွေးထား')}</span>
                    <span className={`block ${rowMetaCls}`}>
                      {new Date(o.created_at).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'my-MM',
                        { hour: '2-digit', minute: '2-digit' })}
                      {o.payment_method ? ` · ${PAYMENT_LABEL[o.payment_method] ? t(PAYMENT_LABEL[o.payment_method]) : o.payment_method}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-extrabold tabular-nums text-primary">
                      {amountText(o.total_minor, o.currency_code || cur)}
                    </span>
                    <span className="mt-[5px] block">
                      <StatusChip tone={statusTone(o.status)}>{statusLabel(t, o)}</StatusChip>
                    </span>
                  </span>
                </Link>
              ))}
            </div>
            <div className="hidden overflow-hidden rounded-[24px] border border-line bg-surface shadow-[0_12px_34px_rgba(190,40,100,0.10)] lg:block">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-surface-2">
                      {[t('အော်ဒါ'), t('ဝယ်သူ'), t('ငွေပေးချေမှု'), t('အခြေအနေ')].map((h) => (
                        <th key={h} className="whitespace-nowrap px-5 pb-2.5 pt-[15px] text-left text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-faint">
                          {h}
                        </th>
                      ))}
                      <th className="whitespace-nowrap px-5 pb-2.5 pt-[15px] text-right text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-faint">
                        {t('စုစုပေါင်း')} ({cur})
                      </th>
                      <th aria-hidden="true" />
                    </tr>
                  </thead>
                  <tbody>
                    {orders.slice(0, 4).map((o) => (
                      <tr key={o.id} className="border-t border-line transition hover:bg-surface-2/70">
                        <td className="px-5 py-3.5 align-middle text-[13.5px] tabular-nums">
                          <Link to={`/shops/${shopId}/orders/${o.id}`} className="font-[650] text-ink">
                            {o.order_number}
                          </Link>
                          <span className={`block ${rowMetaCls}`}>
                            {new Date(o.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'my-MM',
                              { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 align-middle text-[13.5px] text-ink">
                          {o.customer_name || t('ဝယ်သူ မရွေးထား')}
                          {o.customer_phone && (
                            <span className={`block ${rowMetaCls}`}>{o.customer_phone}</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 align-middle text-[13.5px] text-muted">
                          {o.payment_method
                            ? (PAYMENT_LABEL[o.payment_method] ? t(PAYMENT_LABEL[o.payment_method]) : o.payment_method)
                            : '—'}
                        </td>
                        <td className="px-5 py-3.5 align-middle">
                          <StatusChip tone={statusTone(o.status)}>{statusLabel(t, o)}</StatusChip>
                        </td>
                        <td className="px-5 py-3.5 text-right align-middle text-[13.5px] font-extrabold tabular-nums text-primary">
                          {amountText(o.total_minor, o.currency_code || cur)}
                        </td>
                        <td className="py-3.5 pr-5 align-middle">
                          <IconChevronRight className="h-[18px] w-[18px] text-faint" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3.5 text-[12.5px] leading-[1.55] text-muted">
                <span>
                  {t('ပြထားတဲ့ အော်ဒါများ')} 1–{Math.min(4, orders.length)} {t('စုစုပေါင်း အော်ဒါ ထဲက')} {orderTotal} {t('အော်ဒါ ပြထားတယ်')}
                </span>
                <Link to={`/shops/${shopId}/orders`} className="font-bold text-brand">
                  {t('အားလုံး ကြည့်မယ် (အော်ဒါ)')} →
                </Link>
              </div>
            </div>
          </>
        )}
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
      <h2 className="mb-1 text-base font-extrabold leading-[1.25] text-ink">{t('Invoice များ')}</h2>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && invoices.length === 0 && <Empty text={t('Invoice မရှိသေးပါ')} />}
      <ul className="divide-y divide-line">
        {invoices.map((inv) => {
          const amountMinor = pickMinor(inv, 'amountMinor', 'amount_minor', 'totalMinor', 'total_minor');
          const currency = pick(inv, 'currencyCode', 'currency_code') || 'MMK';
          const payments = asList(inv, 'payments');
          return (
            <li key={inv.id} className="flex min-h-[72px] flex-col justify-center py-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className={`block ${rowNameCls}`}>
                    {pick(inv, 'invoiceNumber', 'invoice_number', 'number') || inv.id}
                  </span>
                  <span className={`block ${rowMetaCls}`}>
                    {fmtDate(pick(inv, 'dueAt', 'due_at', 'createdAt', 'created_at'), lang)}
                  </span>
                </span>
                <span className="text-sm font-extrabold tabular-nums text-ink">
                  {amountMinor != null ? formatMinor(amountMinor, currency) : '—'}
                </span>
                <StatusChip tone={inv.status === 'paid' ? 'green' : 'amber'}>
                  {inv.status || '—'}
                </StatusChip>
              </div>
              {payments.length > 0 && (
                <ul className="mt-2 space-y-1 pl-3 text-xs leading-[1.55] text-muted">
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
  const { shop } = useOutletContext();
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
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-[23px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink lg:text-[26px]">
          Subscription
        </h2>
        <p className="mt-[5px] text-[13px] leading-[1.55] text-muted">
          {shop?.name}{shop?.slug ? ` · ${hostOf()}/s/${shop.slug}` : ''}
        </p>
      </div>
      {sub.readOnly && (
        <AmberAlert>
          <b className="font-extrabold">{t('Read-only အခြေအနေ')}</b> ({sub.effectiveStatus}) —{' '}
          {t('ငွေပေးချေမှု အတည်ပြုပြီးမှ ပြန်ပြင်လို့ရမယ်။')}
        </AmberAlert>
      )}
      <p className={groupCapCls}>Subscription</p>
      <PlanCard
        planName={sub.subscription?.planName}
        priceLabel={sub.subscription
          ? `${formatMinor(sub.subscription.priceMinor, sub.subscription.currencyCode)} / ${t('လ')}` : null}
        statusLabel={sub.subscription ? `${t('အခြေအနေ')}: ${sub.effectiveStatus}` : null}
        usage={sub.checks?.orders_per_month
          ? { label: t('ဒီလ Order'), used: sub.checks.orders_per_month.used, limit: sub.checks.orders_per_month.limit } : null}
        renewLabel={sub.subscription
          ? `${t('သက်တမ်း ကုန်ဆုံးမည့်ရက်')} ${new Date(sub.subscription.currentPeriodEnd).toLocaleDateString()}${sub.graceEndsAt ? ` · ${t('Grace ကုန်မည့်ရက်')}: ${new Date(sub.graceEndsAt).toLocaleDateString()}` : ''}` : null}
        emptyLabel={t('Subscription မရှိပါ')}
      />
      <p className={groupCapCls}>{t('Limit အသုံးပြုမှု')}</p>
      <section className={cardCls}>
        {rows.map(([label, check], i) => (
          <div key={label} className={i > 0 ? 'mt-5' : ''}>
            <div className="flex items-baseline justify-between gap-3 text-[13.5px] leading-[1.55]">
              <span className="text-muted">{t(label)}</span>
              <span className="font-bold tabular-nums text-ink">
                {check ? `${check.used} / ${check.limit ?? t('အကန့်အသတ်မရှိ')}` : '—'}
              </span>
            </div>
            {check?.limit != null && (
              <div className="mt-2 h-[7px] overflow-hidden rounded-full bg-surface-2">
                <div
                  className={`h-full rounded-full ${check.exceeded ? 'bg-[#e0655a]' : 'bg-[linear-gradient(90deg,#f48fb8,#d8115f)]'}`}
                  style={{ width: `${Math.min(100, (check.used / check.limit) * 100)}%` }}
                />
              </div>
            )}
            {check?.limit != null && (
              <p className="mt-1.5 text-xs leading-[1.55] text-muted">
                {Math.max(0, check.limit - check.used)} {t('ကျန်ရှိတယ်')}
              </p>
            )}
          </div>
        ))}
        <p className="mt-5 border-t border-line pt-4 text-[13px] leading-[1.6] text-muted">
          {t('Plan ပြောင်းရန် ဆိုင်ပိုင်ရှင်က KBZPay/WavePay ဖြင့် ပေးချေပြီး အတည်ပြုပေးပါမည်။ Trial ၁၄ ရက် အခမဲ့ · Basic 15,000 MMK/လ · Pro 30,000 MMK/လ။')}
        </p>
      </section>
      <SubscriptionInvoices shopId={shopId} />
    </div>
  );
}
