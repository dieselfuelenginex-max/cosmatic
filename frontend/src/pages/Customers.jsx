import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, cardCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

export default function Customers() {
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/customers?limit=100`), [shopId]);
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const { busy, error: submitError, done, run } = useSubmit();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <PageHeader title="ဝယ်သူများ" subtitle="ဆိုင်ဝယ်သူ စာရင်း" />
      <div className="grid grid-cols-2 gap-3">
        <KpiCard label="Customers" value={data?.customers.length ?? '—'} sub="ဝယ်သူ စုစုပေါင်း" />
        <KpiCard label="With phone"
          value={data ? data.customers.filter((c) => c.phone).length : '—'}
          sub="ဖုန်းနံပါတ် ရှိသူ" />
      </div>
      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>ဝယ်သူစာရင်း</h2>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data?.customers.length === 0 && <Empty text="ဝယ်သူ မရှိသေးပါ" />}
        <ul className="divide-y divide-line text-sm">
          {data?.customers.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lime text-[13px] font-bold text-primary">
                {(c.name || '?').trim().charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0">
              <p className="font-medium text-ink">{c.name}</p>
              <p className="truncate text-muted">{[c.phone, c.email].filter(Boolean).join(' · ') || '—'}</p>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>ဝယ်သူ အသစ်</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.post(`/shops/${shopId}/customers`, {
                name: form.name,
                ...(form.phone ? { phone: form.phone } : {}),
                ...(form.email ? { email: form.email } : {}),
                ...(form.notes ? { notes: form.notes } : {}),
              });
              setForm({ name: '', phone: '', email: '', notes: '' });
              reload();
            }, 'ထည့်ပြီးပြီ');
          }}
        >
          <Field label="နာမည်">
            <input className={inputCls} required maxLength={200} value={form.name} disabled={readOnly} onChange={set('name')} />
          </Field>
          <Field label="ဖုန်း">
            <input className={inputCls} maxLength={50} value={form.phone} disabled={readOnly} onChange={set('phone')} />
          </Field>
          <Field label="Email">
            <input className={inputCls} type="email" maxLength={200} value={form.email} disabled={readOnly} onChange={set('email')} />
          </Field>
          <Field label="မှတ်ချက်">
            <input className={inputCls} maxLength={2000} value={form.notes} disabled={readOnly} onChange={set('notes')} />
          </Field>
          <button className={btnCls} disabled={busy || readOnly}>ထည့်မယ်</button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}
