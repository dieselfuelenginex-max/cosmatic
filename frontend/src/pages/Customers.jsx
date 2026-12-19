import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import { IconChevronRight, IconMapPin, IconPlus, IconSearch, IconUsers } from '../components/icons.jsx';
import { asList, pick } from '../lib/shape.js';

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


const EMPTY_ADDRESS = {
  label: '', recipientName: '', phone: '', addressLine: '',
  city: '', region: '', postalCode: '', isDefault: false,
};

function addressText(a) {
  return [
    pick(a, 'addressLine', 'address_line', 'address', 'line1'),
    pick(a, 'township'), pick(a, 'city'), pick(a, 'region', 'state'),
    pick(a, 'postalCode', 'postal_code'),
  ].filter(Boolean).join(', ');
}

/** Customer addresses CRUD: /shops/:id/customers/:customerId/addresses */
function CustomerAddresses({ shopId, customer, readOnly }) {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/customers/${customer.id}/addresses`),
    [shopId, customer.id]);
  const { busy, error: submitError, done, run } = useSubmit();
  const [form, setForm] = useState(EMPTY_ADDRESS);
  const [editingId, setEditingId] = useState(null);
  const addresses = asList(data, 'addresses');
  const set = (k) => (e) => setForm((f) => ({
    ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
  }));

  return (
    <div className="mt-3 rounded-control bg-tint/40 p-3">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
        <IconMapPin className="h-4 w-4 text-primary" />
        {t('လိပ်စာများ')}
      </h3>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && addresses.length === 0 && <Empty text={t('လိပ်စာ မရှိသေးပါ')} />}
      <ul className="divide-y divide-line text-sm">
        {addresses.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-ink">
                {pick(a, 'label') || pick(a, 'recipientName', 'recipient_name', 'name') || t('လိပ်စာ')}
                {(a.isDefault ?? a.is_default) && (
                  <span className={`${chipCls} ml-2 bg-success-soft text-success`}>
                    {t('ပုံသေ')}
                  </span>
                )}
              </span>
              <span className="block truncate text-muted">
                {[addressText(a), a.phone].filter(Boolean).join(' · ') || '—'}
              </span>
            </span>
            <button className={btnGhostCls} disabled={busy || readOnly}
              onClick={() => {
                setEditingId(a.id);
                setForm({
                  label: a.label || '',
                  recipientName: pick(a, 'recipientName', 'recipient_name', 'name') || '',
                  phone: a.phone || '',
                  addressLine: pick(a, 'addressLine', 'address_line', 'address', 'line1') || '',
                  city: a.city || '',
                  region: pick(a, 'region', 'state') || '',
                  postalCode: pick(a, 'postalCode', 'postal_code') || '',
                  isDefault: Boolean(a.isDefault ?? a.is_default),
                });
              }}>
              {t('ပြင်မယ်')}
            </button>
            <button className={`${btnGhostCls} text-danger`} disabled={busy || readOnly}
              onClick={() => {
                if (!window.confirm(t('ဒီလိပ်စာကို ဖျက်မှာ သေချာလား?'))) return;
                run(async () => {
                  await api.delete(`/shops/${shopId}/customers/${customer.id}/addresses/${a.id}`);
                  reload();
                }, t('ဖျက်ပြီးပြီ'));
              }}>
              {t('ဖျက်မယ်')}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const body = {
            addressLine: form.addressLine.trim(),
            isDefault: form.isDefault,
            ...(form.label.trim() ? { label: form.label.trim() } : {}),
            ...(form.recipientName.trim() ? { recipientName: form.recipientName.trim() } : {}),
            ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
            ...(form.city.trim() ? { city: form.city.trim() } : {}),
            ...(form.region.trim() ? { region: form.region.trim() } : {}),
            ...(form.postalCode.trim() ? { postalCode: form.postalCode.trim() } : {}),
          };
          run(async () => {
            if (editingId) {
              await api.patch(`/shops/${shopId}/customers/${customer.id}/addresses/${editingId}`, body);
            } else {
              await api.post(`/shops/${shopId}/customers/${customer.id}/addresses`, body);
            }
            setForm(EMPTY_ADDRESS);
            setEditingId(null);
            reload();
          }, t('သိမ်းပြီးပြီ'));
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('အမည်တပ် (ဥပမာ အိမ်)')}>
            <input className={inputCls} maxLength={100} value={form.label} disabled={readOnly} onChange={set('label')} />
          </Field>
          <Field label={t('လက်ခံသူ အမည်')}>
            <input className={inputCls} maxLength={200} value={form.recipientName} disabled={readOnly} onChange={set('recipientName')} />
          </Field>
          <Field label={t('ဖုန်း')}>
            <input className={inputCls} maxLength={50} value={form.phone} disabled={readOnly} onChange={set('phone')} />
          </Field>
          <Field label={t('မြို့')}>
            <input className={inputCls} maxLength={100} value={form.city} disabled={readOnly} onChange={set('city')} />
          </Field>
        </div>
        <Field label={t('ပို့ဆောင်မည့် လိပ်စာ')}>
          <textarea className={`${inputCls} h-auto min-h-16 py-2.5`} required maxLength={1000}
            value={form.addressLine} disabled={readOnly} onChange={set('addressLine')} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('တိုင်း / ပြည်နယ်')}>
            <input className={inputCls} maxLength={100} value={form.region} disabled={readOnly} onChange={set('region')} />
          </Field>
          <Field label={t('စာတိုက်ကုဒ်')}>
            <input className={inputCls} maxLength={20} value={form.postalCode} disabled={readOnly} onChange={set('postalCode')} />
          </Field>
        </div>
        <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={form.isDefault} disabled={readOnly} onChange={set('isDefault')} />
          {t('ပုံသေ လိပ်စာ အဖြစ် သတ်မှတ်မယ်')}
        </label>
        <div className="flex flex-wrap gap-2">
          <button className={btnCls} disabled={busy || readOnly}>
            {editingId ? t('သိမ်းမယ်') : t('လိပ်စာ ထည့်မယ်')}
          </button>
          {editingId && (
            <button type="button" className={btnGhostCls} disabled={busy}
              onClick={() => { setEditingId(null); setForm(EMPTY_ADDRESS); }}>
              {t('မပြင်တော့ပါ')}
            </button>
          )}
        </div>
        <SubmitFeedback error={submitError} done={done} />
      </form>
    </div>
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
  const [openCustomerId, setOpenCustomerId] = useState(null);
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
            <li key={c.id} className="py-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime text-[13px] font-bold text-primary">
                  {(c.name || '?').trim().charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink">{c.name}</p>
                  <p className="truncate text-muted">{[c.phone, c.email].filter(Boolean).join(' · ') || '—'}</p>
                </span>
                <button
                  className={btnGhostCls}
                  aria-expanded={openCustomerId === c.id}
                  onClick={() => setOpenCustomerId(openCustomerId === c.id ? null : c.id)}
                >
                  <IconMapPin className="h-4 w-4" />
                  {t('လိပ်စာများ')}
                  <IconChevronRight className={`h-4 w-4 transition-transform ${openCustomerId === c.id ? 'rotate-90' : ''}`} />
                </button>
              </div>
              {openCustomerId === c.id && (
                <CustomerAddresses shopId={shopId} customer={c} readOnly={readOnly} />
              )}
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
