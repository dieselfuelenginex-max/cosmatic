import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatMinor, parseMajorToMinor } from '../lib/money.js';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, SectionHeader, btnCls, btnGhostCls,
  cardCls, inputCls, useLoad, useSubmit,
} from '../components/ui.jsx';

export default function Promotions() {
  const { shopId } = useParams();
  const { t } = useI18n();
  const { data, error, loading, reload } = useLoad(
    () => api.get(`/shops/${shopId}/promo-codes`), [shopId]);
  const alerts = useLoad(() => api.get(`/shops/${shopId}/expiry-alerts`), [shopId]);
  const [form, setForm] = useState({ code: '', kind: 'percent', value: '', usageLimit: '' });
  const { busy, error: submitError, run } = useSubmit();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function create(e) {
    e.preventDefault();
    run(async () => {
      const body = form.kind === 'percent'
        ? { code: form.code, kind: 'percent', percent: Number(form.value) }
        : { code: form.code, kind: 'fixed', fixedMinor: parseMajorToMinor(form.value, 'MMK') };
      if (form.usageLimit) body.usageLimit = Number(form.usageLimit);
      await api.post(`/shops/${shopId}/promo-codes`, body);
      setForm({ code: '', kind: 'percent', value: '', usageLimit: '' });
      reload();
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader title={t('Promotion နဲ့ Loyalty')}
        subtitle={t('Promo code ဖန်တီးပါ။ Loyalty: ၁,၀၀၀ ကျပ်ဝယ်တိုင်း ၁ မှတ်၊ ၁ မှတ် = ၁၀ ကျပ်')} />
      <section className={cardCls}>
        <SectionHeader title={t('သက်တမ်းကုန်ခါနီး ပစ္စည်းများ')} />
        {alerts.loading ? <Loading /> : alerts.error ? <ErrorBox error={alerts.error} />
          : !alerts.data?.alerts?.length ? <Empty text={t('သက်တမ်းသတိပေးချက် မရှိပါ')} />
          : <ul className="divide-y divide-line">{alerts.data.alerts.map((a) => (
            <li key={a.variantId} className="-mx-2 flex items-center justify-between gap-3 rounded-card px-2 py-3 text-sm transition hover:bg-surface-2">
              <span className="min-w-0"><b className="text-ink">{a.name}</b>
                <span className="block text-muted">{a.expiryDate} · stock {a.stock}</span></span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${a.state === 'expired' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                {a.state === 'expired' ? t('သက်တမ်းကုန်ပြီ') : `${a.days} ${t('ရက် ကျန်')}`}
              </span>
            </li>))}</ul>}
      </section>

      <form className={`${cardCls} space-y-4`} onSubmit={create}>
        <SectionHeader title={t('Promo code အသစ်')} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Code"><input className={inputCls} required value={form.code}
            onChange={set('code')} placeholder="SAVE10" /></Field>
          <Field label={t('အမျိုးအစား')}>
            <select className={inputCls} value={form.kind} onChange={set('kind')}>
              <option value="percent">{t('ရာခိုင်နှုန်း (%)')}</option>
              <option value="fixed">{t('ငွေပမာဏ (ကျပ်)')}</option>
            </select></Field>
          <Field label={form.kind === 'percent' ? '%' : t('ကျပ်')}>
            <input className={inputCls} required inputMode="decimal" value={form.value} onChange={set('value')} /></Field>
          <Field label={t('အသုံးပြုခွင့် အကြိမ်ရေ (မထည့်လည်းရ)')}>
            <input className={inputCls} type="number" min="1" value={form.usageLimit} onChange={set('usageLimit')} /></Field>
        </div>
        {submitError && <ErrorBox error={submitError} />}
        <button className={btnCls} disabled={busy}>{t('ဖန်တီးမယ်')}</button>
      </form>

      <section className={cardCls}>
        {loading ? <Loading /> : error ? <ErrorBox error={error} onRetry={reload} />
          : !data?.promoCodes?.length ? <Empty text={t('Promo code မရှိသေးပါ')} />
          : <ul className="divide-y divide-line">{data.promoCodes.map((p) => (
            <li key={p.id} className="-mx-2 flex items-center justify-between gap-3 rounded-card px-2 py-3 text-sm transition hover:bg-surface-2">
              <span className="min-w-0"><b className="rounded-full bg-primary-soft px-2.5 py-1 text-primary">{p.code}</b>
                <span className="block text-muted">
                  {p.kind === 'percent' ? `${p.percent}%` : formatMinor(p.fixedMinor, 'MMK')}
                  {' · '}{p.usedCount}{p.usageLimit ? `/${p.usageLimit}` : ''} {t('ကြိမ် သုံးပြီး')}
                </span></span>
              <button type="button" className={btnGhostCls} onClick={() => run(async () => {
                await api.patch(`/shops/${shopId}/promo-codes/${p.id}`, { active: !p.active }); reload();
              })}>{p.active ? t('ပိတ်မယ်') : t('ဖွင့်မယ်')}</button>
            </li>))}</ul>}
      </section>
    </div>
  );
}
