import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { SubmitFeedback, btnCls, btnGhostCls, inputCls, useSubmit } from './ui.jsx';

/**
 * Exact stock setting: tap "Set stock", type the counted quantity
 * (e.g. 50), Save. The server computes the movement delta from the
 * locked balance, so the result is exactly what was typed.
 */
export function SetStockControl({
  shopId, variantId, current, readOnly, onSaved, label,
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(current ?? 0));
  const { busy, error, done, run } = useSubmit();

  useEffect(() => { if (!open) setValue(String(current ?? 0)); }, [current, open]);

  if (!variantId) return null;

  if (!open) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button type="button" disabled={readOnly}
          className={`${btnGhostCls} min-h-11 gap-1.5 px-3.5 text-[13px]`}
          aria-label={`${t('Stock သတ်မှတ်မယ်')}${label ? ` — ${label}` : ''}`}
          onClick={() => { setValue(String(current ?? 0)); setOpen(true); }}>
          {t('Stock သတ်မှတ်မယ်')}
        </button>
        <SubmitFeedback error={error} done={done} />
      </span>
    );
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const quantity = Number(value);
        if (value.trim() === '' || !Number.isInteger(quantity)
          || quantity < 0 || quantity > 1000000) {
          run(async () => { throw new Error(t('Stock အရေအတွက် မမှန်ပါ')); });
          return;
        }
        run(async () => {
          await api.post(`/shops/${shopId}/variants/${variantId}/stock`, { quantity });
          setOpen(false);
          onSaved?.();
        }, t('သိမ်းပြီးပြီ'));
      }}
    >
      <label className="sr-only" htmlFor={`set-stock-${variantId}`}>
        {t('Stock အရေအတွက် အတိအကျ')}
      </label>
      <input id={`set-stock-${variantId}`} className={`${inputCls} w-28 tabular-nums`}
        type="number" inputMode="numeric" min="0" max="1000000" step="1"
        required autoFocus value={value} disabled={readOnly || busy}
        placeholder="50" onChange={(e) => setValue(e.target.value)} />
      <button type="submit" className={`${btnCls} min-h-11 px-4 text-[13px]`}
        disabled={readOnly || busy}>
        {t('သိမ်းမယ်')}
      </button>
      <button type="button" className={`${btnGhostCls} min-h-11 px-3.5 text-[13px]`}
        disabled={busy} onClick={() => setOpen(false)}>
        {t('မလုပ်တော့ပါ')}
      </button>
      <SubmitFeedback error={error} done={done} />
    </form>
  );
}
