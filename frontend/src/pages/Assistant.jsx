import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  ErrorBox, Loading, PageHeader, SubmitFeedback, btnCls, cardCls, chipCls,
  eyebrowCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';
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
    <div role="alert" className="flex items-center gap-3 rounded-card border border-warning-soft bg-warning-soft/60 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-warning-soft text-warning">
        <IconAlert className="h-5 w-5" />
      </span>
      <p className="min-w-0 text-sm leading-relaxed text-ink">
        <b className="font-extrabold">{t('အင်တာနက် ပြတ်နေပါတယ်')}</b>
        {' — '}{t('ပြန်ချိတ်မိရင် ဆက်လုပ်နိုင်ပါတယ်')}
      </p>
    </div>
  );
}

function Toast({ text }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-center gap-2.5 rounded-control bg-primary-deep px-4 py-3.5 text-sm leading-relaxed text-white">
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-lime text-primary-deep">
        <IconCheck className="h-3.5 w-3.5" />
      </span>
      {text}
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
      <h3 className={`mb-3 flex flex-wrap items-center gap-2.5 ${sectionTitleCls}`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-tint text-brand">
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
        <p role="alert" className="flex items-start gap-3 rounded-card border border-warning-soft bg-warning-soft/60 p-4 text-sm leading-relaxed text-warning">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-warning-soft">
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
            <dt className="text-muted">Provider</dt>
            <dd className="text-right font-bold tabular-nums text-ink">
              {provider}{pick(settings, 'model') ? ` · ${pick(settings, 'model')}` : ''}
            </dd>
          </div>
          <div className="flex min-h-[52px] items-center justify-between gap-4 py-3">
            <dt className="text-muted">{t('ဒီလ အသုံးပြုမှု')}</dt>
            <dd className="text-right font-bold tabular-nums text-ink">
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
                ? 'bg-brand after:right-[3px]'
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
    <div className="space-y-5">
      <OfflineBanner />
      <PageHeader
        title={(
          <span className="inline-flex items-center gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-tint text-brand">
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
              className="flex min-h-11 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 py-2.5 text-left text-meta font-semibold text-muted disabled:bg-surface-2 disabled:opacity-60"
              onClick={() => send(q)}>
              <IconSparkles className="h-4 w-4 shrink-0 text-brand" />
              <span>{t(q)}</span>
              <IconChevronRight className="h-4 w-4 shrink-0 text-faint" />
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-card border border-line bg-tint/40 p-5">
        <h3 className={`flex items-center gap-2.5 ${sectionTitleCls}`}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-surface text-brand">
            <IconSparkles className="h-5 w-5" />
          </span>
          {t('စကားပြောခန်း')}
        </h3>
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`max-w-[92%] rounded-card p-4 text-sm leading-relaxed sm:max-w-[80%] ${
              m.role === 'user'
                ? 'border border-line bg-surface text-ink'
                : 'bg-tint text-ink'}`}>
              <p className="whitespace-pre-line leading-relaxed">{displayContent(m, i)}</p>
              {m.products?.length > 0 && (
                <div className="mt-3 space-y-2">
                  {m.products.map((p) => (
                    <div key={p.id}
                      className="flex min-h-[72px] items-center gap-[13px] rounded-card border border-line bg-surface p-3">
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt="" loading="lazy"
                          className="h-[46px] w-[46px] shrink-0 rounded-[13px] object-cover" />
                      ) : (
                        <span aria-hidden="true" className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[13px] bg-tint text-brand">
                          <IconSparkles className="h-5 w-5" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold leading-relaxed text-ink">{p.name}</p>
                        <p className="font-extrabold tabular-nums text-ink">
                          {formatMinor(p.priceMinor, shop.currency_code)}
                          <span className="font-normal text-muted">
                            {' '}· {t('လက်ကျန်')} {p.stock}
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
          <p role="status" className="flex items-center gap-2.5 text-sm text-muted">
            <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 rounded-full border-[2.5px] border-line border-t-brand motion-safe:animate-spin" />
            {t('ရှာနေပါတယ်…')}
          </p>
        )}
        <SubmitFeedback error={error} />
        <div ref={bottomRef} />
      </section>

      <form
        className="flex gap-2"
        onSubmit={(e) => { e.preventDefault(); send(input); }}
      >
        <div className="relative min-w-0 flex-1">
          <IconSparkles className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
          <input
            className={`${inputCls} h-[50px] border-line-strong pl-11`}
            placeholder={t('ဥပမာ — ဝက်ခြံအတွက် ၃ သောင်းအောက်')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </div>
        <button className={`${btnCls} min-h-12 gap-2 px-5 font-extrabold disabled:bg-surface-2 disabled:text-muted disabled:opacity-100`} disabled={busy || !input.trim()}>
          <IconSend className="h-4 w-4" />
          {t('မေးမယ်')}
        </button>
      </form>
      <p className="text-meta leading-relaxed text-faint">
        {t('အကြံပေးချက်များသည် ဆိုင်ပစ္စည်းအချက်အလက်အပေါ် အခြေခံပြီး ဆေးကုသမှု အစားထိုး မဟုတ်ပါ။')}
      </p>
    </div>
  );
}
