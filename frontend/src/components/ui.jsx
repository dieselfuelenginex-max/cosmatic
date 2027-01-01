import { Component, isValidElement, useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n.jsx';
import { GLOVERA_LOGO } from '../lib/logo.js';

/** GLOVERA brand mark (approved emerald logo v7, embedded WebP). */
export function BrandLogo({ size = 40, className = '' }) {
  return (
    <img src={GLOVERA_LOGO} alt="GLOVERA" width={size} height={size}
      className={`shrink-0 rounded-[28%] object-cover ${className}`}
      style={{ width: size, height: size }} />
  );
}

/** Logo + GLOVERA wordmark used in headers/sidebar. */
export function BrandWordmark({ logoSize = 40, className = '' }) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <BrandLogo size={logoSize} />
      <span className="block leading-[1.1]">
        <span className="block text-[17px] font-semibold tracking-[0.04em] text-ink">GLOVERA</span>
        <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.24em] text-faint">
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
      <div className="h-24 animate-pulse rounded-card bg-surface-2" />
      <div className="h-16 animate-pulse rounded-card bg-surface-2/70" />
      <div className="h-16 animate-pulse rounded-card bg-surface-2/50" />
      <p className="pt-1 text-center text-sm text-muted">{t('ခဏစောင့်ပါ…')}</p>
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  const { t } = useI18n();
  return (
    <div className="rounded-card border border-danger-soft bg-danger-soft/50 p-5 text-sm text-danger">
      <p>{error?.message || t('အမှားဖြစ်သွားတယ်')}</p>
      {onRetry && (
        <button onClick={onRetry} className={`${btnGhostCls} mt-3`}>
          {t('ပြန်ကြိုးစားမယ်')}
        </button>
      )}
    </div>
  );
}

export function PermissionBox({ text }) {
  const { t } = useI18n();
  return (
    <div className="rounded-card border border-warning-soft bg-warning-soft/50 p-5 text-sm text-warning" role="alert">
      <p className="font-medium">{t('ခွင့်ပြုချက် မရှိပါ')}</p>
      {text && <p className="mt-1">{text}</p>}
    </div>
  );
}

export function Empty({ text, action }) {
  return (
    <div className="rounded-card border-[1.5px] border-dashed border-line-strong bg-surface px-5 py-8 text-center">
      <span className="icon-circle mx-auto h-14 w-14" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/></svg>
      </span>
      <p className="mt-3 text-sm leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/* KB shared controls (audit §5): flat emerald primary, neutral
   secondary, 12px-radius inputs/buttons, flat hairline cards.
   Height stays 44px (h-11, compact decision) and input text stays
   text-base (no mobile auto-zoom); textarea.input-control keeps
   the card radius in index.css. */
export const inputCls =
  'input-control min-h-[48px] w-full border-[1.5px] border-line-strong bg-surface px-4 text-base text-ink placeholder:text-muted disabled:bg-surface-2 disabled:text-muted';
export const labelCls = 'mb-2 block text-[13px] font-semibold text-ink';
export const btnCls =
  'bg-primary text-on-primary hover:bg-primary-hover inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-4 text-sm font-bold leading-[1.35] transition active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted';
export const btnGhostCls =
  'inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border-[1.5px] border-line-strong bg-surface px-4 text-sm font-bold leading-[1.35] text-ink transition hover:bg-surface-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:text-muted';
export const cardCls = 'surface-card min-w-0 p-4 sm:p-5';
/** Grouped settings/list rows inside one flat card. */
export const groupCls = 'surface-card overflow-hidden px-4 py-1 sm:px-5';
export const iconCircleCls = 'icon-circle h-11 w-11';

export function Field({ label, hint, error, children }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      {children}
      {hint && !error && <span className="mt-1.5 block text-meta text-muted">{hint}</span>}
      {error && <span role="alert" className="mt-1.5 block text-sm text-danger">{error}</span>}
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
      {error && <p role="alert" className="rounded-card bg-danger-soft px-4 py-2.5 text-sm text-danger">{error.message}</p>}
      {done && <p role="status" className="rounded-card bg-success-soft px-4 py-2.5 text-sm text-success">{done}</p>}
    </>
  );
}

/** Design-system helpers (Figma: GLOVERA — Shop Management Dashboard). */
export const eyebrowCls = 'text-eyebrow font-semibold uppercase tracking-[0.12em] text-gold';
export const pageTitleCls = 'text-[23px] font-bold leading-snug tracking-tight text-ink sm:text-[28px]';
export const sectionTitleCls = 'text-[17px] font-semibold tracking-tight text-ink';
export const chipCls =
  'inline-flex max-w-full items-center gap-1.5 truncate whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold leading-[1.35]';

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

/** Section header: plain icon + title (+ optional action), no decorative circle. */
export function SectionHeader({ icon, title, subtitle, action }) {
  const Icon = typeof icon === 'function' ? icon : null;
  return (
    <div className="mb-4 flex items-center gap-3">
      {icon && (
        <span className="shrink-0 text-primary" aria-hidden="true">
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
    <div className="surface-card flex h-full min-w-0 flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-xs font-semibold uppercase tracking-[0.08em] text-faint">{label}</p>
        {icon && (
          <span className="shrink-0 text-faint" aria-hidden="true">
            {Icon ? <Icon className="h-4 w-4" /> : isValidElement(icon) ? icon : null}
          </span>
        )}
      </div>
      <p className="mt-auto truncate pt-2 text-[22px] font-bold leading-tight tracking-tight tabular-nums text-ink sm:text-[26px]">{value}</p>
      {sub && <p className="mt-1 truncate text-meta text-muted">{sub}</p>}
    </div>
  );
}


/** Summary panel: flat deep-emerald hero, hero number + divided
 *  stats (audit §5.11). The one hero per screen. */
export function SummaryPanel({ eyebrow, heroLabel, heroValue, heroSub, stats = [], alert }) {
  return (
    <section className="rounded-card bg-hero p-5 text-on-hero sm:p-5">
      {eyebrow && <p className="text-eyebrow font-semibold uppercase tracking-[0.08em] text-hero-accent">{eyebrow}</p>}
      <p className="mt-3 text-meta text-on-hero-muted">{heroLabel}</p>
      <p className="mt-2 text-[30px] font-bold leading-[1.2] tracking-tight tabular-nums sm:text-[36px]">{heroValue}</p>
      {heroSub && <p className="mt-1 text-sm text-on-hero-muted">{heroSub}</p>}
      {stats.length > 0 && (
        <div className="mt-5 grid grid-cols-3 divide-x divide-on-hero/20 border-t border-on-hero/20 pt-4">
          {stats.map((st) => (
            <div key={st.label} className="min-w-0 px-3 first:pl-0">
              <p className="truncate text-[17px] font-bold leading-snug tabular-nums">{st.value}</p>
              <p className="mt-0.5 truncate text-[11.5px] leading-[1.35] text-on-hero-muted">{st.label}</p>
              {st.sub && <p className="truncate text-meta text-on-hero-muted">{st.sub}</p>}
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
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xl font-bold text-primary" aria-hidden="true">{initial}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold leading-snug text-ink">{name || email}</p>
          {email && name && <p className="truncate text-sm text-muted">{email}</p>}
          {phone && <p className="truncate text-sm text-muted">{phone}</p>}
          <p className="mt-2 flex flex-wrap gap-1.5">
            {roleLabel && <span className={`${chipCls} bg-primary-soft text-primary`}>★ {roleLabel}</span>}
            {planLabel && <span className={`${chipCls} bg-success-soft text-success`}>{planLabel}</span>}
          </p>
        </div>
      </div>
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </section>
  );
}

/** Growth/plan card — flat surface card, gold eyebrow, usage bar. */
export function PlanCard({ planName, priceLabel, statusLabel, usage, renewLabel, action, emptyLabel }) {
  return (
    <section className="surface-card p-5">
      <p className="text-eyebrow font-semibold uppercase tracking-[0.14em] text-gold">Growth plan</p>
      {planName && <p className="mt-1 text-[22px] font-bold leading-[1.25] text-ink">{planName}</p>}
      {planName ? (
        <>
          <p className="mt-1 text-[15px] font-bold tabular-nums text-ink">{priceLabel}</p>
          {statusLabel && <p className="mt-1 text-sm text-muted">{statusLabel}</p>}
          {usage && (
            <div className="mt-4">
              <div className="flex justify-between text-meta text-muted">
                <span>{usage.label}</span><span>{usage.used} / {usage.limit ?? '∞'}</span>
              </div>
              {usage.limit != null && (
                <div className="mt-2 h-2 rounded-full bg-surface-2">
                  <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, (usage.used / Math.max(usage.limit,1)) * 100)}%` }} />
                </div>
              )}
            </div>
          )}
          {renewLabel && <p className="mt-3 text-meta text-faint">{renewLabel}</p>}
        </>
      ) : <p className="mt-2 text-sm text-muted">{emptyLabel}</p>}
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
      <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface px-5 pt-3 shadow-float pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-card" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-4 h-[5px] w-11 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-lg font-semibold leading-snug text-ink">{title}</h3>
          <button type="button" onClick={onClose} aria-label={t('ပိတ်မယ်')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted hover:bg-primary-soft">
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
          className="bg-primary text-on-primary hover:bg-primary-hover mt-4 inline-flex h-11 min-h-11 items-center rounded-control px-5 text-sm font-bold"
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
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-[1.35] ${BADGE_TONES[tone] || BADGE_TONES.neutral}`}>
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
        className="w-full max-w-md rounded-card bg-surface p-5 shadow-float" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-bold text-ink">{title}</h3>
        {body && <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={onCancel} disabled={busy} className={btnGhostCls}>
            {cancelLabel || t('မလုပ်တော့ဘူး')}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy}
            className={danger
              ? 'inline-flex h-11 min-h-11 items-center justify-center rounded-control bg-danger px-4 text-sm font-bold text-on-danger disabled:opacity-40'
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
