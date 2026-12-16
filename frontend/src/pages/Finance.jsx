import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor, parseMajorToMinor } from '../lib/money.js';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';

export default function Finance() {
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
    (acc, t) => ({ ...acc, [t.direction]: acc[t.direction] + t.amount_minor }),
    { income: 0, expense: 0 },
  );

  return (
    <div className="space-y-4">
      <PageHeader title="ငွေစာရင်း" subtitle="ဝင်ငွေ / ထွက်ငွေ မှတ်တမ်း" />
      {data && (
        <div className="grid grid-cols-3 gap-3">
          <KpiCard label="Income" value={formatMinor(totals.income, cur)} sub="ဝင်ငွေ" />
          <KpiCard label="Expense" value={formatMinor(totals.expense, cur)} sub="ထွက်ငွေ" />
          <KpiCard label="Balance"
            value={formatMinor(totals.income - totals.expense, cur)} sub="လက်ကျန်" />
        </div>
      )}
      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>မှတ်တမ်းများ</h2>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (
          <>
            {data.transactions.length === 0 && <Empty text="မှတ်တမ်း မရှိသေးပါ" />}
            <ul className="divide-y divide-line text-sm">
              {data.transactions.map((t) => (
                <li key={t.id} className="flex justify-between py-2">
                  <span>
                    {t.direction === 'income' ? 'ဝင်ငွေ' : 'ထွက်ငွေ'}
                    {t.description ? ` — ${t.description}` : ''}<br />
                    <span className="text-muted">{new Date(t.occurred_at).toLocaleDateString()}</span>
                  </span>
                  <span className={`font-medium ${t.direction === 'income' ? 'text-success' : 'text-danger'}`}>
                    {t.direction === 'income' ? '+' : '−'}{formatMinor(t.amount_minor, cur)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>မှတ်တမ်း အသစ်</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const amountMinor = parseMajorToMinor(tx.amount, cur);
            if (!amountMinor) { run(async () => { throw new Error('ပမာဏ မမှန်ပါ'); }); return; }
            run(async () => {
              await api.post(`/shops/${shopId}/finance/transactions`, {
                direction: tx.direction,
                amountMinor,
                ...(tx.categoryId ? { categoryId: tx.categoryId } : {}),
                ...(tx.description ? { description: tx.description } : {}),
              });
              setTx({ ...tx, amount: '', description: '' });
              reload();
            }, 'မှတ်ပြီးပြီ');
          }}
        >
          <Field label="အမျိုးအစား">
            <select className={inputCls} value={tx.direction} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, direction: e.target.value, categoryId: '' })}>
              <option value="income">ဝင်ငွေ</option>
              <option value="expense">ထွက်ငွေ</option>
            </select>
          </Field>
          <Field label="Category (မရွေးလည်းရ)">
            <select className={inputCls} value={tx.categoryId} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, categoryId: e.target.value })}>
              <option value="">မရွေးထား</option>
              {(data?.categories || []).filter((c) => c.direction === tx.direction)
                .map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={`ပမာဏ (${cur})`}>
            <input className={inputCls} inputMode="decimal" required value={tx.amount} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, amount: e.target.value })} />
          </Field>
          <Field label="ဖော်ပြချက်">
            <input className={inputCls} maxLength={2000} value={tx.description} disabled={readOnly}
              onChange={(e) => setTx({ ...tx, description: e.target.value })} />
          </Field>
          <button className={btnCls} disabled={busy || readOnly}>မှတ်မယ်</button>
          <SubmitFeedback error={submitError} done={done} />
        </form>
      </section>

      <section className={cardCls}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>Category အသစ်</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.post(`/shops/${shopId}/finance/categories`,
                { name: catName, direction: catDirection });
              setCatName('');
              reload();
            }, 'ထည့်ပြီးပြီ');
          }}
        >
          <Field label="နာမည်">
            <input className={inputCls} required maxLength={200} value={catName} disabled={readOnly}
              onChange={(e) => setCatName(e.target.value)} />
          </Field>
          <Field label="အမျိုးအစား">
            <select className={inputCls} value={catDirection} disabled={readOnly}
              onChange={(e) => setCatDirection(e.target.value)}>
              <option value="income">ဝင်ငွေ</option>
              <option value="expense">ထွက်ငွေ</option>
            </select>
          </Field>
          <button className={btnGhostCls} disabled={busy || readOnly}>Category ထည့်မယ်</button>
        </form>
        <ul className="mt-3 flex flex-wrap gap-2 text-sm">
          {(data?.categories || []).map((c) => (
            <li key={c.id} className={`${chipCls} bg-tint text-primary`}>
              {c.name} ({c.direction === 'income' ? 'ဝင်' : 'ထွက်'})
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
