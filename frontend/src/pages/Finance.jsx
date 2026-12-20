import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatMinor, parseMajorToMinor } from '../lib/money.js';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  IconChart, IconMoney, IconPlus, IconReceipt, IconTag, IconWallet,
} from '../components/icons.jsx';
import { asList, pick, pickMinor } from '../lib/shape.js';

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


function monthRange() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const iso = (d) => d.toISOString().slice(0, 10);
  return { from: iso(from), to: iso(to) };
}

/** GET /shops/:id/finance/report?from&to — server totals by category. */
function FinanceReport({ shopId, currency }) {
  const { t } = useI18n();
  const [range, setRange] = useState(monthRange);
  const [applied, setApplied] = useState(monthRange);
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/finance/report?from=${applied.from}&to=${applied.to}`),
    [shopId, applied.from, applied.to]);
  const report = data?.report ?? data;
  const incomeMinor = pickMinor(report, 'incomeMinor', 'income_minor', 'totalIncomeMinor', 'total_income_minor');
  const expenseMinor = pickMinor(report, 'expenseMinor', 'expense_minor', 'totalExpenseMinor', 'total_expense_minor');
  const netMinor = pickMinor(report, 'netMinor', 'net_minor', 'balanceMinor', 'balance_minor')
    ?? (incomeMinor != null && expenseMinor != null ? incomeMinor - expenseMinor : undefined);
  const byCategory = asList(report, 'byCategory', 'by_category', 'categories');

  return (
    <section className={`${cardCls} sm:p-5`}>
      <SectionHeading icon={<IconChart className="h-[18px] w-[18px]" />}>
        {t('ငွေစာရင်း အစီရင်ခံစာ')}
      </SectionHeading>
      <form
        className="mb-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => { e.preventDefault(); setApplied(range); }}
      >
        <Field label={t('စတင်ရက်')}>
          <input className={inputCls} type="date" required value={range.from}
            onChange={(e) => setRange({ ...range, from: e.target.value })} />
        </Field>
        <Field label={t('ပြီးဆုံးရက်')}>
          <input className={inputCls} type="date" required value={range.to}
            onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </Field>
        <button className={btnGhostCls}>{t('ကြည့်မယ်')}</button>
      </form>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && incomeMinor == null && expenseMinor == null && byCategory.length === 0 && (
        <Empty text={t('ဒီကာလအတွက် အချက်အလက် မရှိသေးပါ')} />
      )}
      {data && (incomeMinor != null || expenseMinor != null) && (
        <div className="grid grid-cols-2 items-stretch gap-3 [&>*:last-child]:col-span-2 min-[560px]:grid-cols-3 min-[560px]:[&>*:last-child]:col-span-1">
          <KpiCard label={t('ဝင်ငွေ')} value={incomeMinor != null ? formatMinor(incomeMinor, currency) : '—'}
            sub={t('ဝင်ငွေ စုစုပေါင်း')} icon={<IconMoney className="h-5 w-5" />} />
          <KpiCard label={t('ထွက်ငွေ')} value={expenseMinor != null ? formatMinor(expenseMinor, currency) : '—'}
            sub={t('ထွက်ငွေ စုစုပေါင်း')} icon={<IconReceipt className="h-5 w-5" />} />
          <KpiCard label={t('လက်ကျန်ငွေ')} value={netMinor != null ? formatMinor(netMinor, currency) : '—'}
            sub={t('ဝင်ငွေ − ထွက်ငွေ')} icon={<IconWallet className="h-5 w-5" />} />
        </div>
      )}
      {byCategory.length > 0 && (
        <ul className="mt-3 divide-y divide-line text-sm">
          {byCategory.map((row, i) => {
            const total = pickMinor(row, 'totalMinor', 'total_minor', 'amountMinor', 'amount_minor');
            return (
              <li key={row.id || row.categoryId || i} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0 truncate text-ink">
                  {pick(row, 'categoryName', 'category_name', 'name') || '—'}
                  <span className="text-muted">
                    {' '}· {row.direction === 'income' ? t('ဝင်ငွေ') : row.direction === 'expense' ? t('ထွက်ငွေ') : ''}
                  </span>
                </span>
                <span className="shrink-0 font-medium text-ink">
                  {total != null ? formatMinor(total, currency) : '—'}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">
        {t('ကိုယ်တိုင် မှတ်ထားတဲ့ ဝင်ငွေ/ထွက်ငွေသာ ဖြစ်ပြီး အော်ဒါ ငွေပေးချေမှုနဲ့ မရောပါ။')}
      </p>
    </section>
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
        <div className="grid grid-cols-2 items-stretch gap-3 [&>*:last-child]:col-span-2 min-[560px]:grid-cols-3 min-[560px]:[&>*:last-child]:col-span-1">
          <KpiCard label={t('ဝင်ငွေ')} value={formatMinor(totals.income, cur)}
            sub={t('ဝင်ငွေ စုစုပေါင်း')} icon={<IconMoney className="h-5 w-5" />} />
          <KpiCard label={t('ထွက်ငွေ')} value={formatMinor(totals.expense, cur)}
            sub={t('ထွက်ငွေ စုစုပေါင်း')} icon={<IconReceipt className="h-5 w-5" />} />
          <KpiCard label={t('လက်ကျန်ငွေ')}
            value={formatMinor(totals.income - totals.expense, cur)}
            sub={t('ဝင်ငွေ − ထွက်ငွေ')} icon={<IconWallet className="h-5 w-5" />} />
        </div>
      )}
      <FinanceReport shopId={shopId} currency={cur} />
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
