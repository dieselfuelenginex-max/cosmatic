import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import {
  Empty, ErrorBox, Field, Loading, SubmitFeedback,
  btnCls, cardCls, inputCls, useLoad, useSubmit,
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
      <section className={cardCls}>
        <h2 className="mb-3 font-semibold text-ink">ဝယ်သူများ</h2>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data?.customers.length === 0 && <Empty text="ဝယ်သူ မရှိသေးပါ" />}
        <ul className="divide-y divide-background text-sm">
          {data?.customers.map((c) => (
            <li key={c.id} className="py-2">
              <p className="font-medium">{c.name}</p>
              <p className="text-muted">{[c.phone, c.email].filter(Boolean).join(' · ') || '—'}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className={cardCls}>
        <h2 className="mb-3 font-semibold text-ink">ဝယ်သူ အသစ်</h2>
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
