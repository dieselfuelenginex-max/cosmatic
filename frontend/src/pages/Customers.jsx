import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import { FilterChip, chipsRowCls } from './Products.jsx';
import { Avatar } from './Orders.jsx';
import { IconChevronRight, IconMapPin, IconPlus, IconSearch, IconUsers } from '../components/icons.jsx';
import { asList, pick } from '../lib/shape.js';

function SectionHeading({ icon, children }) {
  return (
    <h2 className={`mb-4 flex min-w-0 items-center gap-2.5 ${sectionTitleCls}`}>
      <span className="icon-circle h-10 w-10 shrink-0 ring-4 ring-primary-soft/60">
        {icon}
      </span>
      <span className="min-w-0 break-words">{children}</span>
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
    <div className="mt-3 rounded-3xl border border-line bg-surface-2/70 p-4 shadow-soft">
      <h3 className="mb-3 flex items-center gap-2.5 text-sm font-extrabold text-ink">
        <span className="icon-circle h-9 w-9"><IconMapPin className="h-4 w-4" /></span>
        {t('လိပ်စာများ')}
      </h3>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && addresses.length === 0 && <Empty text={t('လိပ်စာ မရှိသေးပါ')} />}
      <ul className="divide-y divide-line text-sm">
        {addresses.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1 basis-44">
              <span className="block break-words font-medium text-ink">
                {pick(a, 'label') || pick(a, 'recipientName', 'recipient_name', 'name') || t('လိပ်စာ')}
                {(a.isDefault ?? a.is_default) && (
                  <span className={`${chipCls} ml-2 bg-success-soft text-success`}>
                    {t('ပုံသေ')}
                  </span>
                )}
              </span>
              <span className="block break-words text-muted">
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
        <label className="flex min-h-12 items-center gap-2 break-words rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink shadow-soft">
          <input type="checkbox" className="h-5 w-5 shrink-0" checked={form.isDefault} disabled={readOnly} onChange={set('isDefault')} />
          {t('ပုံသေ လိပ်စာ အဖြစ် သတ်မှတ်မယ်')}
        </label>
        <div className="flex flex-col gap-2 min-[480px]:flex-row min-[480px]:flex-wrap">
          <button className={`${btnCls} w-full min-[480px]:w-auto`} disabled={busy || readOnly}>
            {editingId ? t('သိမ်းမယ်') : t('လိပ်စာ ထည့်မယ်')}
          </button>
          {editingId && (
            <button type="button" className={`${btnGhostCls} w-full min-[480px]:w-auto`} disabled={busy}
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

function isNewThisMonth(customer) {
  const d = new Date(customer.created_at);
  const now = new Date();
  return !Number.isNaN(d.getTime())
    && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

export default function Customers() {
  const { t, lang } = useI18n();
  const { shopId } = useParams();
  const { readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/customers?limit=100`), [shopId]);
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [openCustomerId, setOpenCustomerId] = useState(null);
  const { busy, error: submitError, done, run } = useSubmit();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const customers = data?.customers || [];
  const newCount = customers.filter(isNewThisMonth).length;
  const phoneCount = customers.filter((c) => c.phone).length;
  const visible = customers.filter((c) =>
    `${c.name || ''} ${c.phone || ''} ${c.email || ''}`.toLowerCase()
      .includes(search.trim().toLowerCase())
    && (filter === '' || (filter === 'new' && isNewThisMonth(c))
      || (filter === 'phone' && c.phone) || (filter === 'email' && c.email)));
  const joined = (c) => {
    const d = new Date(c.created_at);
    return Number.isNaN(d.getTime()) ? ''
      : d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'my-MM',
        { day: 'numeric', month: 'short', year: 'numeric' });
  };

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title={t('ဝယ်သူများ')}
        subtitle={data
          ? `${customers.length} ${t('ဝယ်သူ')}${newCount ? ` · ${t('ဒီလ အသစ်')} ${newCount}` : ''}`
          : t('ဆိုင်ဝယ်သူ စာရင်း')}
        action={(
          <a href="#add-customer" aria-label={t('ဝယ်သူ အသစ်')}
            className="btn-gradient flex h-12 w-12 items-center justify-center rounded-full">
            <IconPlus className="h-5 w-5" />
          </a>
        )} />
      <div className="relative min-w-0">
        <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
        <input className={`${inputCls} h-[52px] min-h-[52px] pl-11`}
          placeholder={t('နာမည် သို့မဟုတ် ဖုန်းနံပါတ် ရှာမယ်')}
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className={chipsRowCls} role="group" aria-label={t('ဝယ်သူစာရင်း')}>
        <FilterChip active={filter === ''} count={customers.length}
          onClick={() => setFilter('')}>{t('အားလုံး')}</FilterChip>
        <FilterChip active={filter === 'new'} count={newCount}
          onClick={() => setFilter('new')}>{t('အသစ်')}</FilterChip>
        <FilterChip active={filter === 'phone'} count={phoneCount}
          onClick={() => setFilter('phone')}>{t('ဖုန်းနံပါတ် ရှိသူ')}</FilterChip>
        <FilterChip active={filter === 'email'}
          count={customers.filter((c) => c.email).length}
          onClick={() => setFilter('email')}>Email</FilterChip>
      </div>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && customers.length === 0 && (
        <div className="premium-card px-5 py-8 text-center">
          <span className="icon-circle mx-auto mb-3 h-14 w-14 ring-4 ring-primary-soft/60">
            <IconUsers className="h-6 w-6" />
          </span>
          <p className="text-sm text-muted">{t('ဝယ်သူ မရှိသေးပါ')}</p>
        </div>
      )}
      {data && customers.length > 0 && visible.length === 0 && (
        <Empty text={t('ရှာတွေ့တဲ့ ဝယ်သူ မရှိပါ')} />
      )}
      {visible.length > 0 && (
        <section className="premium-card px-4 py-1">
          <ul className="divide-y divide-line">
            {visible.map((c) => (
              <li key={c.id} className="py-1">
                <div className="flex min-h-[72px] items-center gap-[13px] py-3">
                  <Avatar name={c.name || '?'} size={46} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold leading-[1.45] text-ink">
                      {c.name}
                    </span>
                    <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">
                      {[c.phone, c.email, c.loyalty_points ? `${t('Loyalty မှတ်')} ${c.loyalty_points}` : null].filter(Boolean).join(' · ') || '—'}
                    </span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      {isNewThisMonth(c) ? (
                        <span className={`${chipCls} bg-pending-soft text-ink`}>
                          {t('ဝယ်သူ အသစ်')}
                        </span>
                      ) : c.phone ? (
                        <span className={`${chipCls} bg-success-soft text-success`}>
                          {t('ဖုန်းနံပါတ် ရှိသူ')}
                        </span>
                      ) : (
                        <span className={`${chipCls} bg-surface-2 text-muted`}>
                          {t('ဖုန်းနံပါတ် မရှိ')}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block whitespace-nowrap text-xs font-semibold tabular-nums text-ink">
                      {joined(c)}
                    </span>
                    <span className="mt-[3px] block text-xs text-muted">
                      {t('စတင်ခဲ့သည့်ရက်')}
                    </span>
                  </span>
                </div>
                <div className="pb-3 pl-[59px]">
                  <button
                    className={`${btnGhostCls} min-h-11 w-full gap-2 text-sm sm:w-auto`}
                    aria-expanded={openCustomerId === c.id}
                    onClick={() => setOpenCustomerId(openCustomerId === c.id ? null : c.id)}
                  >
                    <IconMapPin className="h-4 w-4" />
                    {t('လိပ်စာများ')}
                    <IconChevronRight className={`h-4 w-4 transition-transform ${openCustomerId === c.id ? 'rotate-90' : ''}`} />
                  </button>
                </div>
                {openCustomerId === c.id && (
                  <div className="pb-3 sm:pl-[59px]">
                    <CustomerAddresses shopId={shopId} customer={c} readOnly={readOnly} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {data && customers.length > 0 && (
        <div className="flex items-center gap-3 rounded-3xl border border-primary-soft bg-primary-soft/50 shadow-soft p-3.5">
          <span className="icon-circle h-11 w-11 ring-4 ring-primary-soft/60">
            <IconUsers className="h-5 w-5" />
          </span>
          <p className="min-w-0 flex-1 break-words text-[13px] leading-[1.5] text-ink">
            <b>{phoneCount} / {customers.length}</b>{' '}
            {t('ဝယ်သူမှာ ဖုန်းနံပါတ် ရှိတယ် — ဖုန်းနံပါတ်က ဝယ်သူကို မှတ်မိစေတဲ့ အဓိက အချက်ပါ။')}
          </p>
        </div>
      )}
      <section className={`${cardCls} sm:p-5`} id="add-customer">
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
          <button className={`${btnCls} w-full gap-2 sm:w-auto`} disabled={busy || readOnly}>
            <IconPlus className="h-4 w-4" />
            {t('ထည့်မယ်')}
          </button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>
    </div>
  );
}
