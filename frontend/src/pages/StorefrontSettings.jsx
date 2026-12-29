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
  IconCheck, IconCopy, IconGlobe, IconImage, IconMoney, IconMoon, IconStore,
  IconTrash, IconUpload,
} from '../components/icons.jsx';
import {
  AmberAlert, ShopLogo, StatusChip, Switch, groupCapCls, hostOf,
  rowMetaCls, rowNameCls, setGroupCls, setIconCls, setRowCls,
} from './ShopLayout.jsx';

function paymentFormOf(shop) {
  const info = shop.payment_info || shop.paymentInfo || {};
  return {
    slug: shop.slug || '',
    kbzName: info.kbzpay?.name || '',
    kbzPhone: info.kbzpay?.phone || '',
    waveName: info.wavepay?.name || '',
    wavePhone: info.wavepay?.phone || '',
  };
}

const ghostSmCls =
  'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-control border border-line-strong bg-surface px-3.5 text-sm font-bold text-primary disabled:opacity-40';

function PayRow({ logo, logoCls, name, meta, chip }) {
  return (
    <div className="flex items-start gap-[13px] p-4">
      <span aria-hidden="true"
        className={`flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[13px] text-[13px] font-extrabold ${logoCls}`}>
        {logo}
      </span>
      <span className="min-w-0 flex-1 pt-0.5">
        <span className={`block ${rowNameCls}`}>{name}</span>
        <span className={`block ${rowMetaCls} whitespace-normal`}>{meta}</span>
      </span>
      {chip}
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
          <img src={current} alt="" className="h-16 w-28 shrink-0 rounded-card border border-line object-cover" />
        ) : (
          <span aria-hidden="true"
            className="flex h-16 w-28 shrink-0 items-center justify-center rounded-card border border-dashed border-line-strong bg-surface-2 text-faint">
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
  const [form, setForm] = useState(() => paymentFormOf(shop));
  const [copied, setCopied] = useState(false);
  const { busy, error, done, run } = useSubmit();
  const isOwner = role === 'OWNER';
  const disabled = !isOwner || readOnly || busy;

  // Re-sync when the shop reloads (e.g. after a save).
  const shopKey = `${shop.id}|${shop.slug}|${JSON.stringify(shop.payment_info || shop.paymentInfo || {})}`;
  useEffect(() => { setForm(paymentFormOf(shop)); }, [shopKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const publicLink = `${typeof window !== 'undefined' ? window.location.origin : ''}/s/${shop.slug}`;
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const kbzSet = Boolean(form.kbzName.trim() && form.kbzPhone.trim());
  const waveSet = Boolean(form.waveName.trim() && form.wavePhone.trim());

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

  function accountOrNull(name, phone) {
    const n = name.trim();
    const p = phone.trim();
    if (!n && !p) return null;
    if (!n || !p) return undefined; // incomplete pair
    return { name: n, phone: p };
  }

  function submit(e) {
    e.preventDefault();
    run(async () => {
      const slug = form.slug.trim();
      if (!isValidSlug(slug)) {
        throw new Error(t('Slug က အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ ဖြစ်ရမယ်'));
      }
      const kbzpay = accountOrNull(form.kbzName, form.kbzPhone);
      const wavepay = accountOrNull(form.waveName, form.wavePhone);
      if (kbzpay === undefined || wavepay === undefined) {
        throw new Error(t('အမည် နဲ့ ဖုန်း နှစ်ခုလုံး ထည့်ပါ သို့မဟုတ် နှစ်ခုလုံး ဗလာထားပါ'));
      }
      await api.patch(`/shops/${shopId}/settings`, {
        ...(slug !== shop.slug ? { slug } : {}),
        paymentInfo: { kbzpay, wavepay },
      });
      await reloadShop?.();
    }, t('သိမ်းပြီးပြီ'));
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-[23px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink lg:text-[26px]">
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
            <p className="mt-2 text-[12.5px] leading-[1.5] text-muted">
              {t('Slug (အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ)')}
            </p>
          </div>
        </section>

        <p className={groupCapCls}>{t('ငွေလွှဲ အကောင့်များ')}</p>
        <section className="overflow-hidden rounded-card border border-line bg-surface py-[2px]">
          <PayRow
            logo="KBZ" logoCls="bg-[#2f5aa8] text-white" name="KBZPay"
            meta={kbzSet
              ? `${form.kbzPhone} · ${form.kbzName}`
              : t('မသတ်မှတ်ရသေးပါ — ဝယ်သူတွေ ဒီနည်းနဲ့ ငွေချေလို့ မရပါ')}
            chip={kbzSet
              ? <StatusChip tone="green">{t('ဖွင့်ထားတယ် (On)')}</StatusChip>
              : <StatusChip tone="amber">{t('စတင် သတ်မှတ်မယ်')}</StatusChip>}
          />
          <fieldset className="grid gap-5 border-t border-line px-4 py-4 sm:grid-cols-2">
            <legend className="sr-only">KBZPay</legend>
            <Field label={t('အကောင့်အမည်')}>
              <input className={inputCls} value={form.kbzName} disabled={disabled}
                onChange={set('kbzName')} autoComplete="name" />
            </Field>
            <Field label={t('ဖုန်းနံပါတ်')}>
              <input className={inputCls} type="tel" value={form.kbzPhone} disabled={disabled}
                onChange={set('kbzPhone')} placeholder="09…" autoComplete="tel" />
            </Field>
          </fieldset>

          <div className="border-t border-line">
            <PayRow
              logo="W" logoCls="bg-[#e8b81c] text-[#4a3800]" name="WavePay"
              meta={waveSet
                ? `${form.wavePhone} · ${form.waveName}`
                : t('မသတ်မှတ်ရသေးပါ — ဝယ်သူတွေ ဒီနည်းနဲ့ ငွေချေလို့ မရပါ')}
              chip={waveSet
                ? <StatusChip tone="green">{t('ဖွင့်ထားတယ် (On)')}</StatusChip>
                : <StatusChip tone="amber">{t('စတင် သတ်မှတ်မယ်')}</StatusChip>}
            />
          </div>
          <fieldset className="grid gap-5 border-t border-line px-4 py-4 sm:grid-cols-2">
            <legend className="sr-only">WavePay</legend>
            <Field label={t('အကောင့်အမည်')}>
              <input className={inputCls} value={form.waveName} disabled={disabled}
                onChange={set('waveName')} autoComplete="name" />
            </Field>
            <Field label={t('ဖုန်းနံပါတ်')}>
              <input className={inputCls} type="tel" value={form.wavePhone} disabled={disabled}
                onChange={set('wavePhone')} placeholder="09…" autoComplete="tel" />
            </Field>
          </fieldset>

          <div className="border-t border-line">
            <PayRow
              logo={<IconMoney className="h-5 w-5" />}
              logoCls="bg-primary-deep text-white"
              name={t('ပစ္စည်းရောက်မှ ငွေချေ (COD)')}
              meta={t('ပစ္စည်းရောက်မှ ငွေကောက်ခံပါ')}
              chip={<StatusChip tone="green">{t('ဖွင့်ထားတယ် (On)')}</StatusChip>}
            />
          </div>
          <p className="border-t border-line px-4 py-4 text-[12.5px] leading-[1.55] text-muted">
            {t('ဝယ်သူက ငွေလွှဲရမည့် အကောင့် အမည် နဲ့ ဖုန်း')}
          </p>
        </section>

        <div>
          <SubmitFeedback error={error} done={done} />
          <button className={`${btnCls} mt-1 min-h-[54px] w-full text-base sm:w-auto`} disabled={disabled}>
            {t('သိမ်းမယ်')}
          </button>
        </div>
      </form>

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
