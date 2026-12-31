import { Component, isValidElement, useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n.jsx';
import { GLOVERA_LOGO } from '../lib/logo.js';

/** GLOVERA brand mark (approved emerald logo v7, embedded WebP). */
export function BrandLogo({ size = 40, className = '' }) {
  return (
    <img src={GLOVERA_LOGO} alt="GLOVERA" width={size} height={size}
      className={`shrink-0 rounded-[22%] object-cover ${className}`}
      style={{ width: size, height: size }} />
  );
}

/** Logo + GLOVERA wordmark used in headers/sidebar. */
export function BrandWordmark({ logoSize = 40, className = '' }) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <BrandLogo size={logoSize} />
      <span className="block leading-[1.1]">
        <span className="block text-[17px] font-extrabold tracking-[0.07em] text-primary">GLOVERA</span>
        <span className="mt-0.5 block text-[8.5px] font-bold uppercase tracking-[0.24em] text-faint">
          Shop Management
        </span>
      </span>
    </span>
  );
}

export function useLoad(loader, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loader();
      setState({ loading: false, data, error: null });
    } catch (err) {
      setState({ loading: false, data: null, error: err });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

export function Loading() {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('ခဏစောင့်ပါ…')} className="space-y-3 py-4">
      <div className="h-24 animate-pulse rounded-card bg-line/50" />
      <div className="h-16 animate-pulse rounded-card bg-line/40" />
      <div className="h-16 animate-pulse rounded-card bg-line/30" />
      <p className="pt-1 text-center text-sm text-muted">{t('ခဏစောင့်ပါ…')}</p>
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  const { t } = useI18n();
  return (
    <div className="rounded-card border border-danger-soft bg-danger-soft/50 p-4 text-sm text-danger">
      <p>{error?.message || t('အမှားဖြစ်သွားတယ်')}</p>
      {onRetry && (
        <button onClick={onRetry}
          className="mt-2 inline-flex h-11 items-center rounded-control bg-primary px-4 text-sm font-medium text-on-primary">
          {t('ပြန်ကြိုးစားမယ်')}
        </button>
      )}
    </div>
  );
}

export function PermissionBox({ text }) {
  const { t } = useI18n();
  return (
    <div className="rounded-card border border-warning-soft bg-warning-soft/50 p-4 text-sm text-warning" role="alert">
      <p className="font-medium">{t('ခွင့်ပြုချက် မရှိပါ')}</p>
      {text && <p className="mt-1">{text}</p>}
    </div>
  );
}

export function Empty({ text, action }) {
  return (
    <div className="rounded-card border border-line bg-surface px-4 py-6 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-brand" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/></svg>
      </span>
      <p className="mt-3 text-sm leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export const inputCls =
  'min-h-[48px] w-full rounded-control border-[1.5px] border-line-strong bg-surface px-3.5 text-base text-ink placeholder:text-muted focus:border-brand disabled:bg-background';
export const labelCls = 'mb-2 block text-[13px] font-bold text-ink';
export const btnCls =
  'inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control bg-primary px-4 text-sm font-bold leading-[1.35] text-on-primary transition-colors hover:bg-brand active:bg-brand disabled:cursor-not-allowed disabled:opacity-40';
export const btnGhostCls =
  'inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-line-strong bg-surface px-4 text-sm font-bold leading-[1.35] text-primary transition-colors hover:bg-background disabled:cursor-not-allowed disabled:opacity-40';
export const cardCls = 'min-w-0 rounded-card border border-line bg-surface p-4 sm:p-5';

export function Field({ label, children }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      {children}
    </label>
  );
}

/** Submit helper: runs fn, surfaces error, disables while busy. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  async function run(fn, doneText) {
    setBusy(true); setError(null); setDone(null);
    try {
      const result = await fn();
      if (doneText) setDone(doneText);
      return result;
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, done, run, setError };
}

export function SubmitFeedback({ error, done }) {
  return (
    <>
      {error && <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error.message}</p>}
      {done && <p role="status" className="rounded-control bg-success-soft px-3 py-2 text-sm text-success">{done}</p>}
    </>
  );
}

/** Design-system helpers (Figma: GLOVERA — Shop Management Dashboard). */
export const eyebrowCls = 'text-eyebrow font-medium uppercase tracking-[0.08em] text-muted';
export const pageTitleCls = 'text-[21px] font-semibold leading-snug tracking-tight text-ink sm:text-[28px]';
export const sectionTitleCls = 'text-[17px] font-semibold text-ink';
export const chipCls =
  'inline-flex max-w-full items-center gap-1.5 truncate whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-bold leading-[1.35]';

export function PageHeader({ title, subtitle, action }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h2 className={`${pageTitleCls} break-words`}>{title}</h2>
        {subtitle && <p className="mt-1 break-words text-sm text-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** One KPI grid rule everywhere (audit U6): 2-col mobile, 4-col lg.
 *  cols=3 keeps Orders/Finance 2+1 full-width last card on mobile. */
export function KpiGrid({ cols = 4, children }) {
  const cls = cols === 3
    ? 'grid grid-cols-2 items-stretch gap-3 [&>*:last-child]:col-span-2 min-[560px]:grid-cols-3 min-[560px]:[&>*:last-child]:col-span-1'
    : 'grid grid-cols-2 items-stretch gap-3 lg:grid-cols-4';
  return <div className={cls}>{children}</div>;
}

export function KpiCard({ label, value, sub, icon }) {
  // Callers pass either an icon component (icon={IconBox}) or an
  // element (icon={<IconBox />}); support both — rendering an element
  // as a component type crashes the whole page (blank screen).
  const Icon = typeof icon === 'function' ? icon : null;
  return (
    <div className="flex h-full min-w-0 flex-col rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className={`${eyebrowCls} min-w-0 break-words`}>{label}</p>
        {icon && (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
            {Icon ? <Icon className="h-4 w-4" /> : isValidElement(icon) ? icon : null}
          </span>
        )}
      </div>
      <p className="mt-auto truncate pt-2 text-[22px] font-semibold leading-tight text-ink sm:text-[26px]">{value}</p>
      {sub && <p className="mt-1 truncate text-meta text-muted">{sub}</p>}
    </div>
  );
}


/** v3 summary panel: one panel, hero number + divided stats.
 *  Replaces generic KPI icon cards on the dashboard. */
export function SummaryPanel({ eyebrow, heroLabel, heroValue, heroSub, stats = [], alert }) {
  return (
    <section className="relative overflow-hidden rounded-[20px] bg-gradient-to-br from-[#1f382e] to-[#14261e] p-4 text-[#eef4e6] sm:p-[22px]">
      {eyebrow && <p className="text-eyebrow font-semibold uppercase tracking-[0.08em] text-lime">{eyebrow}</p>}
      <p className="mt-3 text-meta text-white/80">{heroLabel}</p>
      <p className="mt-[7px] text-[30px] font-extrabold leading-[1.2] tracking-tight tabular-nums sm:text-[36px]">{heroValue}</p>
      {heroSub && <p className="mt-1 text-sm text-white/80">{heroSub}</p>}
      {stats.length > 0 && (
        <div className="mt-5 grid grid-cols-3 divide-x divide-white/20 border-t border-white/20 pt-4">
          {stats.map((st) => (
            <div key={st.label} className="min-w-0 px-3 first:pl-0">
              <p className="truncate text-[17px] font-extrabold leading-snug tabular-nums">{st.value}</p>
              <p className="mt-0.5 truncate text-[11.5px] leading-[1.35] text-[#bcd2b0]">{st.label}</p>
              {st.sub && <p className="truncate text-meta text-white/70">{st.sub}</p>}
            </div>
          ))}
        </div>
      )}
      {alert}
    </section>
  );
}

/** v3 profile component — one component, header/settings/sheet. */
export function ProfileCard({ name, email, phone, roleLabel, planLabel, action }) {
  const initial = (name || email || 'C').trim().charAt(0).toUpperCase();
  return (
    <section className={cardCls}>
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 shrink-0 ring-4 ring-primary-soft items-center justify-center rounded-full bg-lime text-xl font-bold text-primary-deep" aria-hidden="true">{initial}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold leading-snug text-ink">{name || email}</p>
          {email && name && <p className="truncate text-sm text-muted">{email}</p>}
          {phone && <p className="truncate text-sm text-muted">{phone}</p>}
          <p className="mt-2 flex flex-wrap gap-1.5">
            {roleLabel && <span className={`${chipCls} bg-tint text-primary`}>★ {roleLabel}</span>}
            {planLabel && <span className={`${chipCls} bg-success-soft text-success`}>{planLabel}</span>}
          </p>
        </div>
      </div>
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </section>
  );
}

/** v3 Growth/plan card — dark green, usage bar, manage action. */
export function PlanCard({ planName, priceLabel, statusLabel, usage, renewLabel, action, emptyLabel }) {
  return (
    <section className="relative overflow-hidden rounded-[20px] bg-gradient-to-br from-[#1f382e] to-[#14261e] p-5 text-[#eef4e6]">
      <p className="text-eyebrow font-extrabold uppercase tracking-[0.14em] text-lime">Growth plan</p>
      {planName && <p className="mt-1 text-[22px] font-extrabold leading-[1.25]">{planName}</p>}
      {planName ? (
        <>
          <p className="mt-1 text-[15px] font-bold tabular-nums text-[#cfe0c4]">{priceLabel}</p>
          {statusLabel && <p className="mt-1 text-sm text-white/80">{statusLabel}</p>}
          {usage && (
            <div className="mt-4">
              <div className="flex justify-between text-meta text-white/80">
                <span>{usage.label}</span><span>{usage.used} / {usage.limit ?? '∞'}</span>
              </div>
              {usage.limit != null && (
                <div className="mt-2 h-2 rounded-full bg-white/20">
                  <div className="h-2 rounded-full bg-lime" style={{ width: `${Math.min(100, (usage.used / Math.max(usage.limit,1)) * 100)}%` }} />
                </div>
              )}
            </div>
          )}
          {renewLabel && <p className="mt-3 text-meta text-white/70">{renewLabel}</p>}
        </>
      ) : <p className="mt-2 text-sm text-white/80">{emptyLabel}</p>}
      {action && <div className="mt-4">{action}</div>}
    </section>
  );
}

/** v3 mobile bottom sheet: row tap -> detail sheet (full-screen
 *  section on larger screens as centered dialog). */
export function BottomSheet({ open, title, onClose, children }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[26px] bg-surface px-5 pb-[26px] pt-3 shadow-2xl pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-card" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-4 h-[5px] w-11 rounded-full bg-line sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-lg font-semibold leading-snug text-ink">{title}</h3>
          <button type="button" onClick={onClose} aria-label={t('ပိတ်မယ်')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-background">
            <span aria-hidden="true" className="text-xl leading-none">×</span>
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

/** Last-resort boundary: a page crash shows a message, never a blank app. */
export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.error('Page crash:', err); }
  render() {
    if (!this.state.failed) return this.props.children;
    let en = false;
    try { en = localStorage.getItem('cosmatic-lang') === 'en'; } catch { /* ignore */ }
    return (
      <div className="mx-auto max-w-sm px-4 py-16 text-center">
        <p className="text-lg font-semibold text-ink">
          {en ? 'Something went wrong' : 'အမှားတစ်ခု ဖြစ်သွားတယ်'}
        </p>
        <p className="mt-2 text-sm text-muted">
          {en ? 'Please reload the page.' : 'Page ကို ပြန် load လုပ်ပေးပါ။'}
        </p>
        <button
          className="mt-4 inline-flex h-11 items-center rounded-control bg-primary px-4 text-sm font-medium text-on-primary"
          onClick={() => window.location.reload()}
        >
          {en ? 'Reload' : 'ပြန် load မယ်'}
        </button>
      </div>
    );
  }
}
