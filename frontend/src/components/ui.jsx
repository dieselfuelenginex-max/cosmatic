import { Component, isValidElement, useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n.jsx';
import { GLOVERA_LOGO } from '../lib/logo.js';

/** GLOVERA brand mark (approved emerald logo v7, embedded WebP). */
export function BrandLogo({ size = 40, className = '' }) {
  return (
    <img src={GLOVERA_LOGO} alt="GLOVERA" width={size} height={size}
      className={`shrink-0 rounded-[28%] object-cover shadow-pink ring-2 ring-primary-soft ${className}`}
      style={{ width: size, height: size }} />
  );
}

/** Logo + GLOVERA wordmark used in headers/sidebar. */
export function BrandWordmark({ logoSize = 40, className = '' }) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <BrandLogo size={logoSize} />
      <span className="block leading-[1.1]">
        <span className="block bg-gradient-to-r from-primary to-brand bg-clip-text text-[17px] font-extrabold tracking-[0.07em] text-transparent">GLOVERA</span>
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
      <div className="h-24 animate-pulse rounded-3xl bg-line/50 shadow-soft" />
      <div className="h-16 animate-pulse rounded-3xl bg-line/40 shadow-soft" />
      <div className="h-16 animate-pulse rounded-3xl bg-line/30 shadow-soft" />
      <p className="pt-1 text-center text-sm text-muted">{t('ခဏစောင့်ပါ…')}</p>
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  const { t } = useI18n();
  return (
    <div className="rounded-3xl border border-danger-soft bg-danger-soft/50 p-5 text-sm text-danger shadow-soft">
      <p>{error?.message || t('အမှားဖြစ်သွားတယ်')}</p>
      {onRetry && (
        <button onClick={onRetry}
          className="btn-gradient mt-3 inline-flex h-11 min-h-11 items-center rounded-full px-5 text-sm font-bold">
          {t('ပြန်ကြိုးစားမယ်')}
        </button>
      )}
    </div>
  );
}

export function PermissionBox({ text }) {
  const { t } = useI18n();
  return (
    <div className="rounded-3xl border border-warning-soft bg-warning-soft/50 p-5 text-sm text-warning shadow-soft" role="alert">
      <p className="font-medium">{t('ခွင့်ပြုချက် မရှိပါ')}</p>
      {text && <p className="mt-1">{text}</p>}
    </div>
  );
}

export function Empty({ text, action }) {
  return (
    <div className="rounded-3xl border-[1.5px] border-dashed border-line-strong bg-surface px-5 py-8 text-center shadow-soft">
      <span className="icon-circle mx-auto h-14 w-14 ring-4 ring-primary-soft/60" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/></svg>
      </span>
      <p className="mt-3 text-sm leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/* Premium shared controls: pill inputs, pill gradient primary,
   pill ghost, rounded-3xl soft-shadow cards. Height stays 44px+
   (h-11) and input text stays text-base (no mobile auto-zoom);
   textarea.input-pill is squared off in index.css. */
export const inputCls =
  'input-pill min-h-[48px] w-full border-[1.5px] border-line bg-surface px-5 text-base text-ink shadow-soft placeholder:text-muted disabled:bg-background disabled:shadow-none';
export const labelCls = 'mb-2 block pl-2 text-[13px] font-bold text-ink';
export const btnCls =
  'btn-gradient inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-bold leading-[1.35] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40';
export const btnGhostCls =
  'inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] border-line-strong bg-surface px-4 text-sm font-bold leading-[1.35] text-primary shadow-soft transition hover:bg-primary-soft active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none';
export const cardCls = 'premium-card min-w-0 p-4 sm:p-5';
/** Grouped settings/list rows inside one premium card. */
export const groupCls = 'premium-card overflow-hidden px-4 py-1 sm:px-5';
export const iconCircleCls = 'icon-circle h-11 w-11';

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
      {error && <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-2.5 text-sm text-danger">{error.message}</p>}
      {done && <p role="status" className="rounded-2xl bg-success-soft px-4 py-2.5 text-sm text-success">{done}</p>}
    </>
  );
}

/** Design-system helpers (Figma: GLOVERA — Shop Management Dashboard). */
export const eyebrowCls = 'text-eyebrow font-extrabold uppercase tracking-[0.12em] text-brand';
export const pageTitleCls = 'text-[23px] font-extrabold leading-snug tracking-tight text-ink sm:text-[28px]';
export const sectionTitleCls = 'text-[17px] font-extrabold tracking-tight text-ink';
export const chipCls =
  'inline-flex max-w-full items-center gap-1.5 truncate whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-bold leading-[1.35]';

export function PageHeader({ title, subtitle, action }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <span className="section-bar mb-2.5" aria-hidden="true" />
        <h2 className={`${pageTitleCls} break-words`}>{title}</h2>
        {subtitle && <p className="mt-1 break-words text-sm text-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Premium section header: icon circle + title (+ optional action). */
export function SectionHeader({ icon, title, subtitle, action }) {
  const Icon = typeof icon === 'function' ? icon : null;
  return (
    <div className="mb-4 flex items-center gap-3">
      {icon && (
        <span className="icon-circle h-11 w-11 ring-4 ring-primary-soft/60">
          {Icon ? <Icon className="h-5 w-5" /> : isValidElement(icon) ? icon : null}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h3 className={`${sectionTitleCls} break-words`}>{title}</h3>
        {subtitle && <p className="mt-0.5 break-words text-sm text-muted">{subtitle}</p>}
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
    <div className="premium-card flex h-full min-w-0 flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className={`${eyebrowCls} min-w-0 break-words`}>{label}</p>
        {icon && (
          <span className="icon-circle h-10 w-10 ring-4 ring-primary-soft/60">
            {Icon ? <Icon className="h-4 w-4" /> : isValidElement(icon) ? icon : null}
          </span>
        )}
      </div>
      <p className="mt-auto truncate pt-2 text-[22px] font-extrabold leading-tight tracking-tight text-ink sm:text-[26px]">{value}</p>
      {sub && <p className="mt-1 truncate text-meta text-muted">{sub}</p>}
    </div>
  );
}


/** v3 summary panel: one panel, hero number + divided stats.
 *  Replaces generic KPI icon cards on the dashboard. */
export function SummaryPanel({ eyebrow, heroLabel, heroValue, heroSub, stats = [], alert }) {
  return (
    <section className="panel-gradient relative overflow-hidden rounded-3xl p-5 text-[#fff0f5] shadow-pink sm:p-[22px]">
      <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-white/15" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-16 right-16 h-32 w-32 rounded-full bg-white/10" />
      {eyebrow && <p className="text-eyebrow font-semibold uppercase tracking-[0.08em] text-lime">{eyebrow}</p>}
      <p className="mt-3 text-meta text-white/80">{heroLabel}</p>
      <p className="mt-[7px] text-[30px] font-extrabold leading-[1.2] tracking-tight tabular-nums sm:text-[36px]">{heroValue}</p>
      {heroSub && <p className="mt-1 text-sm text-white/80">{heroSub}</p>}
      {stats.length > 0 && (
        <div className="mt-5 grid grid-cols-3 divide-x divide-white/20 border-t border-white/20 pt-4">
          {stats.map((st) => (
            <div key={st.label} className="min-w-0 px-3 first:pl-0">
              <p className="truncate text-[17px] font-extrabold leading-snug tabular-nums">{st.value}</p>
              <p className="mt-0.5 truncate text-[11.5px] leading-[1.35] text-[#ffd9e7]">{st.label}</p>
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
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-lime to-primary-soft text-xl font-extrabold text-primary-deep ring-4 ring-primary-soft" aria-hidden="true">{initial}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-extrabold leading-snug text-ink">{name || email}</p>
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
    <section className="panel-gradient relative overflow-hidden rounded-3xl p-5 text-[#fff0f5] shadow-pink">
      <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-white/15" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-16 right-16 h-32 w-32 rounded-full bg-white/10" />
      <p className="text-eyebrow font-extrabold uppercase tracking-[0.14em] text-lime">Growth plan</p>
      {planName && <p className="mt-1 text-[22px] font-extrabold leading-[1.25]">{planName}</p>}
      {planName ? (
        <>
          <p className="mt-1 text-[15px] font-bold tabular-nums text-[#ffc2d8]">{priceLabel}</p>
          {statusLabel && <p className="mt-1 text-sm text-white/80">{statusLabel}</p>}
          {usage && (
            <div className="mt-4">
              <div className="flex justify-between text-meta text-white/80">
                <span>{usage.label}</span><span>{usage.used} / {usage.limit ?? '∞'}</span>
              </div>
              {usage.limit != null && (
                <div className="mt-2 h-2 rounded-full bg-white/20">
                  <div className="h-2 rounded-full bg-gradient-to-r from-lime to-white" style={{ width: `${Math.min(100, (usage.used / Math.max(usage.limit,1)) * 100)}%` }} />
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
      <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[32px] bg-surface px-5 pb-[26px] pt-3 shadow-2xl pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-4 h-[5px] w-11 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-lg font-semibold leading-snug text-ink">{title}</h3>
          <button type="button" onClick={onClose} aria-label={t('ပိတ်မယ်')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted shadow-soft hover:bg-primary-soft">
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
          className="btn-gradient mt-4 inline-flex h-11 min-h-11 items-center rounded-full px-5 text-sm font-bold"
          onClick={() => window.location.reload()}
        >
          {en ? 'Reload' : 'ပြန် load မယ်'}
        </button>
      </div>
    );
  }
}

/* Mobile-first redesign 2027-01-01: reusable primitives so pages
   stop duplicating badge/search/confirm markup. */
const BADGE_TONES = {
  success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger', info: 'bg-info-soft text-info',
  neutral: 'bg-surface-2 text-muted', brand: 'bg-primary-soft text-primary',
};
export function StatusBadge({ tone = 'neutral', children }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold leading-[1.35] ${BADGE_TONES[tone] || BADGE_TONES.neutral}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">{children}</span>
    </span>
  );
}
export function SearchInput({ value, onChange, placeholder, label }) {
  return (
    <label className="relative block min-w-0">
      <span className="sr-only">{label || placeholder}</span>
      <svg aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-faint" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input type="search" value={value} onChange={onChange} placeholder={placeholder}
        className={`${inputCls} pl-11`} />
    </label>
  );
}
export function ConfirmDialog({ open, title, body, confirmLabel, cancelLabel, danger = false, busy = false, onConfirm, onCancel }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onCancel?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:items-center" role="presentation" onClick={onCancel}>
      <div role="alertdialog" aria-modal="true" aria-label={title}
        className="w-full max-w-md rounded-[24px] bg-surface p-5 shadow-soft" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-extrabold text-ink">{title}</h3>
        {body && <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={onCancel} disabled={busy} className={btnGhostCls}>
            {cancelLabel || t('မလုပ်တော့ဘူး')}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy}
            className={danger
              ? 'inline-flex h-11 min-h-11 items-center justify-center rounded-full bg-danger px-4 text-sm font-bold text-white disabled:opacity-40'
              : btnCls}>
            {confirmLabel || t('အတည်ပြုမယ်')}
          </button>
        </div>
      </div>
    </div>
  );
}
export const MetricCard = KpiCard;
export const LoadingState = Loading;
export const EmptyState = Empty;
export const ErrorState = ErrorBox;
