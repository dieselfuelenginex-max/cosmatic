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
  return <p className="py-8 text-center text-slate-500">ခဏစောင့်ပါ…</p>;
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p>{error?.message || 'အမှားဖြစ်သွားတယ်'}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-2 rounded bg-red-600 px-3 py-1 text-white">
          ပြန်ကြိုးစားမယ်
        </button>
      )}
    </div>
  );
}

export function Empty({ text }) {
  return <p className="py-8 text-center text-slate-500">{text}</p>;
}

export const inputCls =
  'w-full rounded-control border border-line bg-surface px-3 py-2.5 text-base focus:border-primary focus:outline-none disabled:bg-slate-100';
export const labelCls = 'mb-1 block text-sm font-medium text-slate-700';
export const btnCls =
  'min-h-11 shrink-0 whitespace-nowrap rounded-control bg-primary px-4 py-2.5 font-medium text-white shadow-sm shadow-pink-200 active:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-40';
export const btnGhostCls =
  'min-h-11 shrink-0 whitespace-nowrap rounded-control border border-line bg-surface px-4 py-2.5 font-medium text-ink disabled:cursor-not-allowed disabled:opacity-40';
export const cardCls = 'rounded-card border border-line bg-surface p-4 shadow-sm shadow-rose-100/60';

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
      {error && <p className="text-sm text-red-700">{error.message}</p>}
      {done && <p className="text-sm text-green-700">{done}</p>}
    </>
  );
}
