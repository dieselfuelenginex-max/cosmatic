import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api, createAttemptKeyTracker, newIdempotencyKey } from '../lib/api.js';
import { formatMinor, parseMajorToMinor } from '../lib/money.js';
import { useI18n } from '../lib/i18n.jsx';
import { productName, variantName } from './Products.jsx';
import {
  Empty, ErrorBox, Field, KpiCard, Loading, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  IconBag, IconChart, IconChevronRight, IconMoney, IconPlus, IconReceipt,
  IconSearch, IconTruck, IconUsers, IconWallet, IconX,
} from '../components/icons.jsx';

export const PAYMENT_METHODS = [
  ['cash', 'ငွေသား'], ['kbzpay', 'KBZPay'], ['wavepay', 'WavePay'],
  ['cb_pay', 'CB Pay'], ['bank_transfer', 'Bank transfer'], ['other', 'အခြား'],
];
// Fulfillment status and payment_status are separate axes and are
// always labelled separately. COD is never "slip verification":
// money is collected on delivery.
const STATUS_MY = {
  draft: 'မူကြမ်း', confirmed: 'အတည်ပြုပြီး', completed: 'ပြီးဆုံး', cancelled: 'ပယ်ဖျက်',
  pending_verification: 'ငွေလွှဲ စစ်ဆေးဆဲ', delivering: 'ပို့ဆောင်ဆဲ',
};
const PAYMENT_STATUS_MY = {
  unpaid: 'မပေးရသေး', partial: 'တစ်စိတ်တစ်ပိုင်း ပေးပြီး', paid: 'ပေးပြီး',
  pending: 'ငွေပေးချေမှု စောင့်ဆိုင်းဆဲ',
  pending_verification: 'ငွေလွှဲ စစ်ဆေးဆဲ',
  refunded: 'ငွေပြန်အမ်းပြီး', partially_refunded: 'တစ်စိတ်တစ်ပိုင်း ပြန်အမ်းပြီး',
  failed: 'ငွေပေးချေမှု မအောင်မြင်',
};

const STATUS_TABS = [
  ['', 'အားလုံး'],
  ['pending_verification', STATUS_MY.pending_verification],
  ['draft', STATUS_MY.draft],
  ['confirmed', STATUS_MY.confirmed],
  ['delivering', STATUS_MY.delivering],
  ['completed', STATUS_MY.completed],
  ['cancelled', STATUS_MY.cancelled],
];
const PAYMENT_METHOD_LABEL = {
  ...Object.fromEntries(PAYMENT_METHODS),
  cod: 'ပစ္စည်းရောက်မှ ငွေချေ (COD)',
};
const PAGE_SIZE = 20;
const statusChip = (st) => (st === 'completed' ? 'bg-success-soft text-success'
  : st === 'cancelled' ? 'bg-danger-soft text-danger'
    : st === 'delivering' || st === 'confirmed' ? 'bg-pending-soft text-ink'
      : 'bg-warning-soft text-warning');
const paymentChip = (st) => (st === 'paid' ? 'bg-success-soft text-success'
  : st === 'partial' ? 'bg-pending-soft text-ink' : 'bg-warning-soft text-warning');

/** Fulfillment chip label, translated when known. */
function useStatusLabel() {
  const { t } = useI18n();
  return (st) => (STATUS_MY[st] ? t(STATUS_MY[st]) : st);
}

/** Payment chip label — COD never reads as slip verification. */
function usePaymentLabel() {
  const { t } = useI18n();
  return (paymentStatus, paymentMethod) => {
    if (paymentMethod === 'cod' && paymentStatus === 'pending_verification') {
      return t('ပစ္စည်းရောက်မှ ငွေချေ (COD)');
    }
    return PAYMENT_STATUS_MY[paymentStatus] ? t(PAYMENT_STATUS_MY[paymentStatus]) : paymentStatus;
  };
}

function SectionHeading({ icon, children }) {
  return (
    <h2 className={`flex items-center gap-2.5 ${sectionTitleCls}`}>
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-tint text-primary">
        {icon}
      </span>
      {children}
    </h2>
  );
}

function SearchInput({ value, onChange, placeholder }) {
  return (
    <div className="relative">
      <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
      <input className={`${inputCls} pl-10`} placeholder={placeholder}
        value={value} onChange={onChange} />
    </div>
  );
}

function OrderList({ shopId, shop }) {
  const { t } = useI18n();
  const statusLabel = useStatusLabel();
  const paymentLabel = usePaymentLabel();
  const [status, setStatus] = useState('');
  const [orders, setOrders] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);

  const fetchPage = useCallback(
    async (offset) => {
      const qs = new URLSearchParams({ limit: PAGE_SIZE, offset });
      if (status) qs.set('status', status);
      return api.get(`/shops/${shopId}/orders?${qs}`);
    },
    [shopId, status],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPage(0);
      setOrders(res.orders);
      setTotal(res.total);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [fetchPage]);

  useEffect(() => { reload(); }, [reload]);

  const loadMore = async () => {
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetchPage(orders.length);
      setOrders((prev) => [...prev, ...res.orders]);
      setTotal(res.total);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingMore(false);
    }
  };

  const visible = orders.filter((o) =>
    `${o.order_number} ${o.customer_name || ''} ${o.customer_phone || ''} ${o.payment_method || ''}`
      .toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <section className={cardCls}>
      <div className="mb-3">
        <SectionHeading icon={<IconReceipt className="h-[18px] w-[18px]" />}>
          {t('Order စာရင်း')}
        </SectionHeading>
      </div>
      <div className="mb-3">
        <SearchInput placeholder={t('Order နံပါတ် / ဝယ်သူ / ဖုန်း ရှာမယ်…')}
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="-mx-1 mb-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
        {STATUS_TABS.map(([value, label]) => (
          <button
            key={value || 'all'}
            type="button"
            onClick={() => setStatus(value)}
            className={
              status === value
                ? 'min-h-11 shrink-0 snap-start whitespace-nowrap rounded-full bg-primary px-3.5 py-2 text-[13px] font-medium text-white'
                : 'min-h-11 shrink-0 snap-start whitespace-nowrap rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] text-muted'
            }
          >
            {t(label)}
          </button>
        ))}
      </div>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && orders.length === 0 && (
        <Empty text={t('Order မရှိသေးပါ')} />
      )}
      {!loading && visible.length > 0 && (
        <>
          <ul className="divide-y divide-line">
            {visible.map((o) => (
              <li key={o.id}>
                <Link
                  to={`/shops/${shopId}/orders/${o.id}`}
                  className="flex min-h-11 items-center gap-2.5 py-3.5 sm:gap-3"
                >
                  <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-control bg-tint text-primary min-[420px]:inline-flex">
                    <IconBag className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">
                      {o.order_number}
                    </span>
                    <span className="block truncate text-[13px] text-muted">
                      {o.customer_name || t('ဝယ်သူ မရွေးထား')}
                      {o.customer_phone ? ` · ${o.customer_phone}` : ''} ·{' '}
                      {new Date(o.created_at).toLocaleDateString()}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted">{t('ပို့ဆောင်မှု')}:</span>
                      <span className={`${chipCls} ${statusChip(o.status)}`}>
                        {statusLabel(o.status)}
                      </span>
                      {o.payment_status && (
                        <>
                          <span className="text-[11px] text-muted">{t('ငွေပေးချေမှု')}:</span>
                          <span className={`${chipCls} ${paymentChip(o.payment_status)}`}>
                            {paymentLabel(o.payment_status, o.payment_method)}
                          </span>
                        </>
                      )}
                      {o.payment_method && (
                        <span className={`${chipCls} bg-tint text-primary`}>
                          {PAYMENT_METHOD_LABEL[o.payment_method]
                            ? t(PAYMENT_METHOD_LABEL[o.payment_method])
                            : o.payment_method}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block whitespace-nowrap text-sm font-semibold text-ink">
                      {formatMinor(o.total_minor, o.currency_code || shop.currency_code)}
                    </span>
                  </span>
                  <IconChevronRight className="hidden h-4 w-4 shrink-0 text-muted sm:block" />
                </Link>
              </li>
            ))}
          </ul>
          {orders.length < total && (
            <button
              type="button"
              className={`${btnGhostCls} mt-3 w-full`}
              disabled={loadingMore}
              onClick={loadMore}
            >
              {loadingMore ? t('ခဏစောင့်ပါ…') : `${t('ထပ်ကြည့်မယ်')} (${orders.length}/${total})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function Orders() {
  const { t } = useI18n();
  const { shopId } = useParams();
  const { shop, readOnly } = useOutletContext();
  const navigate = useNavigate();
  const { loading, data, error, reload } = useLoad(async () => {
    const [products, customers, orders] = await Promise.all([
      api.get(`/shops/${shopId}/products?limit=100`),
      api.get(`/shops/${shopId}/customers?limit=100`),
      api.get(`/shops/${shopId}/orders?limit=100`),
    ]);
    return {
      products: products.products, customers: customers.customers,
      orders: orders.orders,
    };
  }, [shopId]);
  const [customerId, setCustomerId] = useState('');
  const [items, setItems] = useState([{ variantId: '', quantity: 1 }]);
  const [discount, setDiscount] = useState('');
  const [lookupId, setLookupId] = useState('');
  const { busy, error: submitError, run } = useSubmit();
  const attemptKeys = useRef(createAttemptKeyTracker());

  const variants = (data?.products || []).flatMap((p) =>
    (p.variants || []).map((v) => ({
      ...v,
      label: `${productName(p)} — ${variantName(v)} (${formatMinor(v.priceMinor, shop.currency_code)}, ${t('လက်ကျန်')} ${v.quantityOnHand})`,
    })));

  const allOrders = data?.orders || [];
  const countBy = (st) => allOrders.filter((o) => o.status === st).length;

  return (
    <div className="space-y-4">
      <PageHeader title={t('အော်ဒါများ')} subtitle={t('အော်ဒါ စာရင်းနဲ့ ငွေပေးချေမှု')} />
      <div className="grid grid-cols-2 items-stretch gap-3 [&>*:last-child]:col-span-2 min-[560px]:grid-cols-3 min-[560px]:[&>*:last-child]:col-span-1">
        <KpiCard label={t('ငွေလွှဲ စစ်ဆေးဆဲ')}
          value={allOrders.filter((o) => o.status === 'pending_verification' && o.payment_method !== 'cod').length}
          sub={t('အော်ဒါ')}
          icon={<IconWallet className="h-5 w-5" />} />
        <KpiCard label={t('အတည်ပြုပြီး')} value={countBy('confirmed')} sub={t('အော်ဒါ')}
          icon={<IconReceipt className="h-5 w-5" />} />
        <KpiCard label={t('ပြီးဆုံး')} value={countBy('completed')} sub={t('အော်ဒါ')}
          icon={<IconChart className="h-5 w-5" />} />
      </div>
      <OrderList shopId={shopId} shop={shop} />

      <section className={cardCls}>
        <div className="mb-3">
          <SectionHeading icon={<IconSearch className="h-[18px] w-[18px]" />}>
            {t('Order ID နဲ့ ရှာမယ်')}
          </SectionHeading>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => { e.preventDefault(); if (lookupId.trim()) navigate(`/shops/${shopId}/orders/${lookupId.trim()}`); }}
        >
          <div className="min-w-0 flex-1">
            <SearchInput placeholder="Order ID" value={lookupId}
              onChange={(e) => setLookupId(e.target.value)} />
          </div>
          <button className={`${btnGhostCls} shrink-0 whitespace-nowrap px-5`}>{t('ဖွင့်မယ်')}</button>
        </form>
      </section>

      <section className={cardCls}>
        <div className="mb-3">
          <SectionHeading icon={<IconPlus className="h-[18px] w-[18px]" />}>
            {t('Order အသစ် (မူကြမ်း)')}
          </SectionHeading>
        </div>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && variants.length === 0 && <Empty text={t('Variant မရှိသေးပါ — ပစ္စည်းနဲ့ ဈေးနှုန်း အရင် ထည့်ပါ')} />}
        {data && variants.length > 0 && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const discountMinor = discount ? parseMajorToMinor(discount, shop.currency_code) : 0;
              if (discountMinor === null) {
                run(async () => { throw new Error(t('Discount မမှန်ပါ')); });
                return;
              }
              const body = {
                ...(customerId ? { customerId } : {}),
                items: items.filter((i) => i.variantId)
                  .map((i) => ({ variantId: i.variantId, quantity: Number(i.quantity) })),
                discountMinor,
              };
              run(async () => {
                const res = await api.post(`/shops/${shopId}/orders`, body,
                  { idempotencyKey: attemptKeys.current.keyFor(JSON.stringify(body)) });
                attemptKeys.current.reset();
                navigate(`/shops/${shopId}/orders/${res.order.orderId}`);
              });
            }}
          >
            <Field label={t('ဝယ်သူ (မရွေးလည်းရ)')}>
              <select className={inputCls} value={customerId} disabled={readOnly}
                onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">{t('ဝယ်သူ မရွေးထား')}</option>
                {(data.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            {items.map((item, idx) => (
              <div key={idx} className="flex flex-col gap-2 min-[480px]:flex-row">
                <select
                  className={inputCls} required value={item.variantId} disabled={readOnly}
                  onChange={(e) => setItems((arr) => arr.map((it, i) => i === idx ? { ...it, variantId: e.target.value } : it))}
                >
                  <option value="">{t('ပစ္စည်း ရွေးပါ')}</option>
                  {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
                <input
                  className={`${inputCls} shrink-0 min-[480px]:w-24`} type="number" min="1" required
                  value={item.quantity} disabled={readOnly}
                  onChange={(e) => setItems((arr) => arr.map((it, i) => i === idx ? { ...it, quantity: e.target.value } : it))}
                />
              </div>
            ))}
            <button type="button" className={`${btnGhostCls} gap-1.5`} disabled={readOnly}
              onClick={() => setItems((arr) => [...arr, { variantId: '', quantity: 1 }])}>
              <IconPlus className="h-4 w-4" />
              {t('ပစ္စည်း ထပ်ထည့်')}
            </button>
            <Field label={`${t('လျှော့ဈေး')} (${shop.currency_code})`}>
              <input className={inputCls} inputMode="decimal" value={discount} disabled={readOnly}
                onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
            </Field>
            <button className={`${btnCls} w-full gap-1.5 sm:w-auto`} disabled={busy || readOnly}>
              <IconPlus className="h-4 w-4" />
              {t('Order ဆောက်မယ်')}
            </button>
            <SubmitFeedback error={submitError} />
          </form>
        )}
      </section>
    </div>
  );
}

export function OrderDetail() {
  const { t } = useI18n();
  const statusLabel = useStatusLabel();
  const paymentLabel = usePaymentLabel();
  const { shopId, orderId } = useParams();
  const { shop, role, readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/orders/${orderId}`), [shopId, orderId]);
  const { busy, error: submitError, done, run } = useSubmit();
  const [payMethod, setPayMethod] = useState('cash');
  const [payAmount, setPayAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [showSlip, setShowSlip] = useState(false);
  const cur = shop.currency_code;

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { order } = data; const items = data.items || [];
  const payment = data.payment || { status: order.payment_status, netPaidMinor: 0 };
  const customerName = order.customer_name ?? data.customer_name;
  const customerPhone = order.customer_phone ?? data.customer_phone;
  const shippingAddress = order.shipping_address ?? data.shipping_address;
  const customerNote = order.customer_note ?? data.customer_note;
  const paymentMethod = order.payment_method ?? data.payment_method;
  const paymentSlipUrl = order.payment_slip_url ?? data.payment_slip_url;
  const hasCustomerInfo = Boolean(
    customerName || customerPhone || shippingAddress || customerNote || paymentMethod);

  const action = (name, body = {}) => run(async () => {
    await api.post(`/shops/${shopId}/orders/${orderId}/${name}`, body);
    reload();
  }, t('ပြီးပြီ'));

  const patchStatus = (status, reason) => run(async () => {
    await api.patch(`/shops/${shopId}/orders/${orderId}/status`,
      { status, ...(reason ? { reason } : {}) });
    reload();
  }, t('ပြီးပြီ'));

  const cancelWithReason = () => {
    const reason = window.prompt(t('ပယ်ဖျက်ရသည့် အကြောင်းရင်း (မထည့်လည်းရ)'));
    if (reason === null) return; // prompt dismissed
    patchStatus('cancelled', reason.trim() || undefined);
  };

  const paymentMethodOptions = PAYMENT_METHODS.map(([v, label]) => (
    <option key={v} value={v}>{t(label)}</option>
  ));

  return (
    <div className="space-y-4">
      <Link to={`/shops/${shopId}/orders`}
        className="inline-flex items-center gap-1 text-sm font-medium text-brand">
        <IconChevronRight className="h-4 w-4 rotate-180" />
        {t('အော်ဒါ')}
      </Link>
      <section className={cardCls}>
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-tint text-primary">
            <IconReceipt className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className={`${sectionTitleCls} truncate`}>{order.order_number}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
              <span>{t('ပို့ဆောင်မှု')}:</span>
              <span className={`${chipCls} ${statusChip(order.status)}`}>
                {statusLabel(order.status)}
              </span>
              {payment.status && (
                <>
                  <span className="ml-1">{t('ငွေပေးချေမှု')}:</span>
                  <span className={`${chipCls} ${paymentChip(payment.status)}`}>
                    {paymentLabel(payment.status, paymentMethod)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
        <ul className="mt-2 divide-y divide-line text-sm">
          {items.map((it, idx) => (
            <li key={it.id || idx} className="flex items-center justify-between gap-3 py-3">
              <span className="flex min-w-0 items-center gap-2.5 text-ink">
                <IconBag className="h-4 w-4 shrink-0 text-muted" />
                <span className="truncate">
                  {it.product_name_snapshot} — {it.variant_name_snapshot} × {it.quantity}
                </span>
              </span>
              <span className="shrink-0 font-medium text-ink">
                {formatMinor(it.line_total_minor, cur)}
              </span>
            </li>
          ))}
        </ul>
        <dl className="divide-y divide-line border-t border-line text-sm">
          <div className="flex items-center justify-between py-3">
            <dt className="text-muted">{t('စုစုပေါင်း')}</dt>
            <dd className="font-semibold text-ink">{formatMinor(order.total_minor, cur)}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-muted">{t('ပေးပြီး')}</dt>
            <dd className="font-medium text-ink">{formatMinor(payment.netPaidMinor, cur)}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-muted">{t('ကျန်')}</dt>
            <dd className="font-medium text-ink">
              {formatMinor(order.total_minor - payment.netPaidMinor, cur)}
            </dd>
          </div>
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          {order.status === 'pending_verification' && paymentMethod !== 'cod' && (
            <button className={btnCls} disabled={busy || readOnly}
              onClick={() => patchStatus('confirmed')}>
              {t('ငွေလွှဲ အတည်ပြုမယ်')}
            </button>
          )}
          {order.status === 'pending_verification' && paymentMethod === 'cod' && (
            <>
              <span className="w-full text-sm text-muted">
                {t('COD အော်ဒါ — slip စစ်ဆေးရန် မလိုပါ၊ ပစ္စည်းရောက်မှ ငွေကောက်ခံပါ။')}
              </span>
              <button className={btnCls} disabled={busy || readOnly}
                onClick={() => patchStatus('confirmed')}>
                {t('အော်ဒါ အတည်ပြုမယ်')}
              </button>
            </>
          )}
          {order.status === 'draft' && (
            <button className={btnCls} disabled={busy || readOnly} onClick={() => action('confirm')}>
              {t('အတည်ပြု (stock နုတ်မယ်)')}
            </button>
          )}
          {order.status === 'confirmed' && (
            <button className={btnCls} disabled={busy || readOnly}
              onClick={() => patchStatus('delivering')}>
              <IconTruck className="h-4 w-4" />
              {t('ပို့ဆောင်ဆဲ အဖြစ် မှတ်မယ်')}
            </button>
          )}
          {(order.status === 'confirmed' || order.status === 'delivering') && (
            <button className={order.status === 'delivering' ? btnCls : btnGhostCls}
              disabled={busy || readOnly}
              onClick={() => patchStatus('completed')}>
              {t('ပြီးဆုံးအောင် လုပ်မယ်')}
            </button>
          )}
          {order.status === 'draft' && (
            <button className={btnGhostCls} disabled={busy || readOnly}
              onClick={() => {
                const reason = window.prompt(t('ပယ်ဖျက်ရသည့် အကြောင်းရင်း'));
                if (reason) action('cancel', { reason });
              }}>
              {t('ပယ်ဖျက်မယ်')}
            </button>
          )}
          {['pending_verification', 'confirmed', 'delivering'].includes(order.status) && (
            <button className={btnGhostCls} disabled={busy || readOnly} onClick={cancelWithReason}>
              {t('ပယ်ဖျက်မယ်')}
            </button>
          )}
        </div>
        <SubmitFeedback error={submitError} done={done} />
      </section>

      {hasCustomerInfo && (
        <section className={cardCls}>
          <div className="mb-3">
            <SectionHeading icon={<IconUsers className="h-[18px] w-[18px]" />}>
              {t('ဝယ်သူ အချက်အလက်')}
            </SectionHeading>
          </div>
          <dl className="divide-y divide-line text-sm">
            {customerName && (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t('ဝယ်သူ အမည်')}</dt>
                <dd className="text-right font-medium text-ink">{customerName}</dd>
              </div>
            )}
            {customerPhone && (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t('ဖုန်း')}</dt>
                <dd className="text-right font-medium text-ink">{customerPhone}</dd>
              </div>
            )}
            {shippingAddress && (
              <div className="flex items-start justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t('ပို့ဆောင်မည့် လိပ်စာ')}</dt>
                <dd className="text-right font-medium text-ink">{shippingAddress}</dd>
              </div>
            )}
            {customerNote && (
              <div className="flex items-start justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t('မှတ်ချက်')}</dt>
                <dd className="text-right font-medium text-ink">{customerNote}</dd>
              </div>
            )}
            {paymentMethod && (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-muted">{t('ငွေပေးချေနည်း')}</dt>
                <dd>
                  <span className={`${chipCls} bg-tint text-primary`}>
                    {PAYMENT_METHOD_LABEL[paymentMethod]
                      ? t(PAYMENT_METHOD_LABEL[paymentMethod]) : paymentMethod}
                  </span>
                </dd>
              </div>
            )}
          </dl>
          {paymentSlipUrl && paymentMethod !== 'cod' && (
            <button type="button" className={`${btnGhostCls} mt-3`}
              onClick={() => setShowSlip(true)}>
              {t('ငွေလွှဲ slip ကြည့်မယ်')}
            </button>
          )}
        </section>
      )}

      {showSlip && paymentSlipUrl && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4"
          role="dialog" aria-modal="true" aria-label={t('ငွေလွှဲ slip')}>
          <button type="button" aria-label={t('ပိတ်မယ်')}
            className="absolute inset-0 bg-ink/60" onClick={() => setShowSlip(false)} />
          <div className="relative max-h-full w-full max-w-lg rounded-card bg-surface p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className={sectionTitleCls}>{t('ငွေလွှဲ slip')}</h3>
              <button type="button" aria-label={t('ပိတ်မယ်')} onClick={() => setShowSlip(false)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-background">
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <img src={paymentSlipUrl} alt={t('ငွေလွှဲ slip')}
              className="max-h-[75dvh] w-full rounded-control object-contain" />
          </div>
        </div>
      )}

      <section className={cardCls}>
        <div className="mb-3">
          <SectionHeading icon={<IconWallet className="h-[18px] w-[18px]" />}>
            {t('ငွေပေးချေမှု မှတ်တမ်းတင် + ခွဲဝေ')}
          </SectionHeading>
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const amountMinor = parseMajorToMinor(payAmount, cur);
            if (!amountMinor) { run(async () => { throw new Error(t('ပမာဏ မမှန်ပါ')); }); return; }
            run(async () => {
              const recorded = await api.post(`/shops/${shopId}/payments`,
                { paymentMethod: payMethod, amountMinor });
              await api.post(`/shops/${shopId}/payments/${recorded.payment.id}/allocate`,
                { orderId, amountMinor }, { idempotencyKey: newIdempotencyKey() });
              setPayAmount('');
              reload();
            }, t('ငွေပေးချေမှု မှတ်ပြီးပြီ'));
          }}
        >
          <Field label={t('နည်းလမ်း')}>
            <select className={inputCls} value={payMethod} disabled={readOnly}
              onChange={(e) => setPayMethod(e.target.value)}>
              {paymentMethodOptions}
            </select>
          </Field>
          <Field label={`${t('ပမာဏ')} (${cur})`}>
            <input className={inputCls} inputMode="decimal" required value={payAmount} disabled={readOnly}
              onChange={(e) => setPayAmount(e.target.value)} />
          </Field>
          <button className={`${btnCls} gap-1.5`} disabled={busy || readOnly}>
            <IconMoney className="h-4 w-4" />
            {t('မှတ်တမ်းတင်မယ်')}
          </button>
        </form>
      </section>

      <section className={cardCls}>
        <div className="mb-3">
          <SectionHeading icon={<IconMoney className="h-[18px] w-[18px]" />}>
            {t('ငွေပြန်အမ်း (Refund)')}
          </SectionHeading>
        </div>
        {role !== 'OWNER' ? (
          <p className="text-sm text-muted">{t('Refund က ဆိုင်ပိုင်ရှင် (OWNER) ပဲ လုပ်လို့ရတယ်။')}</p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const amountMinor = parseMajorToMinor(refundAmount, cur);
              if (!amountMinor) { run(async () => { throw new Error(t('ပမာဏ မမှန်ပါ')); }); return; }
              run(async () => {
                await api.post(`/shops/${shopId}/orders/${orderId}/refunds`,
                  { amountMinor, refundMethod, reason: refundReason });
                setRefundAmount(''); setRefundReason('');
                reload();
              }, t('Refund မှတ်ပြီးပြီ'));
            }}
          >
            <Field label={t('နည်းလမ်း')}>
              <select className={inputCls} value={refundMethod} disabled={readOnly}
                onChange={(e) => setRefundMethod(e.target.value)}>
                {paymentMethodOptions}
              </select>
            </Field>
            <Field label={`${t('ပမာဏ')} (${cur})`}>
              <input className={inputCls} inputMode="decimal" required value={refundAmount} disabled={readOnly}
                onChange={(e) => setRefundAmount(e.target.value)} />
            </Field>
            <Field label={t('အကြောင်းရင်း')}>
              <input className={inputCls} required maxLength={500} value={refundReason} disabled={readOnly}
                onChange={(e) => setRefundReason(e.target.value)} />
            </Field>
            <button className={btnGhostCls} disabled={busy || readOnly}>{t('Refund မှတ်မယ်')}</button>
          </form>
        )}
      </section>
    </div>
  );
}
