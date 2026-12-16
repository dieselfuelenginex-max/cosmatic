import { useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { isValidSlug } from '../lib/slug.js';
import {
  Field, PageHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, inputCls, sectionTitleCls, useSubmit,
} from '../components/ui.jsx';
import { IconCheck, IconCopy, IconStore, IconWallet } from '../components/icons.jsx';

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

export default function StorefrontSettings() {
  const { t } = useI18n();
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
    <div className="space-y-4">
      <PageHeader
        title={t('ဆိုင် လင့်ခ် နဲ့ ငွေလွှဲ')}
        subtitle={t('ဝယ်သူတွေ ဝင်ကြည့်ပြီး အော်ဒါတင်နိုင်တဲ့ ဆိုင်စာမျက်နှာ')}
      />
      {!isOwner && (
        <p className="rounded-card border border-warning-soft bg-warning-soft/60 p-3 text-sm text-warning">
          {t('ဆိုင်ပိုင်ရှင် (OWNER) ပဲ ပြင်လို့ရပါတယ်')}
        </p>
      )}

      <section className={cardCls}>
        <h2 className={`flex items-center gap-2.5 ${sectionTitleCls}`}>
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-tint text-primary">
            <IconStore className="h-[18px] w-[18px]" />
          </span>
          {t('ဆိုင် လင့်ခ်')}
        </h2>
        <p className="mt-3 break-all rounded-control bg-background px-3 py-2.5 text-sm text-ink">
          {publicLink}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnGhostCls} onClick={copyLink}>
            {copied ? <IconCheck className="h-4 w-4" /> : <IconCopy className="h-4 w-4" />}
            {copied ? t('ကူးပြီးပြီ') : t('ကူးမယ်')}
          </button>
          <a className={btnGhostCls} href={publicLink} target="_blank" rel="noreferrer">
            {t('လင့်ခ် ဖွင့်မယ်')}
          </a>
        </div>
      </section>

      <form className="space-y-4" onSubmit={submit}>
        <section className={cardCls}>
          <h2 className={sectionTitleCls}>{t('Slug ပြောင်းမယ်')}</h2>
          <div className="mt-3">
            <Field label={t('Slug (အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ)')}>
              <input className={inputCls} value={form.slug} disabled={disabled}
                onChange={set('slug')} placeholder="my-shop" autoCapitalize="none" />
            </Field>
          </div>
        </section>

        <section className={cardCls}>
          <h2 className={`flex items-center gap-2.5 ${sectionTitleCls}`}>
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-tint text-primary">
              <IconWallet className="h-[18px] w-[18px]" />
            </span>
            {t('ငွေလွှဲ အကောင့်များ')}
          </h2>
          <p className="mt-2 text-sm text-muted">
            {t('ဝယ်သူက ငွေလွှဲရမည့် အကောင့် အမည် နဲ့ ဖုန်း')}
          </p>
          <div className="mt-4 space-y-4">
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-ink">KBZPay</legend>
              <Field label={t('အကောင့်အမည်')}>
                <input className={inputCls} value={form.kbzName} disabled={disabled}
                  onChange={set('kbzName')} />
              </Field>
              <Field label={t('ဖုန်းနံပါတ်')}>
                <input className={inputCls} type="tel" value={form.kbzPhone} disabled={disabled}
                  onChange={set('kbzPhone')} placeholder="09…" />
              </Field>
            </fieldset>
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-ink">WavePay</legend>
              <Field label={t('အကောင့်အမည်')}>
                <input className={inputCls} value={form.waveName} disabled={disabled}
                  onChange={set('waveName')} />
              </Field>
              <Field label={t('ဖုန်းနံပါတ်')}>
                <input className={inputCls} type="tel" value={form.wavePhone} disabled={disabled}
                  onChange={set('wavePhone')} placeholder="09…" />
              </Field>
            </fieldset>
          </div>
        </section>

        <SubmitFeedback error={error} done={done} />
        <button className={`${btnCls} w-full sm:w-auto`} disabled={disabled}>
          {t('သိမ်းမယ်')}
        </button>
      </form>
    </div>
  );
}
