import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  ErrorBox, Loading, PageHeader, SubmitFeedback, chipCls,
  eyebrowCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

/* Pink premium (mockup hifi-mockup-pink-full screen 12): soft-shadow
   rounded cards; chat bubbles + pill composer styled below. */
const cardCls =
  'min-w-0 rounded-[22px] border border-line bg-surface p-4 '
  + 'shadow-[0_12px_32px_rgba(190,40,100,0.09)] sm:p-5';
import { pick } from '../lib/shape.js';
import { IconAlert, IconCheck, IconChevronRight, IconSend, IconSparkles } from '../components/icons.jsx';

// Quick prompts are always SENT to the backend in Burmese (the
// recommender parses Burmese); only the displayed label is translated.
const QUICK_PROMPTS = [
  'အဆီပြန်အသားအရေအတွက်',
  'ဝက်ခြံအတွက် ၃ သောင်းအောက်',
  'နေကာခရင်မ်',
  'အမဲစက်အတွက် စီရမ်',
  'ထိခိုက်လွယ်အသားအရေအတွက်',
];

const WELCOME =
  'မင်္ဂလာပါ။ အသားအရေအမျိုးအစား၊ စိုးရိမ်ချက် (ဝက်ခြံ၊ အမဲစက်…) ' +
  'နဲ့ ဘတ်ဂျက် ပြောပြရင် ဆိုင်မှာရှိတဲ့ ပစ္စည်းထဲက ရွေးပေးပါမယ်။';

/* v3 states: offline banner + success toast styling (visual only). */
function OfflineBanner() {
  const { t } = useI18n();
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (online) return null;
  return (
    <div role="alert" className="flex items-center gap-3 rounded-[20px] border border-warning-soft bg-warning-soft/60 p-4 shadow-[0_10px_26px_rgba(190,40,100,0.07)]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-warning-soft text-warning">
        <IconAlert className="h-5 w-5" />
      </span>
      <p className="min-w-0 break-words text-sm leading-relaxed text-ink">
        <b className="font-extrabold">{t('အင်တာနက် ပြတ်နေပါတယ်')}</b>
        {' — '}{t('ပြန်ချိတ်မိရင် ဆက်လုပ်နိုင်ပါတယ်')}
      </p>
    </div>
  );
}

function Toast({ text }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-center gap-2.5 rounded-full bg-[linear-gradient(90deg,#8e1245,#d8115f)] px-4 py-3.5 text-sm leading-relaxed text-white shadow-[0_12px_28px_rgba(216,17,95,0.30)]">
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-white text-[#b30f57]">
        <IconCheck className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}


/**
 * GET/PATCH /shops/:id/ai-settings — provider state + usage.
 * Until a provider is configured server-side this must say so
 * plainly; the chat below is the deterministic fallback.
 */
function AiSettings({ shopId, readOnly }) {
  const { t } = useI18n();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/ai-settings`), [shopId]);
  const { busy, error: submitError, done, run } = useSubmit();
  const settings = data?.settings ?? data?.aiSettings ?? data;
  const provider = settings && pick(settings, 'provider', 'providerName', 'provider_name');
  const providerConfigured = settings
    ? (settings.providerConfigured ?? settings.provider_configured ?? Boolean(provider && provider !== 'none'))
    : false;
  const enabled = Boolean(settings?.enabled);
  const usage = settings?.usage ?? {};
  const used = pick(usage, 'messagesUsed', 'messages_used', 'used', 'messageCount', 'message_count')
    ?? pick(settings, 'messagesUsed', 'messages_used');
  const limit = pick(usage, 'messagesLimit', 'messages_limit', 'limit', 'messageLimit', 'message_limit')
    ?? pick(settings, 'messagesLimit', 'messages_limit');

  return (
    <section className={cardCls}>
      <h3 className={`mb-3 flex min-w-0 flex-wrap items-center gap-2.5 break-words ${sectionTitleCls}`}>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#ec2c7d,#8e1245)] text-white shadow-[0_10px_22px_rgba(216,17,95,0.30)]">
          <IconSparkles className="h-5 w-5" />
        </span>
        {t('AI setting နဲ့ အသုံးပြုမှု')}
        {data && (
          <span className={`${chipCls} gap-1.5 py-1 font-bold ${providerConfigured && enabled
            ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
            {providerConfigured
              ? (enabled ? t('ဖွင့်ထားတယ်') : t('ပိတ်ထားတယ်'))
              : t('AI provider မသတ်မှတ်ရသေးပါ')}
          </span>
        )}
      </h3>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && !providerConfigured && (
        <p role="alert" className="flex items-start gap-3 rounded-[20px] border border-warning-soft bg-warning-soft/60 p-4 text-sm leading-relaxed text-warning">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-warning-soft">
            <IconAlert className="h-5 w-5" />
          </span>
          <span className="min-w-0 pt-1.5">
            {t('AI provider မသတ်မှတ်ရသေးလို့ အခုအကြံပေးချက်တွေက ဆိုင်ပစ္စည်းစာရင်းအပေါ် အခြေခံတဲ့ ပုံမှန်ရှာဖွေမှုသာ ဖြစ်ပါတယ်။')}
          </span>
        </p>
      )}
      {data && providerConfigured && (
        <dl className="divide-y divide-line text-sm">
          <div className="flex min-h-[52px] items-center justify-between gap-4 py-3">
            <dt className="shrink-0 text-muted">Provider</dt>
            <dd className="min-w-0 break-words text-right font-bold tabular-nums text-ink">
              {provider}{pick(settings, 'model') ? ` · ${pick(settings, 'model')}` : ''}
            </dd>
          </div>
          <div className="flex min-h-[52px] items-center justify-between gap-4 py-3">
            <dt className="text-muted">{t('ဒီလ အသုံးပြုမှု')}</dt>
            <dd className="min-w-0 break-words text-right font-bold tabular-nums text-ink">
              {used != null ? `${used}${limit != null ? ` / ${limit}` : ''}` : '—'}
            </dd>
          </div>
        </dl>
      )}
      {data && (
        <label className="mt-2 flex min-h-[72px] cursor-pointer items-center gap-3.5 border-t border-line py-4 text-sm leading-relaxed text-ink">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t('AI အကူ ဖွင့်ထားမယ်')}</span>
            {!providerConfigured && (
              <span className="mt-0.5 block text-meta text-muted">
                {t('provider သတ်မှတ်ပြီးမှ ဖွင့်လို့ရမယ်')}
              </span>
            )}
          </span>
          <input
            type="checkbox"
            className="peer sr-only"
            checked={enabled}
            disabled={busy || readOnly || !providerConfigured}
            onChange={(e) => run(async () => {
              await api.patch(`/shops/${shopId}/ai-settings`, { enabled: e.target.checked });
              reload();
            }, t('သိမ်းပြီးပြီ'))}
          />
          <span aria-hidden="true"
            className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors after:absolute after:top-[3px] after:h-[26px] after:w-[26px] after:rounded-full after:bg-white after:transition-all peer-disabled:opacity-40 ${
              enabled
                ? 'bg-[linear-gradient(90deg,#ec2c7d,#d8115f)] after:right-[3px]'
                : 'bg-line-strong after:left-[3px]'}`} />
        </label>
      )}
      <div className="mt-3 space-y-2">
        <SubmitFeedback error={submitError} />
        <Toast text={done} />
      </div>
    </section>
  );
}

export default function Assistant() {
  const { t } = useI18n();
  const { shopId } = useParams();
  const { shop, readOnly } = useOutletContext();
  const [messages, setMessages] = useState([
    { role: 'assistant', content: WELCOME, products: [] },
  ]);
  const [input, setInput] = useState('');
  const { busy, error, run } = useSubmit();
  const bottomRef = useRef(null);

  async function send(text) {
    const message = text.trim();
    if (!message || busy) return;
    setInput('');
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((arr) => [...arr, { role: 'user', content: message, products: [] }]);
    await run(async () => {
      const res = await api.post(`/shops/${shopId}/assistant`, { message, history });
      setMessages((arr) => [
        ...arr,
        { role: 'assistant', content: res.reply, products: res.products || [] },
      ]);
      requestAnimationFrame(() =>
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
    });
  }

  // Display-only translation: the welcome message and quick-prompt
  // user bubbles. Backend replies and free-typed user text stay as-is;
  // the stored/sent content is never changed.
  const displayContent = (m, i) => {
    if (i === 0 && m.role === 'assistant') return t(m.content);
    if (m.role === 'user' && QUICK_PROMPTS.includes(m.content)) return t(m.content);
    return m.content;
  };

  return (
    <div className="min-w-0 space-y-5">
      <OfflineBanner />
      <PageHeader
        title={(
          <span className="inline-flex max-w-full min-w-0 items-center gap-3 break-words">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#ec2c7d,#8e1245)] text-white shadow-[0_12px_26px_rgba(216,17,95,0.32)]">
              <IconSparkles className="h-5 w-5" />
            </span>
            {t('AI အကူ')}
          </span>
        )}
        subtitle={t('ဆိုင်မှာရှိတဲ့ ပစ္စည်းနဲ့ ဈေးနှုန်းအတိုင်း အကြံပေးပါတယ်')} />

      <AiSettings shopId={shopId} readOnly={readOnly} />

      <section className={cardCls}>
        <p className={eyebrowCls}>{t('အကြံပြုထားသော မေးခွန်းများ')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} type="button" disabled={busy}
              className="flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-line bg-surface-2 px-4 py-2.5 text-left text-meta font-semibold text-ink shadow-sm transition hover:border-line-strong hover:bg-primary-soft hover:text-primary disabled:opacity-60"
              onClick={() => send(q)}>
              <IconSparkles className="h-4 w-4 shrink-0 text-brand" />
              <span className="min-w-0 break-words">{t(q)}</span>
              <IconChevronRight className="h-4 w-4 shrink-0 text-faint" />
            </button>
          ))}
        </div>
      </section>

      <section className="min-w-0 space-y-3.5 rounded-[24px] border border-line bg-[linear-gradient(180deg,var(--color-surface-2),var(--color-surface))] p-4 shadow-[0_14px_36px_rgba(190,40,100,0.11)] sm:p-5">
        <h3 className={`flex items-center gap-2.5 ${sectionTitleCls}`}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#ec2c7d,#8e1245)] text-white shadow-[0_10px_22px_rgba(216,17,95,0.30)]">
            <IconSparkles className="h-5 w-5" />
          </span>
          {t('စကားပြောခန်း')}
        </h3>
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user'
            ? 'flex justify-end'
            : 'flex items-end justify-start gap-2'}>
            {m.role !== 'user' && (
              <span aria-hidden="true" className="mb-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#f48fb8,#e91e7a)] text-white shadow-[0_6px_14px_rgba(216,17,95,0.28)]">
                <IconSparkles className="h-4 w-4" />
              </span>
            )}
            <div className={`min-w-0 max-w-[86%] break-words px-4 py-3.5 text-sm leading-relaxed sm:max-w-[76%] ${
              m.role === 'user'
                ? 'rounded-[22px] rounded-br-md bg-[linear-gradient(135deg,#ec2c7d,#d8115f)] text-white shadow-[0_12px_26px_rgba(216,17,95,0.30)]'
                : 'rounded-[22px] rounded-bl-md border border-line bg-surface text-ink shadow-[0_8px_22px_rgba(190,40,100,0.08)]'}`}>
              <p className="whitespace-pre-line break-words leading-relaxed">{displayContent(m, i)}</p>
              {m.products?.length > 0 && (
                <div className="mt-3 space-y-2">
                  {m.products.map((p) => (
                    <div key={p.id}
                      className="flex min-h-[76px] items-center gap-[13px] rounded-[18px] border border-line bg-[linear-gradient(165deg,var(--color-surface),var(--color-surface-2))] p-3 shadow-[0_10px_24px_rgba(190,40,100,0.10)]">
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt="" loading="lazy"
                          className="h-14 w-14 shrink-0 rounded-[16px] object-cover shadow-sm" />
                      ) : (
                        <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[16px] bg-[linear-gradient(150deg,#ffe0ec,#ffb9d2)] text-[#c2185b]">
                          <IconSparkles className="h-6 w-6" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-semibold leading-relaxed text-ink">{p.name}</p>
                        <p className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-extrabold tabular-nums text-primary">
                            {formatMinor(p.priceMinor, shop.currency_code)}
                          </span>
                          <span className="inline-flex items-center rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-bold leading-[1.4] text-primary">
                            {t('လက်ကျန်')} {p.stock}
                          </span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <p role="status" className="flex w-fit max-w-full items-center gap-2.5 break-words rounded-[20px] rounded-bl-md border border-line bg-surface px-4 py-3 text-sm text-muted shadow-sm">
            <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 rounded-full border-[2.5px] border-line border-t-brand motion-safe:animate-spin" />
            {t('ရှာနေပါတယ်…')}
          </p>
        )}
        <SubmitFeedback error={error} />
        <div ref={bottomRef} className="scroll-mb-[calc(11rem+env(safe-area-inset-bottom))] md:scroll-mb-28" />
      </section>

      <form
        className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 rounded-full border border-line bg-surface p-1.5 shadow-[0_14px_34px_rgba(190,40,100,0.14)] transition focus-within:border-line-strong md:bottom-4"
        onSubmit={(e) => { e.preventDefault(); send(input); }}
      >
        <span aria-hidden="true" className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-brand">
          <IconSparkles className="h-[18px] w-[18px]" />
        </span>
        <input
          className="min-h-11 min-w-0 flex-1 bg-transparent px-1 text-base text-ink outline-none placeholder:text-muted"
          placeholder={t('ဥပမာ — ဝက်ခြံအတွက် ၃ သောင်းအောက်')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" aria-label={t('မေးမယ်')} title={t('မေးမယ်')}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#ec2c7d,#d8115f)] text-white shadow-[0_10px_22px_rgba(216,17,95,0.34)] transition hover:brightness-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          disabled={busy || !input.trim()}>
          <IconSend className="h-5 w-5" />
          <span className="sr-only">{t('မေးမယ်')}</span>
        </button>
      </form>
      <p className="text-center text-meta leading-relaxed text-faint">
        {t('အကြံပေးချက်များသည် ဆိုင်ပစ္စည်းအချက်အလက်အပေါ် အခြေခံပြီး ဆေးကုသမှု အစားထိုး မဟုတ်ပါ။')}
      </p>
    </div>
  );
}
