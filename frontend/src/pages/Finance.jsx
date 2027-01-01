import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatMinor, parseMajorToMinor } from '../lib/money.js';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, SubmitFeedback, SummaryPanel,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  IconChart, IconChevronDown, IconChevronUp, IconMoney, IconPlus,
  IconReceipt, IconTag, IconWallet,
} from '../components/icons.jsx';
import { SegTabs } from './Products.jsx';
import { asList, pick, pickMinor } from '../lib/shape.js';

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


const isoDay = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
function presetRange(preset) {
  const now = new Date();
  if (preset === 'week') {
    const from = new Date(now); from.setDate(now.getDate() - 6);
    return { from: isoDay(from), to: isoDay(now) };
  }
  if (preset === 'year') {
    return { from: isoDay(new Date(now.getFullYear(), 0, 1)), to: isoDay(now) };
  }
  return {
    from: isoDay(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: isoDay(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
}

/** Mockup .fin-ic: direction is arrow + sign + colour, never colour alone. */
function FinIcon({ direction }) {
  const income = direction === 'income';
  return (
    <span aria-hidden="true"
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
        income ? 'bg-success-soft text-success ring-4 ring-success-soft/50' : 'bg-danger-soft text-danger ring-4 ring-danger-soft/50'}`}>
      {income
        ? <IconChevronUp className="h-[18px] w-[18px]" />
        : <IconChevronDown className="h-[18px] w-[18px]" />}
    </span>
  );
}

/** GET /shops/:id/finance/report?from&to — server totals by category.
 *  Mockup screen 6: Week/Month/Year seg, dark net panel, category rows. */
function FinanceReport({ shopId, currency }) {
  const { t } = useI18n();
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(() => presetRange('month'));
  const [applied, setApplied] = useState(() => presetRange('month'));
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/finance/report?from=${applied.from}&to=${applied.to}`),
    [shopId, applied.from, applied.to]);
  const report = data?.report ?? data;
  const incomeMinor = pickMinor(report, 'incomeMinor', 'income_minor', 'totalIncomeMinor', 'total_income_minor');
  const expenseMinor = pickMinor(report, 'expenseMinor', 'expense_minor', 'totalExpenseMinor', 'total_expense_minor');
  const netMinor = pickMinor(report, 'netMinor', 'net_minor', 'balanceMinor', 'balance_minor')
    ?? (incomeMinor != null && expenseMinor != null ? incomeMinor - expenseMinor : undefined);
  const byCategory = asList(report, 'byCategory', 'by_category', 'categories');
  const maxCategory = Math.max(1, ...byCategory.map(
    (row) => Math.abs(pickMinor(row, 'totalMinor', 'total_minor', 'amountMinor', 'amount_minor') || 0)));

  function choosePreset(next) {
    setPreset(next);
    const nextRange = presetRange(next);
    setRange(nextRange);
    setApplied(nextRange);
  }

  return (
    <div className="space-y-5">
      <SegTabs label={t('ငွေစာရင်း အစီရင်ခံစာ')} value={preset} onChange={choosePreset} tabs={[
        { value: 'week', label: t('အပတ်') },
        { value: 'month', label: t('လ') },
        { value: 'year', label: t('နှစ်') },
      ]} />
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && incomeMinor == null && expenseMinor == null && byCategory.length === 0 && (
        <Empty text={t('ဒီကာလအတွက် အချက်အလက် မရှိသေးပါ')} />
      )}
      {data && (incomeMinor != null || expenseMinor != null) && (
        <SummaryPanel
          heroLabel={t('ဒီကာလ လက်ကျန်ငွေ')}
          heroValue={netMinor != null ? formatMinor(netMinor, currency) : '—'}
          heroSub={`${applied.from} → ${applied.to}`}
          stats={[
            {
              label: `${t('ဝင်ငွေ')} · ${currency}`,
              value: incomeMinor != null
                ? formatMinor(incomeMinor, currency).replace(` ${currency}`, '') : '—',
            },
            {
              label: `${t('ထွက်ငွေ')} · ${currency}`,
              value: expenseMinor != null
                ? formatMinor(expenseMinor, currency).replace(` ${currency}`, '') : '—',
            },
            { label: 'Category', value: String(byCategory.length) },
          ]} />
      )}
      {byCategory.length > 0 && (
        <section className="premium-card px-4 py-1">
          <ul className="divide-y divide-line">
            {byCategory.map((row, i) => {
              const total = pickMinor(row, 'totalMinor', 'total_minor', 'amountMinor', 'amount_minor');
              const income = row.direction === 'income';
              return (
                <li key={row.id || row.categoryId || i} className="py-[13px]">
                  <div className="flex items-center gap-3">
                    <FinIcon direction={row.direction} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold leading-[1.45] text-ink">
                        {pick(row, 'categoryName', 'category_name', 'name') || '—'}
                      </span>
                      <span className="mt-[3px] block text-xs leading-[1.5] text-muted">
                        {income ? t('ဝင်ငွေ') : row.direction === 'expense' ? t('ထွက်ငွေ') : ''}
                      </span>
                    </span>
                    <span className={`shrink-0 whitespace-nowrap text-right text-sm font-extrabold tabular-nums ${
                      income ? 'text-success' : 'text-danger'}`}>
                      {total != null
                        ? `${income ? '+' : '−'}${formatMinor(Math.abs(total), currency)}`
                        : '—'}
                    </span>
                  </div>
                  <div className="ml-14 mt-2 h-[7px] overflow-hidden rounded-full bg-surface-2"
                    aria-hidden="true">
                    <i className={`block h-full rounded-full ${income ? 'bg-gradient-to-r from-[#ec2c7d] to-primary' : 'bg-danger'}`}
                      style={{ width: `${Math.max(2, Math.round((Math.abs(total || 0) / maxCategory) * 100))}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section className={`${cardCls} sm:p-5`}>
        <SectionHeading icon={<IconChart className="h-[18px] w-[18px]" />}>
          {t('ငွေစာရင်း အစီရင်ခံစာ')}
        </SectionHeading>
        <form
          className="grid grid-cols-1 items-end gap-3 min-[480px]:grid-cols-[1fr_1fr_auto]"
          onSubmit={(e) => { e.preventDefault(); setPreset(''); setApplied(range); }}
        >
          <div className="min-w-0">
            <Field label={t('စတင်ရက်')}>
              <input className={inputCls} type="date" required value={range.from}
                onChange={(e) => setRange({ ...range, from: e.target.value })} />
            </Field>
          </div>
          <div className="min-w-0">
            <Field label={t('ပြီးဆုံးရက်')}>
              <input className={inputCls} type="date" required value={range.to}
                onChange={(e) => setRange({ ...range, to: e.target.value })} />
            </Field>
          </div>
          <button className={`${btnGhostCls} w-full min-[480px]:w-auto`}>{t('ကြည့်မယ်')}</button>
        </form>
        <p className="mt-3 text-xs leading-[1.6] text-muted">
          {t('ကိုယ်တိုင် မှတ်ထားတဲ့ ဝင်ငွေ/ထွက်ငွေသာ ဖြစ်ပြီး အော်ဒါ ငွေပေးချေမှုနဲ့ မရောပါ။')}
        </p>
      </section>
    </div>
  );
}

/** Income by week of the current month, from loaded transactions. */
function WeeklyIncome({ transactions, currency }) {
  const { t } = useI18n();
  const now = new Date();
  const weeks = [0, 0, 0, 0];
  for (const item of transactions || []) {
    if (item.direction !== 'income') continue;
    const d = new Date(item.occurred_at);
    if (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) continue;
    weeks[Math.min(3, Math.floor((d.getDate() - 1) / 7))] += item.amount_minor;
  }
  const max = Math.max(...weeks);
  if (max <= 0) return null;
  const best = weeks.indexOf(max);
  const shades = ['bg-brand/30', 'bg-brand/50', 'bg-brand/75', 'bg-primary'];
  return (
    <section className="premium-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 break-words text-[15px] font-extrabold text-ink">{t('အပတ်အလိုက် ဝင်ငွေ')}</h3>
        <span className={`${chipCls} shrink-0 bg-success-soft text-success`}>
          {t('အကောင်းဆုံး')}: W{best + 1}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-4 items-end gap-3" role="img"
        aria-label={weeks.map((w, i) => `W${i + 1} ${formatMinor(w, currency)}`).join(', ')}>
        {weeks.map((amount, i) => (
          <div key={i} className="flex min-w-0 flex-col items-center gap-2">
            <div className="flex h-24 w-full items-end">
              <i aria-hidden="true"
                className={`block w-full rounded-t-full ${i === best ? 'bg-gradient-to-t from-primary to-[#ec2c7d] shadow-pink' : shades[i]}`}
                style={{ height: `${Math.max(4, Math.round((amount / max) * 100))}%` }} />
            </div>
            <span className="max-w-full break-words text-center text-[10.5px] leading-[1.4] text-faint">
              W{i + 1} · {formatMinor(amount, currency).replace(` ${currency}`, '')}
            </span>
          </div>
        ))}
      </div>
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

  const monthLabel = new Date().toLocaleDateString(
    lang === 'en' ? 'en-GB' : 'my-MM', { month: 'long', year: 'numeric' });
  const categoryName = (id) => (data?.categories || []).find((c) => c.id === id)?.name;

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader title={t('ငွေစာရင်း')} subtitle={monthLabel} />
      <FinanceReport shopId={shopId} currency={cur} />
      {data && <WeeklyIncome transactions={data.transactions} currency={cur} />}
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex min-w-0 items-center gap-2.5 text-[17px] font-extrabold tracking-tight text-ink">
          <span className="icon-circle h-10 w-10 shrink-0 ring-4 ring-primary-soft/60"><IconReceipt className="h-[18px] w-[18px]" /></span>
          <span className="min-w-0 break-words">{t('မကြာသေးမီ လှုပ်ရှားမှု')}</span>
        </h3>
        <a href="#record-transaction"
          className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-[13px] font-bold text-brand transition hover:bg-primary-soft">
          {t('မှတ်တမ်းများ')}
        </a>
      </div>
      <section className="premium-card px-4 py-1">
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (
          <>
            {data.transactions.length === 0 && (
              <div className="py-6 text-center">
                <span className="icon-circle mx-auto mb-3 h-14 w-14 ring-4 ring-primary-soft/60">
                  <IconWallet className="h-6 w-6" />
                </span>
                <p className="text-sm text-muted">{t('မှတ်တမ်း မရှိသေးပါ')}</p>
              </div>
            )}
            <ul className="divide-y divide-line">
              {data.transactions.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-[13px]">
                  <FinIcon direction={item.direction} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold leading-[1.45] text-ink">
                      {item.description
                        || categoryName(item.category_id)
                        || (item.direction === 'income' ? t('ဝင်ငွေ') : t('ထွက်ငွေ'))}
                    </span>
                    <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">
                      {new Date(item.occurred_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'my-MM')}
                      {categoryName(item.category_id) && item.description
                        ? ` · ${categoryName(item.category_id)}` : ''}
                      {' · '}{item.direction === 'income' ? t('ဝင်ငွေ') : t('ထွက်ငွေ')}
                    </span>
                  </span>
                  <span className={`shrink-0 whitespace-nowrap text-right text-sm font-extrabold tabular-nums ${
                    item.direction === 'income' ? 'text-success' : 'text-danger'}`}>
                    {item.direction === 'income' ? '+' : '−'}{formatMinor(item.amount_minor, cur)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <a href="#record-transaction" className={`${btnGhostCls} w-full gap-2`}>
        <IconPlus className="h-[18px] w-[18px]" />
        {t('ဝင်ငွေ သို့မဟုတ် ထွက်ငွေ မှတ်မယ်')}
      </a>
      <section className={`${cardCls} sm:p-5`} id="record-transaction">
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
          <button className={`${btnCls} w-full gap-2 sm:w-auto`} disabled={busy || readOnly}>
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
          <button className={`${btnGhostCls} w-full gap-2 sm:w-auto`} disabled={busy || readOnly}>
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
