import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, cardCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import { IconPlus, IconSearch, IconUsers } from '../components/icons.jsx';

function SectionHeading({ icon, children }) {
  return (
    <h2 className={`mb-3 flex items-center gap-2 ${sectionTitleCls}`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
        {icon}
      </span>
      {children}
    </h2>
  );
}

export default function Customers() {
  const { t } = useI18n();
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/customers?limit=100`), [shopId]);
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const [search, setSearch] = useState('');
  const { busy, error: submitError, done, run } = useSubmit();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const visible = (data?.customers || []).filter((c) =>
    `${c.name || ''} ${c.phone || ''} ${c.email || ''}`.toLowerCase()
      .includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-4">
      <PageHeader title={t('ဝယ်သူများ')} subtitle={t('ဆိုင်ဝယ်သူ စာရင်း')} />
      <div className="grid grid-cols-2 gap-3">
        <KpiCard label={t('ဝယ်သူ')} value={data?.customers.length ?? '—'}
          sub={t('ဝယ်သူ စုစုပေါင်း')} icon={<IconUsers className="h-5 w-5" />} />
        <KpiCard label={t('ဖုန်း')}
          value={data ? data.customers.filter((c) => c.phone).length : '—'}
          sub={t('ဖုန်းနံပါတ် ရှိသူ')} icon={<IconUsers className="h-5 w-5" />} />
      </div>
      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconUsers className="h-[18px] w-[18px]" />}>
          {t('ဝယ်သူစာရင်း')}
        </SectionHeading>
        <div className="relative mb-2 min-w-0">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
          <input className={`${inputCls} pl-10`} placeholder={t('ဝယ်သူ ရှာမယ်…')}
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data?.customers.length === 0 && (
          <div className="py-6 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
              <IconUsers className="h-6 w-6" />
            </span>
            <p className="text-sm text-muted">{t('ဝယ်သူ မရှိသေးပါ')}</p>
          </div>
        )}
        {data && data.customers.length > 0 && visible.length === 0 && (
          <Empty text={t('ရှာတွေ့တဲ့ ဝယ်သူ မရှိပါ')} />
        )}
        <ul className="divide-y divide-line text-sm">
          {visible.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime text-[13px] font-bold text-primary">
                {(c.name || '?').trim().charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0">
                <p className="truncate font-medium text-ink">{c.name}</p>
                <p className="truncate text-muted">{[c.phone, c.email].filter(Boolean).join(' · ') || '—'}</p>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconPlus className="h-[18px] w-[18px]" />}>
          {t('ဝယ်သူ အသစ်')}
        </SectionHeading>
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
            }, t('ထည့်ပြီးပြီ'));
          }}
        >
          <Field label={t('နာမည်')}>
            <input className={inputCls} required maxLength={200} value={form.name} disabled={readOnly} onChange={set('name')} />
          </Field>
          <Field label={t('ဖုန်း')}>
            <input className={inputCls} maxLength={50} value={form.phone} disabled={readOnly} onChange={set('phone')} />
          </Field>
          <Field label="Email">
            <input className={inputCls} type="email" maxLength={200} value={form.email} disabled={readOnly} onChange={set('email')} />
          </Field>
          <Field label={t('မှတ်ချက်')}>
            <input className={inputCls} maxLength={2000} value={form.notes} disabled={readOnly} onChange={set('notes')} />
          </Field>
          <button className={`${btnCls} gap-1.5`} disabled={busy || readOnly}>
            <IconPlus className="h-4 w-4" />
            {t('ထည့်မယ်')}
          </button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}
