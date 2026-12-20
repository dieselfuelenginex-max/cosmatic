import { useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  ErrorBox, Loading, PageHeader, SubmitFeedback, btnCls, cardCls, chipCls,
  eyebrowCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import { pick } from '../lib/shape.js';
import { IconChevronRight, IconSend, IconSparkles } from '../components/icons.jsx';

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
      <h3 className={`mb-2 flex flex-wrap items-center gap-2 ${sectionTitleCls}`}>
        <IconSparkles className="h-[18px] w-[18px] text-primary" />
        {t('AI setting နဲ့ အသုံးပြုမှု')}
        {data && (
          <span className={`${chipCls} ${providerConfigured && enabled
            ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
            {providerConfigured
              ? (enabled ? t('ဖွင့်ထားတယ်') : t('ပိတ်ထားတယ်'))
              : t('AI provider မသတ်မှတ်ရသေးပါ')}
          </span>
        )}
      </h3>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && !providerConfigured && (
        <p className="text-sm text-warning">
          {t('AI provider မသတ်မှတ်ရသေးလို့ အခုအကြံပေးချက်တွေက ဆိုင်ပစ္စည်းစာရင်းအပေါ် အခြေခံတဲ့ ပုံမှန်ရှာဖွေမှုသာ ဖြစ်ပါတယ်။')}
        </p>
      )}
      {data && providerConfigured && (
        <dl className="divide-y divide-line text-sm">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-muted">Provider</dt>
            <dd className="font-medium text-ink">
              {provider}{pick(settings, 'model') ? ` · ${pick(settings, 'model')}` : ''}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-muted">{t('ဒီလ အသုံးပြုမှု')}</dt>
            <dd className="font-medium text-ink">
              {used != null ? `${used}${limit != null ? ` / ${limit}` : ''}` : '—'}
            </dd>
          </div>
        </dl>
      )}
      {data && (
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy || readOnly || !providerConfigured}
            onChange={(e) => run(async () => {
              await api.patch(`/shops/${shopId}/ai-settings`, { enabled: e.target.checked });
              reload();
            }, t('သိမ်းပြီးပြီ'))}
          />
          {t('AI အကူ ဖွင့်ထားမယ်')}
          {!providerConfigured && (
            <span className="text-muted">({t('provider သတ်မှတ်ပြီးမှ ဖွင့်လို့ရမယ်')})</span>
          )}
        </label>
      )}
      <SubmitFeedback error={submitError} done={done} />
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
    <div className="space-y-4">
      <PageHeader
        title={(
          <span className="inline-flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-tint text-primary">
              <IconSparkles className="h-5 w-5" />
            </span>
            {t('AI အကူ')}
          </span>
        )}
        subtitle={t('ဆိုင်မှာရှိတဲ့ ပစ္စည်းနဲ့ ဈေးနှုန်းအတိုင်း အကြံပေးပါတယ်')} />

      <AiSettings shopId={shopId} readOnly={readOnly} />

      <section className={cardCls}>
        <p className={eyebrowCls}>{t('အကြံပြုထားသော မေးခွန်းများ')}</p>
        <div className="mt-2.5 space-y-2">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} type="button" disabled={busy}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-control bg-tint px-3.5 py-2.5 text-left text-sm font-medium text-primary disabled:opacity-40"
              onClick={() => send(q)}>
              <IconSparkles className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">{t(q)}</span>
              <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-[12px] border border-line bg-tint/40 p-4">
        <h3 className={`flex items-center gap-2 ${sectionTitleCls}`}>
          <IconSparkles className="h-[18px] w-[18px] text-primary" />
          {t('စကားပြောခန်း')}
        </h3>
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`max-w-[92%] rounded-2xl p-3.5 text-sm sm:max-w-[80%] ${
              m.role === 'user'
                ? 'border border-line bg-surface text-ink'
                : 'bg-tint text-ink'}`}>
              <p className="whitespace-pre-line">{displayContent(m, i)}</p>
              {m.products?.length > 0 && (
                <div className="mt-3 space-y-2">
                  {m.products.map((p) => (
                    <div key={p.id}
                      className="flex items-center gap-3 rounded-card border border-line bg-surface p-2.5">
                      {p.imageUrl && (
                        <img src={p.imageUrl} alt="" loading="lazy"
                          className="h-14 w-14 shrink-0 rounded-control object-cover" />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{p.name}</p>
                        <p className="font-semibold text-ink">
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
        {busy && <p className="text-sm text-muted">{t('ရှာနေပါတယ်…')}</p>}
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
            className={`${inputCls} pl-10`}
            placeholder={t('ဥပမာ — ဝက်ခြံအတွက် ၃ သောင်းအောက်')}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </div>
        <button className={`${btnCls} gap-1.5 px-5`} disabled={busy || !input.trim()}>
          <IconSend className="h-4 w-4" />
          {t('မေးမယ်')}
        </button>
      </form>
      <p className="text-xs text-muted">
        {t('အကြံပေးချက်များသည် ဆိုင်ပစ္စည်းအချက်အလက်အပေါ် အခြေခံပြီး ဆေးကုသမှု အစားထိုး မဟုတ်ပါ။')}
      </p>
    </div>
  );
}
