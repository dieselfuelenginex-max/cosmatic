import { Component, isValidElement, useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n.jsx';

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
  return <p className="py-8 text-center text-muted">{t('ခဏစောင့်ပါ…')}</p>;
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

export function Empty({ text }) {
  return <p className="py-8 text-center text-muted">{text}</p>;
}

export const inputCls =
  'h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-ink placeholder:text-muted focus:border-brand disabled:bg-background';
export const labelCls = 'mb-1 block text-meta font-medium text-ink';
export const btnCls =
  'inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control bg-primary px-4 text-sm font-medium text-on-primary transition-colors hover:bg-brand active:bg-brand disabled:cursor-not-allowed disabled:opacity-40';
export const btnGhostCls =
  'inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-background disabled:cursor-not-allowed disabled:opacity-40';
export const cardCls = 'min-w-0 rounded-card border border-line bg-surface p-4';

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
      {error && <p className="text-sm text-danger">{error.message}</p>}
      {done && <p className="text-sm text-success">{done}</p>}
    </>
  );
}

/** Design-system helpers (Figma: COSMATIC — Shop Management Dashboard). */
export const eyebrowCls = 'text-eyebrow font-medium uppercase tracking-[0.08em] text-muted';
export const pageTitleCls = 'text-2xl font-semibold leading-tight tracking-tight text-ink sm:text-[28px]';
export const sectionTitleCls = 'text-[17px] font-semibold text-ink';
export const chipCls =
  'inline-flex max-w-full items-center truncate whitespace-nowrap rounded-full px-2.5 py-0.5 text-eyebrow font-medium';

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
