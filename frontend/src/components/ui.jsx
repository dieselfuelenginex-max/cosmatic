import { useCallback, useEffect, useState } from 'react';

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
  return <p className="py-8 text-center text-muted">ခဏစောင့်ပါ…</p>;
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="rounded-card border border-danger-soft bg-danger-soft/50 p-4 text-sm text-danger">
      <p>{error?.message || 'အမှားဖြစ်သွားတယ်'}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-2 rounded-control bg-primary px-3 py-1 text-white">
          ပြန်ကြိုးစားမယ်
        </button>
      )}
    </div>
  );
}

export function Empty({ text }) {
  return <p className="py-8 text-center text-muted">{text}</p>;
}

export const inputCls =
  'h-11 w-full rounded-control border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none disabled:bg-background';
export const labelCls = 'mb-1 block text-[13px] font-medium text-ink';
export const btnCls =
  'inline-flex h-10 min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-control bg-primary px-4 text-sm font-medium text-white active:bg-brand disabled:cursor-not-allowed disabled:opacity-40';
export const btnGhostCls =
  'inline-flex h-10 min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-control border border-line bg-surface px-4 text-sm font-medium text-ink disabled:cursor-not-allowed disabled:opacity-40';
export const cardCls = 'rounded-card border border-line bg-surface p-4';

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
export const eyebrowCls = 'text-[11px] font-medium uppercase tracking-wide text-muted';
export const pageTitleCls = 'text-[28px] font-semibold leading-tight text-ink';
export const sectionTitleCls = 'text-[17px] font-semibold text-ink';
export const chipCls =
  'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium';

export function PageHeader({ title, subtitle, action }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className={pageTitleCls}>{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function KpiCard({ label, value, sub }) {
  return (
    <div className={cardCls}>
      <p className={eyebrowCls}>{label}</p>
      <p className="mt-1.5 truncate text-2xl font-semibold text-ink">{value}</p>
      {sub && <p className="mt-1 text-[13px] text-muted">{sub}</p>}
    </div>
  );
}
