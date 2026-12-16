import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatMinor, parseMajorToMinor } from '../lib/money.js';
import {
  ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  IconMoney, IconPlus, IconReceipt, IconTag, IconWallet,
} from '../components/icons.jsx';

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

export default function Finance() {
  const { t, lang } = useI18n();
  const { shopId } = useParams();
  const { shop, readOnly } = useOutletContext();
  const cur = shop.currency_code;
  const { loading, data, error, reload } = useLoad(async () => {
    const [categories, transactions] = await Promise.all([
      api.get(`/shops/${shopId}/finance/categories`),
      api.get(`/shops/${shopId}/finance/transactions?limit=100`),
    ]);
    return { categories: categories.categories, transactions: transactions.transactions };
  }, [shopId]);
  const { busy, error: submitError, done, run } = useSubmit();
  const [catName, setCatName] = useState('');
  const [catDirection, setCatDirection] = useState('expense');
  const [tx, setTx] = useState({ direction: 'expense', categoryId: '', amount: '', description: '' });

  const totals = (data?.transactions || []).reduce(
    (acc, item) => ({ ...acc, [item.direction]: acc[item.direction] + item.amount_minor }),
    { income: 0, expense: 0 },
  );

  return (
    <div className="space-y-4">
      <PageHeader title={t('ငွေစာရင်း')} subtitle={t('ဝင်ငွေ / ထွက်ငွေ မှတ်တမ်း')} />
      {data && (
        <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
          <KpiCard label={t('ဝင်ငွေ')} value={formatMinor(totals.income, cur)}
            sub={t('ဝင်ငွေ စုစုပေါင်း')} icon={<IconMoney className="h-5 w-5" />} />
          <KpiCard label={t('ထွက်ငွေ')} value={formatMinor(totals.expense, cur)}
            sub={t('ထွက်ငွေ စုစုပေါင်း')} icon={<IconReceipt className="h-5 w-5" />} />
          <KpiCard label={t('လက်ကျန်ငွေ')}
            value={formatMinor(totals.income - totals.expense, cur)}
            sub={t('ဝင်ငွေ − ထွက်ငွေ')} icon={<IconWallet className="h-5 w-5" />} />
        </div>
      )}
      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconReceipt className="h-[18px] w-[18px]" />}>
          {t('မှတ်တမ်းများ')}
        </SectionHeading>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (
          <>
            {data.transactions.length === 0 && (
              <div className="py-6 text-center">
                <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
                  <IconWallet className="h-6 w-6" />
                </span>
                <p className="text-sm text-muted">{t('မှတ်တမ်း မရှိသေးပါ')}</p>
              </div>
            )}
            <ul className="divide-y divide-line text-sm">
              {data.transactions.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-3">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    item.direction === 'income'
                      ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'
                  }`}>
                    {item.direction === 'income'
                      ? <IconMoney className="h-[18px] w-[18px]" />
                      : <IconReceipt className="h-[18px] w-[18px]" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ink">
                      {item.direction === 'income' ? t('ဝင်ငွေ') : t('ထွက်ငွေ')}
                      {item.description ? ` — ${item.description}` : ''}
                    </span>
                    <span className="text-muted">
                      {new Date(item.occurred_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'my-MM')}
                    </span>
                  </span>
                  <span className={`shrink-0 font-medium ${item.direction === 'income' ? 'text-success' : 'text-danger'}`}>
                    {item.direction === 'income' ? '+' : '−'}{formatMinor(item.amount_minor, cur)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconPlus className="h-[18px] w-[18px]" />}>
          {t('မှတ်တမ်း အသစ်')}
        </SectionHeading>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const amountMinor = parseMajorToMinor(tx.amount, cur);
            if (!amountMinor) { run(async () => { throw new Error(t('ပမာဏ မမှန်ပါ')); }); return; }
            run(async () => {
              await api.post(`/shops/${shopId}/finance/transactions`, {
                direction: tx.direction,
                amountMinor,
                ...(tx.categoryId ? { categoryId: tx.categoryId } : {}),
                ...(tx.description ? { description: tx.description } : {}),
              });
              setTx({ ...tx, amount: '', description: '' });
              reload();
            }, t('မှတ်ပြီးပြီ'));
          }}
        >
          <Field label={t('အမျိုးအစား')}>
            <select className={inputCls} value={tx.direction} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, direction: e.target.value, categoryId: '' })}>
              <option value="income">{t('ဝင်ငွေ')}</option>
              <option value="expense">{t('ထွက်ငွေ')}</option>
            </select>
          </Field>
          <Field label={t('Category (မရွေးလည်းရ)')}>
            <select className={inputCls} value={tx.categoryId} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, categoryId: e.target.value })}>
              <option value="">{t('မရွေးထား')}</option>
              {(data?.categories || []).filter((c) => c.direction === tx.direction)
                .map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={`${t('ပမာဏ')} (${cur})`}>
            <input className={inputCls} inputMode="decimal" required value={tx.amount} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, amount: e.target.value })} />
          </Field>
          <Field label={t('ဖော်ပြချက်')}>
            <input className={inputCls} maxLength={2000} value={tx.description} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, description: e.target.value })} />
          </Field>
          <button className={`${btnCls} gap-1.5`} disabled={busy || readOnly}>
            <IconPlus className="h-4 w-4" />
            {t('မှတ်မယ်')}
          </button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>

      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconTag className="h-[18px] w-[18px]" />}>
          {t('Category အသစ်')}
        </SectionHeading>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.post(`/shops/${shopId}/finance/categories`,
                { name: catName, direction: catDirection });
              setCatName('');
              reload();
            }, t('ထည့်ပြီးပြီ'));
          }}
        >
          <Field label={t('နာမည်')}>
            <input className={inputCls} required maxLength={200} value={catName} disabled={readOnly}
              onChange={(e) => setCatName(e.target.value)} />
          </Field>
          <Field label={t('အမျိုးအစား')}>
            <select className={inputCls} value={catDirection} disabled={readOnly}
              onChange={(e) => setCatDirection(e.target.value)}>
              <option value="income">{t('ဝင်ငွေ')}</option>
              <option value="expense">{t('ထွက်ငွေ')}</option>
            </select>
          </Field>
          <button className={`${btnGhostCls} gap-1.5`} disabled={busy || readOnly}>
            <IconPlus className="h-4 w-4" />
            {t('Category ထည့်မယ်')}
          </button>
        </form>
        <ul className="mt-3 flex flex-wrap gap-2 text-sm">
          {(data?.categories || []).map((c) => (
            <li key={c.id} className={`${chipCls} bg-tint text-primary`}>
              {c.name} ({c.direction === 'income' ? t('ဝင်ငွေ') : t('ထွက်ငွေ')})
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
