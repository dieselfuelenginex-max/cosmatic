import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api, createAttemptKeyTracker, newIdempotencyKey } from '../lib/api.js';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from '../lib/money.js';
import {
  claimFromOrder, normalizePaymentHistory, paymentActionPath,
} from '../lib/payment-methods.js';
import { useI18n } from '../lib/i18n.jsx';
import { productName, variantName } from './Products.jsx';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, SubmitFeedback,
  chipCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

/* Pink premium (mockup hifi-mockup-pink-full screens 8-9):
   gradient pill CTA, ghost pill, soft-shadow rounded cards. */
const btnCls =
  'inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 break-words rounded-full '
  + 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] px-4 py-2 text-center text-sm font-bold leading-[1.35] text-white '
  + 'shadow-[0_8px_20px_rgba(216,17,95,0.28)] transition hover:brightness-105 active:scale-[0.99] '
  + 'disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none';
const btnGhostCls =
  'inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 break-words rounded-full '
  + 'border border-line-strong bg-surface px-4 py-2 text-center text-sm font-bold leading-[1.35] text-primary '
  + 'shadow-sm transition hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40';
const cardCls =
  'min-w-0 rounded-[22px] border border-line bg-surface p-4 '
  + 'shadow-[0_12px_32px_rgba(190,40,100,0.09)] sm:p-5';
const inputCls =
  'min-h-[50px] w-full rounded-[16px] border-[1.5px] border-line bg-surface px-4 text-base '
  + 'text-ink shadow-sm placeholder:text-muted focus:border-brand disabled:bg-background';

/** Mockup .tabs/.tab: scrollable pill status tabs, pink active. */
function SegTabs({ tabs, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label}
      className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [mask-image:linear-gradient(90deg,#000_92%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => {
        const active = value === tab.value;
        return (
          <button key={tab.value || 'all'} type="button" role="tab" aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={`flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2.5 text-center text-[13px] leading-[1.45] transition ${
              active
                ? 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] font-extrabold text-white shadow-[0_10px_22px_rgba(216,17,95,0.32)]'
                : 'border border-line bg-surface-2 font-semibold text-muted hover:border-line-strong hover:text-primary'}`}>
            {tab.label}
            {tab.count !== undefined && tab.count > 0 && (
              <span className={`shrink-0 rounded-full px-[7px] text-[11px] font-extrabold leading-[18px] tabular-nums ${
                active ? 'bg-white/25 text-white' : 'bg-primary-soft text-primary'}`}>
                {tab.count}
              </span>
            )}
            {tab.countText && (
              <span className="font-semibold tabular-nums opacity-75">{tab.countText}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
import {
  IconCheck, IconChevronRight, IconCopy, IconImage, IconMoney, IconPlus,
  IconSearch, IconTruck, IconWallet, IconX,
} from '../components/icons.jsx';

export const PAYMENT_METHODS = [
  ['cash', 'ငွေသား'], ['kbzpay', 'KBZPay'], ['wavepay', 'WavePay'],
  ['cb_pay', 'CB Pay'], ['bank_transfer', 'ဘဏ်ငွေလွှဲ'], ['other', 'အခြား'],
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
    : st === 'delivering' || st === 'confirmed' ? 'bg-[#f3e8ff] text-[#6d28d9]'
      : 'bg-warning-soft text-warning');
/* Order vs payment are separate axes and must never read as one
   status: order = filled chip + truck icon, payment = dashed-outline
   chip + wallet icon, both carry their axis label in words. Local
   chip class (not chipCls) so long Burmese labels wrap, not clip. */
const axisChipCls = 'inline-flex max-w-full items-center gap-1.5 break-words rounded-full '
  + 'px-3 py-1.5 text-[11.5px] font-bold leading-[1.45]';
const paymentAxisChip = (st) => 'border-[1.5px] border-dashed bg-surface '
  + (st === 'paid' ? 'border-success text-success'
    : st === 'partial' ? 'border-[#6d28d9] text-[#6d28d9]'
      : 'border-primary text-primary');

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
    <h2 className={`flex min-w-0 items-center gap-3 ${sectionTitleCls}`}>
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,var(--color-primary-soft),var(--color-surface-2))] text-brand shadow-sm">
        {icon}
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </h2>
  );
}

function SearchInput({ value, onChange, placeholder }) {
  return (
    <div className="relative">
      <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-brand" />
      <input
        className="min-h-[52px] w-full rounded-full border-[1.5px] border-line bg-surface pl-11 pr-4 text-base text-ink shadow-[0_10px_26px_rgba(190,40,100,0.08)] placeholder:text-muted focus:border-brand"
        placeholder={placeholder} value={value} onChange={onChange} />
    </div>
  );
}

/** Copy order number with feedback (clipboard + fallback). */
export function OrderIdCopy({ orderNumber, className = '' }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  if (!orderNumber) return null;
  async function copy() {
    let ok = false;
    try { await navigator.clipboard.writeText(orderNumber); ok = true; } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = orderNumber;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        ok = document.execCommand('copy'); ta.remove();
      } catch { ok = false; }
    }
    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); }
  }
  return (
    <button type="button" onClick={copy}
      aria-label={t('Order ID ကူးမယ်')} title={t('Order ID ကူးမယ်')}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-primary-soft hover:text-primary ${className}`}>
      {copied
        ? <IconCheck className="h-[18px] w-[18px] text-brand" />
        : <IconCopy className="h-[18px] w-[18px]" />}
      <span role="status" className="sr-only">{copied ? t('ကူးပြီးပြီ') : ''}</span>
    </button>
  );
}

const AVATAR_TONES = [
  'bg-[#ffd9e7] text-primary-deep', 'bg-[#f3e8ff] text-[#6d28d9]',
  'bg-danger-soft text-danger', 'bg-primary-soft text-primary',
  'bg-[#ffe9f1] text-primary-deep', 'bg-surface-2 text-muted',
];
export function avatarTone(name = '') {
  let hash = 0;
  for (const ch of String(name)) hash = (hash * 31 + ch.codePointAt(0)) % 997;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}
export function Avatar({ name, size = 40 }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full font-extrabold shadow-[0_0_0_4px_var(--color-primary-soft)] ${avatarTone(name)}`}>
      {(name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

function whenLabel(iso, t, lang) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(lang === 'en' ? 'en-GB' : 'my-MM',
    { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (sameDay) return `${t('ယနေ့')} · ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `${t('မနေ့က')} · ${time}`;
  return `${d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'my-MM')} · ${time}`;
}

/** Mockup .progress: Placed → Verify pay → Delivering → Done. */
export function OrderProgress({ status }) {
  const { t } = useI18n();
  if (status === 'cancelled') return null;
  const steps = [t('အော်ဒါတင်ပြီး'), t('ငွေလွှဲ စစ်မယ်'), t('ပို့ဆောင်ဆဲ'), t('ပြီးဆုံး')];
  // Index of the step the order is currently on (4 = all done).
  const now = status === 'completed' ? 4
    : status === 'delivering' || status === 'confirmed' ? 2
      : status === 'pending_verification' ? 1 : 0;
  return (
    <div className="mt-3.5 flex items-start" role="img"
      aria-label={`${t('အော်ဒါ အခြေအနေ')}: ${steps[Math.min(now, 3)]}`}>
      {steps.map((label, i) => (
        <span key={label} className="contents">
          {i > 0 && (
            <span aria-hidden="true"
              className={`mb-5 mt-[10px] h-[3px] flex-1 rounded-full ${i <= now ? 'bg-[linear-gradient(90deg,#f48fb8,#e91e7a)]' : 'bg-line'}`} />
          )}
          <span className="flex w-[54px] shrink-0 flex-col items-center gap-[5px] min-[400px]:w-[58px]">
            <span aria-hidden="true"
              className={`flex h-[24px] w-[24px] items-center justify-center rounded-full border-2 text-[11px] font-extrabold ${
                i < now
                  ? 'border-transparent bg-[linear-gradient(140deg,#ec2c7d,#d8115f)] text-white shadow-[0_6px_14px_rgba(216,17,95,0.32)]'
                  : i === now
                    ? 'border-brand bg-surface shadow-[0_0_0_5px_var(--color-primary-soft)]'
                    : 'border-line bg-surface-2'}`}>
              {i < now && <IconCheck className="h-3 w-3" />}
            </span>
            <span className={`text-center text-[10.5px] leading-[1.25] ${
              i === now ? 'font-extrabold text-primary' : 'font-semibold text-faint'}`}>
              {label}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}

/** Mockup .slip box: slip state in words + View (opens the detail). */
function SlipBox({ order, shopId, currency, claim }) {
  const { t } = useI18n();
  const method = PAYMENT_METHOD_LABEL[order.payment_method]
    ? t(PAYMENT_METHOD_LABEL[order.payment_method]) : order.payment_method;
  if (order.payment_method === 'cod') {
    return (
      <div className="mt-[13px] flex items-center gap-[11px] rounded-[18px] border border-line bg-surface-2 py-[10px] pl-[13px] pr-[9px] text-[12.5px] text-ink">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-surface text-primary shadow-sm">
          <IconMoney className="h-[19px] w-[19px]" />
        </span>
        <span className="min-w-0 flex-1 break-words">
          <b className="block text-[13px]">{t('ပစ္စည်းရောက်မှ ငွေချေ (COD)')}</b>
          <span className="text-muted">{t('slip စစ်ဆေးရန် မလိုပါ')}</span>
        </span>
      </div>
    );
  }
  if (!order.has_payment_slip && !order.payment_slip_url && !claim) return null;
  return (
    <div className="mt-[13px] flex items-center gap-[11px] rounded-[18px] border border-primary-soft bg-primary-soft/50 py-[10px] pl-[13px] pr-[9px] text-[12.5px] text-primary">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-brand">
        <IconImage className="h-[19px] w-[19px]" />
      </span>
      <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
        <b className="block text-[13px]">
          {method} {order.has_payment_slip || order.payment_slip_url
            ? t('slip ပါလာတယ်') : t('ဝယ်သူ တင်ပြထားတဲ့ ငွေလွှဲ')}
        </b>
        <span className="text-muted">
          {claim?.claimedAmountMinor != null
            ? formatMinor(claim.claimedAmountMinor, currency)
            : formatMinor(order.total_minor, currency)} · {t('စစ်ဆေးရန်')}
          {claim?.transactionReference && ` · ${claim.transactionReference}`}
        </span>
      </span>
      <Link to={`/shops/${shopId}/orders/${order.id}`}
        className="flex min-h-11 shrink-0 items-center rounded-full border border-line-strong bg-surface px-3.5 text-[13px] font-extrabold text-primary shadow-sm">
        {t('ကြည့်မယ်')}
      </Link>
    </div>
  );
}

const CLAIM_STATUS_MY = {
  pending: 'ငွေလွှဲ စစ်ဆေးဆဲ', submitted: 'ငွေလွှဲ စစ်ဆေးဆဲ',
  pending_verification: 'ငွေလွှဲ စစ်ဆေးဆဲ',
  verified: 'အတည်ပြုပြီး', approved: 'အတည်ပြုပြီး',
  rejected: 'ငြင်းပယ်ပြီး',
};
const claimStatusLabel = (t, status) => (CLAIM_STATUS_MY[status]
  ? t(CLAIM_STATUS_MY[status]) : status);
const isPendingClaim = (claim, orderStatus) => Boolean(claim)
  && (['pending', 'submitted', 'pending_verification'].includes(claim.status)
    || (!claim.status && orderStatus === 'pending_verification'));

/** Customer transfer claim, as shown in the queue and the detail. */
function ClaimSummary({ claim, currency, compact = false }) {
  const { t, lang } = useI18n();
  if (!claim) return null;
  const rows = [
    [t('တင်ပြထားတဲ့ ပမာဏ'),
      claim.claimedAmountMinor !== null
        ? formatMinor(claim.claimedAmountMinor, currency) : null],
    [t('ငွေလွှဲသူ အမည်'), claim.senderName],
    [t('ငွေလွှဲ အကိုးအကား (transaction ID)'), claim.transactionReference],
    [t('ငွေလွှဲတဲ့ အချိန်'),
      claim.transferredAt ? whenLabel(claim.transferredAt, t, lang) : null],
    [t('အခြေအနေ'), claim.status ? claimStatusLabel(t, claim.status) : null],
    [t('ငြင်းပယ်ရသည့် အကြောင်းရင်း'), claim.reason],
  ].filter(([, value]) => value);
  if (!rows.length) return null;
  return (
    <div className={compact
      ? 'mt-[13px] rounded-[18px] border border-primary-soft bg-primary-soft/50 px-[13px] py-2.5 text-[12.5px]'
      : 'text-sm'}>
      {!compact && (
        <p className="mb-1 font-bold text-ink">{t('ဝယ်သူ တင်ပြထားတဲ့ ငွေလွှဲ')}</p>
      )}
      <dl className="space-y-1">
        {rows.map(([label, value]) => (
          <div key={label}
            className="flex flex-col gap-0.5 min-[480px]:flex-row min-[480px]:items-baseline min-[480px]:justify-between min-[480px]:gap-3">
            <dt className="min-w-0 break-words text-muted">{label}</dt>
            <dd className="min-w-0 break-words font-semibold tabular-nums text-ink [overflow-wrap:anywhere] min-[480px]:text-right">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {claim.requestResubmission && (
        <p className="mt-1.5 font-semibold text-warning">
          {t('ပြန်တင်ရန် တောင်းထားတယ်')}
        </p>
      )}
    </div>
  );
}

function PaymentHistorySection({ history, loadError, loading, currency }) {
  const { t, lang } = useI18n();
  const groups = [
    ['တင်ပြမှုများ', history?.claims || []],
    ['ငွေပေးချေမှုများ', history?.payments || []],
    ['ခွဲဝေမှုများ', history?.allocations || []],
    ['ငွေပြန်အမ်းမှုများ', history?.refunds || []],
  ];
  const hasAny = groups.some(([, rows]) => rows.length > 0);
  const methodLabel = (method) => (method
    ? (PAYMENT_METHOD_LABEL[method] ? t(PAYMENT_METHOD_LABEL[method]) : method)
    : null);
  return (
    <section className={cardCls}>
      <div className="mb-3">
        <SectionHeading icon={<IconWallet className="h-[18px] w-[18px]" />}>
          {t('ငွေပေးချေမှု မှတ်တမ်း')}
        </SectionHeading>
      </div>
      {loading && <p role="status" className="text-sm text-muted">{t('ခဏစောင့်ပါ…')}</p>}
      {!loading && loadError && (
        <p role="alert" className="rounded-[16px] bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
          {t('ငွေပေးချေမှု မှတ်တမ်း ဖတ်မရပါ')}
        </p>
      )}
      {!loading && !loadError && !hasAny && (
        <p className="text-sm text-muted">{t('ငွေပေးချေမှု မှတ်တမ်း မရှိသေးပါ')}</p>
      )}
      {!loading && groups.map(([labelKey, rows]) => (rows.length ? (
        <div key={labelKey} className="mt-3 first:mt-0">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.13em] text-faint">
            {t(labelKey)}
          </p>
          <ul className="divide-y divide-line">
            {rows.map((row, i) => (
              <li key={row.id ?? i}
                className="flex items-baseline justify-between gap-3 py-2.5 text-[13px]">
                <span className="min-w-0 break-words text-muted [overflow-wrap:anywhere]">
                  {[methodLabel(row.method),
                    row.status ? claimStatusLabel(t, row.status) : null,
                    row.transactionReference, row.senderName,
                    row.reason || row.note,
                    (row.transferredAt || row.createdAt)
                      ? whenLabel(row.transferredAt || row.createdAt, t, lang) : null]
                    .filter(Boolean).join(' · ') || '—'}
                  {row.requestResubmission && (
                    <span className="block font-semibold text-warning">
                      {t('ပြန်တင်ရန် တောင်းထားတယ်')}
                    </span>
                  )}
                </span>
                <b className="shrink-0 whitespace-nowrap font-bold tabular-nums text-ink">
                  {row.amountMinor !== null
                    ? formatMinor(row.amountMinor, currency) : '—'}
                </b>
              </li>
            ))}
          </ul>
        </div>
      ) : null))}
    </section>
  );
}

function OrderCard({
  order: o, shopId, shop, readOnly, busy, onPatch,
  onVerifyPayment, onRejectPayment, onCollectCod,
}) {
  const { t, lang } = useI18n();
  const statusLabel = useStatusLabel();
  const paymentLabel = usePaymentLabel();
  const currency = o.currency_code || shop.currency_code;
  const remaining = o.total_minor - (o.net_paid_minor || 0);
  const claim = claimFromOrder(o);
  const methodLabel = o.payment_method
    ? (PAYMENT_METHOD_LABEL[o.payment_method]
      ? t(PAYMENT_METHOD_LABEL[o.payment_method]) : o.payment_method)
    : '';
  const dangerBtn = 'inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 break-words '
    + 'rounded-full border border-danger-soft bg-surface px-4 py-2 text-center text-sm leading-[1.35] '
    + 'font-bold text-danger shadow-sm transition hover:bg-danger-soft/50 '
    + 'disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <article className="rounded-[22px] border border-line bg-[linear-gradient(170deg,var(--color-surface),var(--color-surface-2))] p-4 shadow-[0_14px_34px_rgba(190,40,100,0.11)] transition hover:border-line-strong sm:p-5">
      <div className="flex items-center justify-between gap-2.5">
        <span className="-my-2 flex min-w-0 items-center">
          <Link to={`/shops/${shopId}/orders/${o.id}`}
            className="inline-flex min-h-11 min-w-0 items-center truncate text-[13.5px] font-extrabold tabular-nums text-primary">
            {o.order_number}
          </Link>
          <OrderIdCopy orderNumber={o.order_number} className="-mr-2" />
        </span>
        <span className="shrink-0 whitespace-nowrap text-xs text-faint">
          {whenLabel(o.created_at, t, lang)}
        </span>
      </div>
      <div className="mt-[13px] flex items-center gap-[11px]">
        <Avatar name={o.customer_name || '?'} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-[1.45] text-ink">
            {o.customer_name || t('ဝယ်သူ မရွေးထား')}
          </span>
          <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">
            {[o.customer_phone, o.shipping_address].filter(Boolean).join(' · ') || '—'}
          </span>
        </span>
      </div>
      <OrderProgress status={o.status} />
      <div className="mt-[13px] flex flex-wrap items-center gap-2 border-t border-dashed border-line-strong pt-3.5">
        <span className={`${axisChipCls} ${statusChip(o.status)}`}>
          <IconTruck className="h-3.5 w-3.5 shrink-0" />
          {t('အော်ဒါ အခြေအနေ')} · {statusLabel(o.status)}
        </span>
        {o.payment_status && (
          <span className={`${axisChipCls} ${paymentAxisChip(o.payment_status)}`}>
            <IconWallet className="h-3.5 w-3.5 shrink-0" />
            {t('ငွေပေးချေမှု')} · {paymentLabel(o.payment_status, o.payment_method)}
          </span>
        )}
        {methodLabel && (
          <span className={`${axisChipCls} border border-line bg-surface-2 text-muted`}>
            {t('ငွေပေးချေနည်း')} · {methodLabel}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex flex-col gap-[7px] text-[13px] text-muted">
        {(o.net_paid_minor || 0) > 0 && (
          <p className="flex justify-between gap-3.5">
            <span className="min-w-0 break-words">{t('ပေးပြီး')}</span>
            <b className="whitespace-nowrap font-semibold tabular-nums text-ink">
              {formatMinor(o.net_paid_minor, currency)}
            </b>
          </p>
        )}
      </div>
      <SlipBox order={o} shopId={shopId} currency={currency} claim={claim} />
      {o.payment_method !== 'cod' && claim && (
        <ClaimSummary claim={claim} currency={currency} compact />
      )}
      <div className="mt-3.5 flex items-baseline justify-between gap-3">
        <span className="min-w-0 break-words text-[12.5px] text-muted">
          {remaining > 0 && remaining !== o.total_minor
            ? `${t('ကျန်')} ${formatMinor(remaining, currency)} · ${t('စုစုပေါင်း')}`
            : t('စုစုပေါင်း')}
        </span>
        <span className="shrink-0 whitespace-nowrap text-[21px] font-extrabold tabular-nums text-primary">
          {formatMinor(o.total_minor, currency)}
        </span>
      </div>
      {o.status === 'pending_verification' && o.payment_method !== 'cod' ? (
        <>
          <div className="mt-[13px] grid grid-cols-[1fr_1.6fr] gap-2.5">
            <button type="button" className={dangerBtn} disabled={busy || readOnly}
              onClick={() => onRejectPayment(o, claim)}>
              {t('ငွေလွှဲ ငြင်းပယ်မယ်')}
            </button>
            {claim?.claimedAmountMinor != null && claim.claimedAmountMinor > remaining ? (
              <Link to={`/shops/${shopId}/orders/${o.id}`} className={btnCls}>
                {t('စစ်ဆေးရန် ဖွင့်မယ်')}
              </Link>
            ) : (
              <button type="button" className={btnCls} disabled={busy || readOnly}
                onClick={() => onVerifyPayment(o, claim)}>
                {t('ငွေလွှဲ အတည်ပြုမယ်')}
              </button>
            )}
          </div>
          <Link to={`/shops/${shopId}/orders/${o.id}`}
            className={`${btnGhostCls} mt-2.5 w-full`}>
            {t('စစ်ဆေးရန် ဖွင့်မယ်')}
            <IconChevronRight className="h-4 w-4" />
          </Link>
        </>
      ) : o.status === 'pending_verification' ? (
        <div className="mt-[13px] grid grid-cols-[1fr_1.6fr] gap-2.5">
          <button type="button" className={dangerBtn} disabled={busy || readOnly}
            onClick={() => onPatch(o, 'cancelled')}>
            {t('ပယ်ဖျက်မယ်')}
          </button>
          <button type="button" className={btnCls} disabled={busy || readOnly}
            onClick={() => onPatch(o, 'confirmed')}>
            {t('အော်ဒါ အတည်ပြုမယ်')}
          </button>
        </div>
      ) : o.status === 'confirmed' || o.status === 'delivering' ? (
        <>
          <div className="mt-[13px] grid grid-cols-[1fr_1.6fr] gap-2.5">
            <Link to={`/shops/${shopId}/orders/${o.id}`} className={btnGhostCls}>
              {t('အသေးစိတ်')}
            </Link>
            <button type="button" className={btnCls} disabled={busy || readOnly}
              onClick={() => onPatch(o, o.status === 'confirmed' ? 'delivering' : 'completed')}>
              {o.status === 'confirmed' ? t('ပို့ဆောင်ဆဲ အဖြစ် မှတ်မယ်') : t('ပြီးဆုံးအောင် လုပ်မယ်')}
            </button>
          </div>
          {o.payment_method === 'cod' && remaining > 0 && (
            <button type="button" className={`${btnGhostCls} mt-2.5 w-full`}
              disabled={busy || readOnly} onClick={() => onCollectCod(o)}>
              <IconMoney className="h-4 w-4" />
              {t('COD ငွေ ကောက်ခံမယ်')} · {formatMinor(remaining, currency)}
            </button>
          )}
        </>
      ) : (
        <Link to={`/shops/${shopId}/orders/${o.id}`}
          className={`${btnGhostCls} mt-[13px] w-full`}>
          {t('အသေးစိတ် ကြည့်မယ်')}
          <IconChevronRight className="h-4 w-4" />
        </Link>
      )}
    </article>
  );
}

function OrderList({ shopId, shop, readOnly, counts }) {
  const { t } = useI18n();
  const [status, setStatus] = useState('pending_verification');
  const [orders, setOrders] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [error, setError] = useState(null);
  // Searching must look across ALL statuses: a completed order
  // searched from the "to verify" tab previously showed empty
  // because only that tab's orders were ever fetched.
  const searching = debouncedSearch.trim().length > 0;
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);
  const { busy, error: actionError, done, run } = useSubmit();

  const fetchPage = useCallback(
    async (offset) => {
      const qs = new URLSearchParams({ limit: PAGE_SIZE, offset });
      if (status && !searching) qs.set('status', status);
      if (searching) qs.set('limit', 100);
      return api.get(`/shops/${shopId}/orders?${qs}`);
    },
    [shopId, status, searching],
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

  // Same status endpoint the order detail uses — no new logic.
  function patchOrder(order, next) {
    let reason;
    if (next === 'cancelled') {
      reason = window.prompt(t('ပယ်ဖျက်ရသည့် အကြောင်းရင်း (မထည့်လည်းရ)'));
      if (reason === null) return;
    }
    run(async () => {
      await api.patch(`/shops/${shopId}/orders/${order.id}/status`,
        { status: next, ...(reason?.trim() ? { reason: reason.trim() } : {}) });
      reload();
    }, t('ပြီးပြီ'));
  }

  // Payment verification queue actions (detail has the full forms;
  // overpayment claims are routed there for a resolution choice).
  function verifyPayment(order, claim) {
    const remainingMinor = order.total_minor - (order.net_paid_minor || 0);
    run(async () => {
      await api.post(paymentActionPath(shopId, order.id, 'verify'), {
        verifiedAmountMinor: claim?.claimedAmountMinor ?? remainingMinor,
        note: null, overpaymentResolution: null,
      });
      reload();
    }, t('ငွေလွှဲ အတည်ပြုပြီးပြီ'));
  }
  function rejectPayment(order) {
    const reason = window.prompt(t('ငြင်းပယ်ရသည့် အကြောင်းရင်း'));
    if (!reason?.trim()) return;
    const requestResubmission = window.confirm(t('ဝယ်သူကို ပြန်တင်ခိုင်းမယ်'));
    run(async () => {
      await api.post(paymentActionPath(shopId, order.id, 'reject'),
        { reason: reason.trim(), requestResubmission });
      reload();
    }, t('ငွေလွှဲ ငြင်းပယ်ပြီးပြီ'));
  }
  function collectCod(order) {
    const collectedAmountMinor = order.total_minor - (order.net_paid_minor || 0);
    run(async () => {
      await api.post(paymentActionPath(shopId, order.id, 'collect-cod'),
        { collectedAmountMinor });
      reload();
    }, t('COD ငွေ ကောက်ခံပြီးပြီ'));
  }

  const visible = orders.filter((o) =>
    `${o.order_number} ${o.customer_name || ''} ${o.customer_phone || ''} ${o.payment_method || ''}`
      .toLowerCase().includes(search.trim().toLowerCase()));
  const tabs = STATUS_TABS.map(([value, label]) => ({
    value,
    label: value === 'pending_verification' ? t('စစ်ဆေးရန်') : t(label),
    count: counts?.[value || 'all'],
  }));
  // Mockup order: To verify, Delivering, All first; the rest follow.
  const orderedTabs = [
    ...tabs.filter((tab) => ['pending_verification', 'delivering', ''].includes(tab.value)),
    ...tabs.filter((tab) => !['pending_verification', 'delivering', ''].includes(tab.value)),
  ];

  return (
    <section className="space-y-3">
      <SearchInput placeholder={t('Order နံပါတ် / ဝယ်သူ / ဖုန်း ရှာမယ်…')}
        value={search} onChange={(e) => setSearch(e.target.value)} />
      <SegTabs tabs={orderedTabs} value={searching ? '' : status}
        onChange={(v) => { setSearch(''); setDebouncedSearch(''); setStatus(v); }}
        label={t('အော်ဒါ အခြေအနေ')} />
      <SubmitFeedback error={actionError} done={done} />
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!loading && !error && visible.length === 0 && (
        <Empty text={orders.length === 0 ? t('Order မရှိသေးပါ') : t('ရှာတွေ့တဲ့ Order မရှိပါ')} />
      )}
      {!loading && visible.length > 0 && (
        <>
          <div className="grid items-start gap-3.5 lg:grid-cols-2">
            {visible.map((o) => (
              <OrderCard key={o.id} order={o} shopId={shopId} shop={shop}
                readOnly={readOnly} busy={busy} onPatch={patchOrder}
                onVerifyPayment={verifyPayment} onRejectPayment={rejectPayment}
                onCollectCod={collectCod} />
            ))}
          </div>
          {orders.length < total && (
            <button
              type="button"
              className={`${btnGhostCls} w-full`}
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
  const counts = { all: allOrders.length };
  for (const o of allOrders) counts[o.status] = (counts[o.status] || 0) + 1;
  const attention = allOrders.filter(
    (o) => o.status === 'pending_verification' && o.payment_method !== 'cod').length;

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader title={(
          <span className="inline-flex items-center gap-3">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#ec2c7d,#8e1245)] text-white shadow-[0_12px_26px_rgba(216,17,95,0.32)]">
              <IconTruck className="h-5 w-5" />
            </span>
            {t('အော်ဒါများ')}
          </span>
        )}
        subtitle={data
          ? (attention > 0
            ? `${attention} ${t('ခု ယနေ့ ဂရုစိုက်ရန် လိုတယ်')}`
            : t('အော်ဒါ စာရင်းနဲ့ ငွေပေးချေမှု'))
          : t('အော်ဒါ စာရင်းနဲ့ ငွေပေးချေမှု')} />
      <OrderList shopId={shopId} shop={shop} readOnly={readOnly} counts={counts} />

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
          <button className={`${btnGhostCls} shrink-0`}>{t('ဖွင့်မယ်')}</button>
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
            <button type="button" className={`${btnGhostCls} gap-2`} disabled={readOnly}
              onClick={() => setItems((arr) => [...arr, { variantId: '', quantity: 1 }])}>
              <IconPlus className="h-4 w-4" />
              {t('ပစ္စည်း ထပ်ထည့်')}
            </button>
            <Field label={`${t('လျှော့ဈေး')} (${shop.currency_code})`}>
              <input className={inputCls} inputMode="decimal" value={discount} disabled={readOnly}
                onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
            </Field>
            <button className={`${btnCls} w-full gap-2 sm:w-auto`} disabled={busy || readOnly}>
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
  const { t, lang } = useI18n();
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
  // Payment claim + history (separate endpoint; a failure there must
  // not break the order detail, so it is captured, not thrown).
  const paymentLoad = useLoad(
    () => api.get(`/shops/${shopId}/orders/${orderId}/payment`)
      .then((res) => ({ res, loadError: null }))
      .catch((err) => ({ res: null, loadError: err })),
    [shopId, orderId]);
  const [verifyAmount, setVerifyAmount] = useState('');
  const [verifyTouched, setVerifyTouched] = useState(false);
  const [verifyNote, setVerifyNote] = useState('');
  const [overpaymentResolution, setOverpaymentResolution] = useState('refund');
  const [rejectReason, setRejectReason] = useState('');
  const [requestResubmission, setRequestResubmission] = useState(true);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectTouched, setCollectTouched] = useState(false);
  const cur = shop.currency_code;

  // Prefill verify/collect amounts from the claim / amount still due
  // until the owner edits them.
  useEffect(() => {
    if (!data?.order) return;
    const history = normalizePaymentHistory(paymentLoad.data?.res);
    const claim = history.claim || claimFromOrder(data.order);
    const netPaid = data.payment?.netPaidMinor ?? data.order.net_paid_minor ?? 0;
    const remainingMinor = Math.max(0, data.order.total_minor - netPaid);
    if (!verifyTouched) {
      setVerifyAmount(minorToMajorInput(
        claim?.claimedAmountMinor ?? remainingMinor, cur));
    }
    if (!collectTouched) {
      setCollectAmount(minorToMajorInput(remainingMinor, cur));
    }
  }, [data, paymentLoad.data, cur, verifyTouched, collectTouched]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { order } = data; const items = data.items || [];
  const payment = data.payment || { status: order.payment_status, netPaidMinor: 0 };
  const customerName = order.customer_name ?? data.customer_name;
  const customerPhone = order.customer_phone ?? data.customer_phone;
  const shippingAddress = order.shipping_address ?? data.shipping_address;
  const customerNote = order.customer_note ?? data.customer_note;
  const paymentMethod = order.payment_method ?? data.payment_method;
  const paymentHistory = normalizePaymentHistory(paymentLoad.data?.res);
  const claim = paymentHistory.claim || claimFromOrder(order);
  const paymentSlipUrl = order.payment_slip_url ?? data.payment_slip_url
    ?? claim?.slipUrl;
  const netPaidMinor = payment.netPaidMinor ?? order.net_paid_minor ?? 0;
  const remainingMinor = Math.max(0, order.total_minor - netPaidMinor);
  const isTransfer = Boolean(paymentMethod) && paymentMethod !== 'cod';
  // Legacy slip orders may have no claim row yet — still verifiable.
  const pendingClaim = isTransfer
    && (order.status === 'pending_verification' || isPendingClaim(claim, order.status))
    && order.status !== 'cancelled' && order.status !== 'completed';
  const verifiedMinor = parseMajorToMinor(verifyAmount, cur);
  const isOverpayment = verifiedMinor !== null && verifiedMinor > remainingMinor;
  const canCollectCod = paymentMethod === 'cod' && remainingMinor > 0
    && ['confirmed', 'delivering', 'completed'].includes(order.status);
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

  const reloadAll = () => { reload(); paymentLoad.reload(); };
  const verifyPayment = () => {
    if (!verifiedMinor || verifiedMinor <= 0) {
      run(async () => { throw new Error(t('အတည်ပြုမည့် ပမာဏ မှန်မှန် ထည့်ပါ')); });
      return;
    }
    run(async () => {
      await api.post(paymentActionPath(shopId, orderId, 'verify'), {
        verifiedAmountMinor: verifiedMinor,
        note: verifyNote.trim() || null,
        overpaymentResolution: isOverpayment ? overpaymentResolution : null,
      });
      setVerifyNote('');
      reloadAll();
    }, t('ငွေလွှဲ အတည်ပြုပြီးပြီ'));
  };
  const rejectPayment = () => {
    if (!rejectReason.trim()) {
      run(async () => { throw new Error(t('ငြင်းပယ်ရသည့် အကြောင်းရင်း ထည့်ပါ')); });
      return;
    }
    run(async () => {
      await api.post(paymentActionPath(shopId, orderId, 'reject'),
        { reason: rejectReason.trim(), requestResubmission });
      setRejectReason('');
      reloadAll();
    }, t('ငွေလွှဲ ငြင်းပယ်ပြီးပြီ'));
  };
  const collectCod = () => {
    const collectedAmountMinor = parseMajorToMinor(collectAmount, cur);
    if (!collectedAmountMinor || collectedAmountMinor <= 0) {
      run(async () => { throw new Error(t('ကောက်ခံမည့် ပမာဏ မှန်မှန် ထည့်ပါ')); });
      return;
    }
    run(async () => {
      await api.post(paymentActionPath(shopId, orderId, 'collect-cod'),
        { collectedAmountMinor });
      reloadAll();
    }, t('COD ငွေ ကောက်ခံပြီးပြီ'));
  };

  const paymentMethodOptions = PAYMENT_METHODS.map(([v, label]) => (
    <option key={v} value={v}>{t(label)}</option>
  ));

  const groupCap = 'mb-[-8px] ml-1 text-[11px] font-bold uppercase tracking-[0.13em] text-faint';
  const kv = 'flex items-baseline justify-between gap-3 border-b border-line py-3 text-[13.5px] last:border-b-0';
  const dangerBtn = 'inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 break-words '
    + 'rounded-full border border-danger-soft bg-surface px-4 py-2 text-center text-sm leading-[1.35] '
    + 'font-bold text-danger shadow-sm transition hover:bg-danger-soft/50 '
    + 'disabled:cursor-not-allowed disabled:opacity-40';
  const methodLabel = paymentMethod
    ? (PAYMENT_METHOD_LABEL[paymentMethod]
      ? t(PAYMENT_METHOD_LABEL[paymentMethod]) : paymentMethod)
    : '';

  return (
    <div className="min-w-0 space-y-5">
      {/* Screen 11 backbar: round back, title + id meta, status chip. */}
      <div className="flex min-h-11 items-center gap-2">
        <Link to={`/shops/${shopId}/orders`} aria-label={t('အော်ဒါ')}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-brand shadow-[0_8px_20px_rgba(190,40,100,0.12)] transition hover:bg-surface-2">
          <IconChevronRight className="h-5 w-5 rotate-180" />
        </Link>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold leading-[1.45] text-ink">
            {t('အော်ဒါ အသေးစိတ်')}
          </span>
          <span className="flex min-w-0 items-center gap-0.5 text-xs leading-[1.5] text-muted">
            <span className="truncate tabular-nums">
              {order.order_number} · {whenLabel(order.created_at, t, lang)}
            </span>
            <OrderIdCopy orderNumber={order.order_number} className="-my-2" />
          </span>
        </span>
        <span className={`${axisChipCls} shrink-0 ${statusChip(order.status)}`}>
          <IconTruck className="h-3.5 w-3.5 shrink-0" />
          {statusLabel(order.status)}
        </span>
      </div>

      {order.status !== 'cancelled' && (
        <section className="rounded-[22px] border border-line bg-[linear-gradient(170deg,var(--color-surface),var(--color-surface-2))] p-[18px] pt-1 shadow-[0_12px_32px_rgba(190,40,100,0.09)]">
          <OrderProgress status={order.status} />
        </section>
      )}

      {hasCustomerInfo && (
        <>
          <p className={groupCap}>{t('ဝယ်သူ')}</p>
          <section className="rounded-[22px] border border-line bg-surface p-4 shadow-[0_12px_32px_rgba(190,40,100,0.09)] sm:p-[18px]">
            <div className="flex items-center gap-3.5">
              <Avatar name={customerName || '?'} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-semibold leading-[1.4] text-ink">
                  {customerName || t('ဝယ်သူ မရွေးထား')}
                </span>
                <span className="block truncate text-[13px] leading-[1.55] text-muted">
                  {[customerPhone, methodLabel].filter(Boolean).join(' · ') || '—'}
                </span>
              </span>
            </div>
            {payment.status && (
              <div className="mt-3 flex flex-wrap gap-2">
                <span className={`${axisChipCls} ${paymentAxisChip(payment.status)}`}>
                  <IconWallet className="h-3.5 w-3.5 shrink-0" />
                  {t('ငွေပေးချေမှု')} · {paymentLabel(payment.status, paymentMethod)}
                </span>
                <span className={`${axisChipCls} ${statusChip(order.status)}`}>
                  <IconTruck className="h-3.5 w-3.5 shrink-0" />
                  {t('အော်ဒါ အခြေအနေ')} · {statusLabel(order.status)}
                </span>
              </div>
            )}
            {(shippingAddress || customerNote) && (
              <p className="mt-3.5 text-[13.5px] leading-[1.65] text-muted">
                {shippingAddress}
                {shippingAddress && customerNote && <br />}
                {customerNote && <>“{customerNote}”</>}
              </p>
            )}
            {customerPhone && (
              <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                <a href={`tel:${customerPhone}`} className={`${btnGhostCls} min-h-11 text-sm`}>
                  {t('ဖုန်းခေါ်မယ်')}
                </a>
                <a href={`sms:${customerPhone}`} className={`${btnGhostCls} min-h-11 text-sm`}>
                  {t('စာပို့မယ်')}
                </a>
              </div>
            )}
          </section>
        </>
      )}

      <p className={groupCap}>{t('ပစ္စည်းများနှင့် ငွေပေးချေမှု')}</p>
      <section className="rounded-[22px] border border-line bg-surface px-[18px] py-1.5 shadow-[0_12px_32px_rgba(190,40,100,0.09)]">
        <dl>
          {items.map((it, idx) => (
            <div key={it.id || idx} className={kv}>
              <dt className="min-w-0 break-words text-muted">
                {it.product_name_snapshot} — {it.variant_name_snapshot} × {it.quantity}
              </dt>
              <dd className="shrink-0 whitespace-nowrap font-bold tabular-nums text-ink">
                {formatMinor(it.line_total_minor, cur)}
              </dd>
            </div>
          ))}
          {order.subtotal_minor != null && order.subtotal_minor !== order.total_minor && (
            <div className={kv}>
              <dt className="text-muted">{t('ပစ္စည်းဖိုး')}</dt>
              <dd className="font-bold tabular-nums text-ink">
                {formatMinor(order.subtotal_minor, cur)}
              </dd>
            </div>
          )}
          {order.discount_minor > 0 && (
            <div className={kv}>
              <dt className="text-muted">{t('လျှော့ဈေး')}</dt>
              <dd className="font-bold tabular-nums text-danger">
                −{formatMinor(order.discount_minor, cur)}
              </dd>
            </div>
          )}
          <div className={kv}>
            <dt className="text-muted">{t('စုစုပေါင်း')}</dt>
            <dd className="text-[17px] font-extrabold tabular-nums text-primary">
              {formatMinor(order.total_minor, cur)}
            </dd>
          </div>
          <div className={kv}>
            <dt className="text-muted">{t('ပေးပြီး')}</dt>
            <dd className="font-bold tabular-nums text-ink">
              {formatMinor(payment.netPaidMinor, cur)}
            </dd>
          </div>
          <div className={kv}>
            <dt className="text-muted">{t('ကျန်')}</dt>
            <dd className="font-bold tabular-nums text-ink">
              {formatMinor(order.total_minor - payment.netPaidMinor, cur)}
            </dd>
          </div>
          {methodLabel && (
            <div className={kv}>
              <dt className="text-muted">{t('ငွေပေးချေနည်း')}</dt>
              <dd>
                <span className={`${chipCls} bg-tint text-primary`}>{methodLabel}</span>
              </dd>
            </div>
          )}
        </dl>
      </section>

      {paymentMethod === 'cod' && order.status === 'pending_verification' && (
        <p className="rounded-[18px] border border-line bg-surface-2 px-4 py-3.5 text-sm text-muted">
          {t('COD အော်ဒါ — slip စစ်ဆေးရန် မလိုပါ၊ ပစ္စည်းရောက်မှ ငွေကောက်ခံပါ။')}
        </p>
      )}
      {paymentSlipUrl && paymentMethod !== 'cod' && (
        <div className="flex items-center gap-[11px] rounded-[18px] border border-primary-soft bg-primary-soft/50 py-[10px] pl-[13px] pr-[9px] text-[12.5px] text-primary">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-brand">
            <IconImage className="h-[19px] w-[19px]" />
          </span>
          <span className="min-w-0 flex-1 break-words">
            <b className="block text-[13px]">{t('ငွေလွှဲ slip')}</b>
            <span className="text-muted">
              {methodLabel} · {formatMinor(order.total_minor, cur)} · {t('နှိပ်ပြီး ကြည့်ပါ')}
            </span>
          </span>
          <button type="button" onClick={() => setShowSlip(true)}
            className="flex min-h-11 shrink-0 items-center rounded-full border border-line-strong bg-surface px-3.5 text-[13px] font-extrabold text-primary shadow-sm">
            {t('ကြည့်မယ်')}
          </button>
        </div>
      )}

      {isTransfer && (claim || order.status === 'pending_verification') && (
        <section className={cardCls}>
          <div className="mb-3">
            <SectionHeading icon={<IconWallet className="h-[18px] w-[18px]" />}>
              {t('ငွေလွှဲ စစ်ဆေးမှု')}
            </SectionHeading>
          </div>
          {claim
            ? <ClaimSummary claim={claim} currency={cur} />
            : (
              <p className="text-sm text-muted">
                {t('ငွေပေးချေမှု မှတ်တမ်း မရှိသေးပါ')}
              </p>
            )}
          <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-sm">
            <span className="text-muted">{t('ပေးချေရမည့် ကျန်ငွေ')}</span>
            <b className="font-extrabold tabular-nums text-ink">
              {formatMinor(remainingMinor, cur)}
            </b>
          </div>
          {pendingClaim && (
            <div className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={`${t('အတည်ပြုမည့် ပမာဏ')} (${cur})`}>
                  <input className={inputCls} inputMode="decimal" required
                    value={verifyAmount} disabled={readOnly}
                    onChange={(e) => { setVerifyAmount(e.target.value); setVerifyTouched(true); }} />
                </Field>
                <Field label={t('မှတ်ချက် (မထည့်လည်းရ)')}>
                  <input className={inputCls} value={verifyNote} disabled={readOnly}
                    onChange={(e) => setVerifyNote(e.target.value)} />
                </Field>
              </div>
              {isOverpayment && (
                <div className="rounded-[18px] border border-warning-soft bg-warning-soft/60 px-4 py-3.5">
                  <p className="text-sm font-bold text-warning">
                    {t('ပိုလွှဲထားတဲ့ ငွေ')}: {formatMinor(verifiedMinor - remainingMinor, cur)}
                  </p>
                  <div className="mt-2.5">
                    <Field label={t('ပိုငွေကို ဘယ်လို လုပ်မလဲ')}>
                      <select className={inputCls} value={overpaymentResolution}
                        disabled={readOnly}
                        onChange={(e) => setOverpaymentResolution(e.target.value)}>
                        <option value="refund">{t('ပိုငွေ ပြန်အမ်းမယ်')}</option>
                        <option value="store_credit">{t('ပိုငွေကို ဆိုင်ခရက်ဒစ် အဖြစ် ထားမယ်')}</option>
                        <option value="apply_to_order">{t('ပိုငွေကို အော်ဒါမှာ ထည့်သွင်းမယ်')}</option>
                      </select>
                    </Field>
                  </div>
                </div>
              )}
              {verifiedMinor !== null && verifiedMinor > 0
                && verifiedMinor < remainingMinor && (
                <p className="text-sm font-semibold text-warning">
                  {t('တစ်စိတ်တစ်ပိုင်းသာ အတည်ပြုဖြစ်မယ် — ကျန်ငွေ ရှိနေပါမယ်')}
                </p>
              )}
              <button type="button" className={`${btnCls} w-full sm:w-auto`}
                disabled={busy || readOnly} onClick={verifyPayment}>
                <IconCheck className="h-4 w-4" />
                {t('ငွေလွှဲ အတည်ပြုမယ်')}
              </button>
              <div className="space-y-3 border-t border-line pt-4">
                <Field label={t('ငြင်းပယ်ရသည့် အကြောင်းရင်း')}>
                  <input className={inputCls} required maxLength={500}
                    value={rejectReason} disabled={readOnly}
                    onChange={(e) => setRejectReason(e.target.value)} />
                </Field>
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink">
                  <input type="checkbox" className="h-5 w-5 shrink-0"
                    checked={requestResubmission} disabled={readOnly}
                    onChange={(e) => setRequestResubmission(e.target.checked)} />
                  {t('ဝယ်သူကို ပြန်တင်ခိုင်းမယ်')}
                </label>
                <button type="button" className={`${dangerBtn} w-full sm:w-auto`}
                  disabled={busy || readOnly} onClick={rejectPayment}>
                  <IconX className="h-4 w-4" />
                  {t('ငွေလွှဲ ငြင်းပယ်မယ်')}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {canCollectCod && (
        <section className={cardCls}>
          <div className="mb-3">
            <SectionHeading icon={<IconMoney className="h-[18px] w-[18px]" />}>
              {t('COD ငွေ ကောက်ခံမယ်')}
            </SectionHeading>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted">{t('ပေးချေရမည့် ကျန်ငွေ')}</span>
            <b className="font-extrabold tabular-nums text-ink">
              {formatMinor(remainingMinor, cur)}
            </b>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={`${t('ကောက်ခံမည့် ပမာဏ')} (${cur})`}>
              <input className={inputCls} inputMode="decimal" required
                value={collectAmount} disabled={readOnly}
                onChange={(e) => { setCollectAmount(e.target.value); setCollectTouched(true); }} />
            </Field>
            <div className="flex items-end">
              <button type="button" className={`${btnGhostCls} w-full sm:w-auto`}
                disabled={readOnly}
                onClick={() => {
                  setCollectAmount(minorToMajorInput(remainingMinor, cur));
                  setCollectTouched(true);
                }}>
                {t('အပြည့်အဝ ကောက်ခံမယ်')} · {formatMinor(remainingMinor, cur)}
              </button>
            </div>
          </div>
          <button type="button" className={`${btnCls} mt-4 w-full sm:w-auto`}
            disabled={busy || readOnly} onClick={collectCod}>
            <IconMoney className="h-4 w-4" />
            {t('COD ငွေ ကောက်ခံမယ်')}
          </button>
        </section>
      )}

      {/* Decision row: Reject outweighs nothing, Confirm wins the eye. */}
      {order.status === 'pending_verification' && paymentMethod === 'cod' && (
        <div className="grid grid-cols-[1fr_1.6fr] gap-2.5">
          <button type="button" className={dangerBtn} disabled={busy || readOnly}
            onClick={cancelWithReason}>
            {t('ပယ်ဖျက်မယ်')}
          </button>
          <button type="button" className={btnCls} disabled={busy || readOnly}
            onClick={() => patchStatus('confirmed')}>
            {t('အော်ဒါ အတည်ပြုမယ်')}
          </button>
        </div>
      )}
      {order.status === 'pending_verification' && paymentMethod !== 'cod' && (
        <button type="button" className={`${dangerBtn} w-full sm:w-auto`}
          disabled={busy || readOnly} onClick={cancelWithReason}>
          {t('ပယ်ဖျက်မယ်')}
        </button>
      )}
      {order.status === 'draft' && (
        <div className="grid grid-cols-[1fr_1.6fr] gap-2.5">
          <button type="button" className={dangerBtn} disabled={busy || readOnly}
            onClick={() => {
              const reason = window.prompt(t('ပယ်ဖျက်ရသည့် အကြောင်းရင်း'));
              if (reason) action('cancel', { reason });
            }}>
            {t('ပယ်ဖျက်မယ်')}
          </button>
          <button type="button" className={btnCls} disabled={busy || readOnly}
            onClick={() => action('confirm')}>
            {t('အတည်ပြု (stock နုတ်မယ်)')}
          </button>
        </div>
      )}
      {(order.status === 'confirmed' || order.status === 'delivering') && (
        <div className="grid grid-cols-[1fr_1.6fr] gap-2.5">
          <button type="button" className={dangerBtn} disabled={busy || readOnly}
            onClick={cancelWithReason}>
            {t('ပယ်ဖျက်မယ်')}
          </button>
          {order.status === 'confirmed' ? (
            <button type="button" className={btnCls} disabled={busy || readOnly}
              onClick={() => patchStatus('delivering')}>
              <IconTruck className="h-4 w-4" />
              {t('ပို့ဆောင်ဆဲ အဖြစ် မှတ်မယ်')}
            </button>
          ) : (
            <button type="button" className={btnCls} disabled={busy || readOnly}
              onClick={() => patchStatus('completed')}>
              {t('ပြီးဆုံးအောင် လုပ်မယ်')}
            </button>
          )}
        </div>
      )}
      {order.status === 'confirmed' && (
        <button type="button" className={`${btnGhostCls} w-full`} disabled={busy || readOnly}
          onClick={() => patchStatus('completed')}>
          {t('ပြီးဆုံးအောင် လုပ်မယ်')}
        </button>
      )}
      <SubmitFeedback error={submitError} done={done} />

      {showSlip && paymentSlipUrl && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4"
          role="dialog" aria-modal="true" aria-label={t('ငွေလွှဲ slip')}>
          <button type="button" aria-label={t('ပိတ်မယ်')}
            className="absolute inset-0 bg-ink/60" onClick={() => setShowSlip(false)} />
          <div className="relative max-h-full w-full max-w-lg rounded-[24px] bg-surface p-4 shadow-[0_24px_54px_rgba(190,40,100,0.28)]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className={sectionTitleCls}>{t('ငွေလွှဲ slip')}</h3>
              <button type="button" aria-label={t('ပိတ်မယ်')} onClick={() => setShowSlip(false)}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted hover:bg-background">
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <img src={paymentSlipUrl} alt={t('ငွေလွှဲ slip')}
              className="max-h-[75dvh] w-full rounded-[18px] object-contain" />
          </div>
        </div>
      )}

      <PaymentHistorySection history={paymentHistory}
        loadError={paymentLoad.data?.loadError || null}
        loading={paymentLoad.loading} currency={cur} />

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
          <button className={`${btnCls} w-full gap-2 sm:w-auto`} disabled={busy || readOnly}>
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
            <button className={`${btnGhostCls} w-full sm:w-auto`} disabled={busy || readOnly}>{t('Refund မှတ်မယ်')}</button>
          </form>
        )}
      </section>
    </div>
  );
}
