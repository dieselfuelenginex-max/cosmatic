import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { LangToggle, useI18n } from '../lib/i18n.jsx';
import { useTheme } from '../lib/theme.jsx';
import { isValidSlug } from '../lib/slug.js';
import {
  Field, SubmitFeedback,
  btnCls, btnGhostCls, inputCls, useSubmit,
} from '../components/ui.jsx';
import {
  fileToResizedDataUrl, isStorageNotConfiguredError, uploadPayloadFromDataUrl,
} from '../lib/catalog.js';
import {
  IconCheck, IconCopy, IconGlobe, IconImage, IconMoney, IconMoon, IconPlus,
  IconStore, IconTrash, IconUpload, IconWallet,
} from '../components/icons.jsx';
import {
  PAYMENT_METHOD_LABEL_KEY, TRANSFER_METHODS, blankPaymentMethod,
  buildPaymentMethodsPayload, ensurePaymentMethodCards,
  legacyPaymentInfoFromMethods, normalizePaymentMethods,
  paymentMethodsFromLegacy, validatePaymentMethods,
} from '../lib/payment-methods.js';
import {
  AmberAlert, ShopLogo, StatusChip, Switch, groupCapCls, hostOf,
  rowMetaCls, rowNameCls, setGroupCls, setIconCls, setRowCls,
} from './ShopLayout.jsx';
import TelegramSettings from './TelegramSettings.jsx';

function legacyCardsOf(shop) {
  return ensurePaymentMethodCards(
    paymentMethodsFromLegacy(shop.payment_info || shop.paymentInfo || {}));
}

const ghostSmCls =
  'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border-[1.5px] border-line-strong bg-surface px-4 text-sm font-bold text-primary shadow-soft transition hover:bg-primary-soft disabled:opacity-40 disabled:shadow-none';

const METHOD_LOGO = {
  kbzpay: { text: 'KBZ', cls: 'bg-[#2f5aa8] text-white' },
  wavepay: { text: 'W', cls: 'bg-[#e8b81c] text-[#4a3800]' },
  bank_transfer: { text: null, cls: 'bg-primary-soft text-primary' },
  cod: { text: null, cls: 'bg-primary-deep text-white' },
};

const METHOD_GROUPS = [
  { key: 'wallets', labelKey: 'Mobile wallet များ', types: ['kbzpay', 'wavepay'] },
  { key: 'bank', labelKey: 'ဘဏ်ငွေလွှဲ', types: ['bank_transfer'] },
  { key: 'cod', labelKey: 'ပစ္စည်းရောက်မှ ငွေချေ (COD)', types: ['cod'] },
];

/** One payment-method card: enable switch, account/QR/instructions
 *  fields (COD: instructions only), display order, field errors. */
function PaymentMethodCard({ row, errors, disabled, onChange, onRemove }) {
  const { t } = useI18n();
  const logo = METHOD_LOGO[row.method];
  const name = t(PAYMENT_METHOD_LABEL_KEY[row.method]);
  const isCod = row.method === 'cod';
  const errFor = (field) => errors.find((e) => e.field === field);
  const fieldError = (field) => {
    const err = errFor(field);
    return err ? (
      <span role="alert" className="mt-1.5 block text-[12.5px] font-semibold text-danger">
        {t(err.messageKey)}
      </span>
    ) : null;
  };
  const meta = isCod
    ? t('ပစ္စည်းရောက်မှ ငွေကောက်ခံပါ')
    : row.accountNumber
      ? `${row.accountNumber}${row.accountHolderName ? ` · ${row.accountHolderName}` : ''}`
      : t('မသတ်မှတ်ရသေးပါ — ဝယ်သူတွေ ဒီနည်းနဲ့ ငွေချေလို့ မရပါ');
  const setField = (field) => (e) => onChange({ [field]: e.target.value });

  return (
    <div className="p-4">
      <div className="flex items-start gap-[13px]">
        <span aria-hidden="true"
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold shadow-soft ring-4 ring-primary-soft/50 ${logo.cls}`}>
          {logo.text || (isCod
            ? <IconMoney className="h-5 w-5" /> : <IconWallet className="h-5 w-5" />)}
        </span>
        <span className="min-w-0 flex-1 pt-0.5">
          <span className={`flex flex-wrap items-center gap-2 ${rowNameCls}`}>
            {name}
            {isCod && (
              <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-extrabold text-success">
                {t('အခမဲ့ (FREE)')}
              </span>
            )}
          </span>
          <span className={`block ${rowMetaCls} whitespace-normal`}>{meta}</span>
          <span className={`block ${rowMetaCls} whitespace-normal`}>
            {t('ဖွင့်ထားရင် ဝယ်သူတွေ checkout မှာ ရွေးနိုင်ပါတယ်')}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-2">
          <Switch checked={row.enabled} disabled={disabled}
            label={`${name} — ${t('ဖွင့်ထားတယ် (On)')}`}
            onChange={() => onChange({ enabled: !row.enabled })} />
          {row.enabled
            ? <StatusChip tone="green">{t('ဖွင့်ထားတယ် (On)')}</StatusChip>
            : <StatusChip tone="grey">{t('ပိတ်ထားတယ် (Off)')}</StatusChip>}
        </span>
      </div>

      <fieldset className="mt-4 grid gap-5 sm:grid-cols-2">
        <legend className="sr-only">{name}</legend>
        {!isCod && (
          <>
            <Field label={t('အကောင့်အမည်')}>
              <input className={inputCls} value={row.accountHolderName} disabled={disabled}
                onChange={setField('accountHolderName')} autoComplete="name"
                aria-invalid={Boolean(errFor('accountHolderName'))} />
              {fieldError('accountHolderName')}
            </Field>
            <Field label={row.method === 'bank_transfer'
              ? t('ဘဏ်အကောင့် နံပါတ်') : t('ဖုန်းနံပါတ်')}>
              <input className={inputCls} value={row.accountNumber} disabled={disabled}
                onChange={setField('accountNumber')}
                placeholder={row.method === 'bank_transfer' ? '' : '09…'}
                inputMode={row.method === 'bank_transfer' ? 'numeric' : 'tel'}
                autoComplete="off"
                aria-invalid={Boolean(errFor('accountNumber'))} />
              {fieldError('accountNumber')}
            </Field>
            {row.method === 'bank_transfer' && (
              <Field label={t('ဘဏ်နာမည်')}>
                <input className={inputCls} value={row.bankName} disabled={disabled}
                  onChange={setField('bankName')}
                  aria-invalid={Boolean(errFor('bankName'))} />
                {fieldError('bankName')}
              </Field>
            )}
            <Field label={t('QR ပုံ URL (မထည့်လည်းရ)')}>
              <input className={inputCls} value={row.qrImageUrl} disabled={disabled}
                onChange={setField('qrImageUrl')} placeholder="https://…"
                inputMode="url" autoCapitalize="none"
                aria-invalid={Boolean(errFor('qrImageUrl'))} />
              {fieldError('qrImageUrl')}
            </Field>
            {/^https?:\/\//i.test(row.qrImageUrl.trim()) && (
              <div>
                <img src={row.qrImageUrl.trim()} alt={t('QR code scan ပြီး လွှဲနိုင်ပါတယ်')}
                  className="h-36 w-36 rounded-3xl border border-line bg-white object-contain p-2 shadow-soft" />
              </div>
            )}
          </>
        )}
        <div className="sm:col-span-2">
          <Field label={t('ဝယ်သူအတွက် ညွှန်ကြားချက် (မထည့်လည်းရ)')}>
            <textarea className={`${inputCls} h-auto min-h-20 py-3`} value={row.instructions}
              disabled={disabled} onChange={setField('instructions')} maxLength={1000}
              aria-invalid={Boolean(errFor('instructions'))} />
            {fieldError('instructions')}
          </Field>
        </div>
        <Field label={t('ပြသမှု အစီအစဉ်')}>
          <input className={inputCls} type="number" min="0" max="999" step="1"
            value={row.displayOrder} disabled={disabled}
            onChange={setField('displayOrder')}
            aria-invalid={Boolean(errFor('displayOrder'))} />
          {fieldError('displayOrder')}
        </Field>
        {onRemove && (
          <div className="flex items-end">
            <button type="button" className={btnGhostCls} disabled={disabled} onClick={onRemove}>
              <IconTrash className="h-4 w-4" /> {t('ဒီအကောင့် ဖယ်မယ်')}
            </button>
          </div>
        )}
      </fieldset>
    </div>
  );
}

/** One branding image (logo/banner): preview, file upload (canvas
 *  resize -> R2), URL fallback, remove. Owner-only via `disabled`. */
function BrandingEditor({ shopId, shop, kind, title, hint, maxSide, disabled, onChanged }) {
  const { t } = useI18n();
  const fileRef = useRef(null);
  const [url, setUrl] = useState('');
  const { busy, error, done, run } = useSubmit();
  const current = kind === 'logo'
    ? (shop.logo_url || shop.logoUrl || null)
    : (shop.banner_url || shop.bannerUrl || null);
  const off = disabled || busy;

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    run(async () => {
      const dataUrl = await fileToResizedDataUrl(file, maxSide);
      const payload = uploadPayloadFromDataUrl(dataUrl);
      if (!payload) throw new Error(t('ပုံ ဖတ်မရပါ'));
      try {
        await api.post(`/shops/${shopId}/branding/${kind}/upload`, payload);
      } catch (err) {
        if (isStorageNotConfiguredError(err)) {
          throw new Error(t('ပုံ upload မရသေးပါ — ပုံ URL ထည့်ပါ'));
        }
        throw err;
      }
      await onChanged?.();
    }, t('သိမ်းပြီးပြီ'));
  }

  function saveUrl() {
    run(async () => {
      const value = url.trim();
      if (!/^https?:\/\//i.test(value)) {
        throw new Error(t('ပုံ URL က http(s) ဖြစ်ရမယ်'));
      }
      await api.patch(`/shops/${shopId}/settings`,
        kind === 'logo' ? { logoUrl: value } : { bannerUrl: value });
      setUrl('');
      await onChanged?.();
    }, t('သိမ်းပြီးပြီ'));
  }

  function remove() {
    run(async () => {
      await api.delete(`/shops/${shopId}/branding/${kind}`);
      await onChanged?.();
    }, t('ဖျက်ပြီးပြီ'));
  }

  return (
    <div className="py-4">
      <div className="flex items-start gap-3.5">
        {kind === 'logo' ? (
          <ShopLogo shop={shop} size={64} />
        ) : current ? (
          <img src={current} alt="" className="h-16 w-28 shrink-0 rounded-3xl border border-line object-cover shadow-soft" />
        ) : (
          <span aria-hidden="true"
            className="flex h-16 w-28 shrink-0 items-center justify-center rounded-3xl border-[1.5px] border-dashed border-line-strong bg-surface-2 text-faint">
            <IconImage className="h-6 w-6" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={`block ${rowNameCls}`}>{title}</span>
          <span className={`block ${rowMetaCls} whitespace-normal`}>{hint}</span>
          <span className={`block ${rowMetaCls}`}>
            {current ? t('ထည့်ထားပြီးပြီ') : t('မထည့်ရသေးပါ')}
          </span>
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp"
          className="hidden" disabled={off} onChange={onFile} />
        <button type="button" className={btnGhostCls} disabled={off}
          onClick={() => fileRef.current?.click()}>
          <IconUpload className="h-4 w-4" /> {t('ပုံ ရွေးမယ်')}
        </button>
        {current && (
          <button type="button" className={btnGhostCls} disabled={off} onClick={remove}>
            <IconTrash className="h-4 w-4" /> {t('ဖျက်မယ်')}
          </button>
        )}
      </div>
      <div className="mt-3 flex gap-2.5">
        <input className={inputCls} value={url} disabled={off}
          onChange={(e) => setUrl(e.target.value)} placeholder="https://…"
          inputMode="url" autoCapitalize="none" aria-label={t('ပုံ URL')} />
        <button type="button" className={`${btnGhostCls} shrink-0`} disabled={off || !url.trim()}
          onClick={saveUrl}>
          {t('URL သိမ်းမယ်')}
        </button>
      </div>
      <SubmitFeedback error={error} done={done} />
    </div>
  );
}

/** Settings (mockup screen 7): Storefront / Payments / Preferences
 *  groups, current value on every row, consequence stated plainly. */
export default function StorefrontSettings() {
  const { t, lang } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { shopId } = useParams();
  const { shop, role, readOnly, reloadShop } = useOutletContext();
  const [form, setForm] = useState(() => ({ slug: shop.slug || '' }));
  const [methods, setMethods] = useState(() => legacyCardsOf(shop));
  const [methodsLoading, setMethodsLoading] = useState(false);
  const [methodsError, setMethodsError] = useState(null);
  const [methodsReloadKey, setMethodsReloadKey] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [copied, setCopied] = useState(false);
  const { busy, error, done, run } = useSubmit();
  const isOwner = role === 'OWNER';
  const disabled = !isOwner || readOnly || busy;
  const methodsDisabled = disabled || methodsLoading;

  // Re-sync slug when the shop reloads (e.g. after a save). Payment
  // cards are owned by the payment-methods endpoint below.
  const shopKey = `${shop.id}|${shop.slug}`;
  useEffect(() => { setForm({ slug: shop.slug || '' }); }, [shopKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // PUT is owner-only; GET is attempted for any role so managers get
  // an accurate read-only view when permitted. A load failure keeps
  // the legacy cards visible (warning for owners only) — saving
  // still goes through PUT so nothing is silently dropped.
  useEffect(() => {
    let cancelled = false;
    setMethodsLoading(true);
    api.get(`/shops/${shopId}/payment-methods`)
      .then((res) => {
        if (cancelled) return;
        setMethods(ensurePaymentMethodCards(
          normalizePaymentMethods(res.paymentMethods || [])));
        setMethodsError(null);
      })
      .catch((err) => { if (!cancelled && isOwner) setMethodsError(err); })
      .finally(() => { if (!cancelled) setMethodsLoading(false); });
    return () => { cancelled = true; };
  }, [shopId, isOwner, methodsReloadKey]);

  const publicLink = `${typeof window !== 'undefined' ? window.location.origin : ''}/s/${shop.slug}`;
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const validationErrors = validatePaymentMethods(methods);
  const patchMethod = (index, patch) => setMethods((rows) => rows.map(
    (row, i) => (i === index ? { ...row, ...patch } : row)));
  const addMethod = (method) => setMethods((rows) => [
    ...rows, blankPaymentMethod(method, rows.length),
  ]);
  const removeMethod = (index) => setMethods(
    (rows) => rows.filter((_, i) => i !== index));

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(publicLink);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = publicLink;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function submit(e) {
    e.preventDefault();
    run(async () => {
      const slug = form.slug.trim();
      if (!isValidSlug(slug)) {
        throw new Error(t('Slug က အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ ဖြစ်ရမယ်'));
      }
      if (validationErrors.length) {
        setShowErrors(true);
        const summary = [...new Set(validationErrors.map(
          (err) => `${t(PAYMENT_METHOD_LABEL_KEY[err.method])}: ${t(err.messageKey)}`))];
        throw new Error(`${t('အမှားများ ပြင်ပေးပါ')} — ${summary.join(' · ')}`);
      }
      // Payment methods first (owner-only PUT), then the legacy
      // settings PATCH keeps slug + paymentInfo mirror in sync.
      const saved = await api.put(`/shops/${shopId}/payment-methods`,
        buildPaymentMethodsPayload(methods));
      await api.patch(`/shops/${shopId}/settings`, {
        ...(slug !== shop.slug ? { slug } : {}),
        paymentInfo: legacyPaymentInfoFromMethods(methods),
      });
      setShowErrors(false);
      setMethodsError(null);
      if (Array.isArray(saved?.paymentMethods)) {
        setMethods(ensurePaymentMethodCards(
          normalizePaymentMethods(saved.paymentMethods)));
      } else {
        setMethodsReloadKey((k) => k + 1);
      }
      await reloadShop?.();
    }, t('သိမ်းပြီးပြီ'));
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <span className="section-bar" aria-hidden="true" />
        <h2 className="mt-3 text-[23px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink lg:text-[26px]">
          {t('ဆိုင် လင့်ခ် နဲ့ ငွေလွှဲ')}
        </h2>
        <p className="mt-[5px] text-[13px] leading-[1.55] text-muted">
          {shop.name} · {hostOf()}/s/{shop.slug}
        </p>
      </div>
      {!isOwner && (
        <AmberAlert>
          <b className="font-extrabold">{t('ဆိုင်ပိုင်ရှင် (OWNER) ပဲ ပြင်လို့ရပါတယ်')}</b>
        </AmberAlert>
      )}

      <p className={groupCapCls}>{t('ဆိုင် logo နဲ့ banner')}</p>
      <section className={setGroupCls}>
        <BrandingEditor shopId={shopId} shop={shop} kind="logo" maxSide={512}
          title={t('ဆိုင် logo')}
          hint={t('စတုရန်း ပုံ အကြံပြုတယ် — ဆိုင်စာမျက်နှာနဲ့ dashboard မှာ ပြမယ်')}
          disabled={disabled} onChanged={reloadShop} />
        <div className="border-t border-line">
          <BrandingEditor shopId={shopId} shop={shop} kind="banner" maxSide={1600}
            title={t('ဆိုင် banner')}
            hint={t('အလျားရှည် ပုံ အကြံပြုတယ် — ဆိုင်စာမျက်နှာ ထိပ်မှာ ပြမယ်')}
            disabled={disabled} onChanged={reloadShop} />
        </div>
      </section>

      <form className="contents" onSubmit={submit}>
        <p className={groupCapCls}>{t('ဆိုင်စာမျက်နှာ')}</p>
        <section className={setGroupCls}>
          <div className={setRowCls}>
            <span className={setIconCls}><IconStore className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className={`block ${rowNameCls}`}>{t('ဆိုင် လင့်ခ်')}</span>
              <span className={`block ${rowMetaCls}`}>{hostOf()}/s/{shop.slug}</span>
            </span>
            <StatusChip tone="green">{t('ဖွင့်ထားဆဲ')}</StatusChip>
          </div>
          <div className="flex gap-2.5 border-b border-line py-4">
            <button type="button" className={ghostSmCls} onClick={copyLink}>
              {copied ? <IconCheck className="h-4 w-4" /> : <IconCopy className="h-4 w-4" />}
              {copied ? t('ကူးပြီးပြီ') : t('ကူးမယ်')}
            </button>
            <a className={ghostSmCls} href={publicLink} target="_blank" rel="noreferrer">
              {t('လင့်ခ် ဖွင့်မယ်')}
            </a>
          </div>
          <div className="py-4">
            <Field label={t('Slug ပြောင်းမယ်')}>
              <input className={inputCls} value={form.slug} disabled={disabled}
                onChange={set('slug')} placeholder="my-shop" autoCapitalize="none" />
            </Field>
            <p className="mt-2 pl-2 text-[12.5px] leading-[1.5] text-muted">
              {t('Slug (အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ)')}
            </p>
          </div>
        </section>

        <p className={groupCapCls}>{t('ငွေပေးချေနည်းများ')}</p>
        {!isOwner && (
          <AmberAlert>
            <b className="font-extrabold">
              {t('ငွေပေးချေနည်း ပြင်ဆင်မှုကို ဆိုင်ပိုင်ရှင်ပဲ လုပ်နိုင်ပါတယ်')}
            </b>
          </AmberAlert>
        )}
        {methodsError && (
          <AmberAlert action={(
            <button type="button" className={btnGhostCls}
              onClick={() => setMethodsReloadKey((k) => k + 1)}>
              {t('ပြန်ကြိုးစားမယ်')}
            </button>
          )}>
            <b className="font-extrabold">
              {t('ငွေပေးချေနည်း အချက်အလက် ဖတ်မရပါ — အရင် သိမ်းထားတဲ့ အကောင့်တွေပဲ ပြထားပါတယ်')}
            </b>
          </AmberAlert>
        )}
        {methodsLoading && (
          <p role="status" className="text-sm text-muted">{t('ခဏစောင့်ပါ…')}</p>
        )}
        {METHOD_GROUPS.map((group) => (
          <div key={group.key} className="contents">
            <p className={groupCapCls}>{t(group.labelKey)}</p>
            <section className="premium-card overflow-hidden py-[2px]">
              {methods.map((row, index) => (group.types.includes(row.method) ? (
                <div key={row.id ?? `${row.method}-${index}`}
                  className={methods.findIndex((m) => group.types.includes(m.method)) === index ? '' : 'border-t border-line'}>
                  <PaymentMethodCard
                    row={row}
                    errors={showErrors
                      ? validationErrors.filter((err) => err.index === index) : []}
                    disabled={methodsDisabled}
                    onChange={(patch) => patchMethod(index, patch)}
                    onRemove={TRANSFER_METHODS.includes(row.method)
                      && methods.filter((m) => m.method === row.method).length > 1
                      ? () => removeMethod(index) : null}
                  />
                </div>
              ) : null))}
              {group.types.filter((type) => TRANSFER_METHODS.includes(type)).map((type) => (
                <div key={type} className="border-t border-line px-4 py-3">
                  <button type="button" className={btnGhostCls} disabled={methodsDisabled}
                    onClick={() => addMethod(type)}>
                    <IconPlus className="h-4 w-4" />
                    {t(PAYMENT_METHOD_LABEL_KEY[type])} — {t('အကောင့် ထပ်ထည့်မယ်')}
                  </button>
                </div>
              ))}
            </section>
          </div>
        ))}
        <p className="text-[12.5px] leading-[1.55] text-muted">
          {t('ဝယ်သူက ငွေလွှဲရမည့် အကောင့် အမည် နဲ့ ဖုန်း')}
        </p>

        <div>
          <SubmitFeedback error={error} done={done} />
          <button className={`${btnCls} mt-1 min-h-[54px] w-full text-base sm:w-auto`} disabled={disabled || methodsLoading}>
            {t('သိမ်းမယ်')}
          </button>
        </div>
      </form>

      <TelegramSettings shopId={shopId} isOwner={isOwner} readOnly={readOnly} />

      <p className={groupCapCls}>{t('ဦးစားပေး setting များ')}</p>
      <section className={setGroupCls}>
        <div className={setRowCls}>
          <span className={setIconCls}><IconGlobe className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className={`block ${rowNameCls}`}>{t('ဘာသာစကား')}</span>
            <span className={`block ${rowMetaCls}`}>
              {lang === 'en' ? 'English · Burmese available' : 'မြန်မာ · English လည်း ရပါတယ်'}
            </span>
          </span>
          <LangToggle />
        </div>
        <div className={setRowCls}>
          <span className={setIconCls}><IconMoon className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className={`block ${rowNameCls}`}>{t('အမှောင် theme')}</span>
            <span className={`block ${rowMetaCls}`}>{t('ဖုန်းအတိုင်း အလိုအလျောက်')}</span>
          </span>
          <Switch checked={theme === 'dark'} onChange={toggleTheme} label={t('အမှောင် theme')} />
        </div>
      </section>
    </div>
  );
}
