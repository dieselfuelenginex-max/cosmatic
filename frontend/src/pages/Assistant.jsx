import { useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import {
  PageHeader, SubmitFeedback, btnCls, cardCls, eyebrowCls, inputCls,
  sectionTitleCls, useSubmit,
} from '../components/ui.jsx';

const QUICK_PROMPTS = [
  'အဆီပြန်အသားအရေအတွက်',
  'ဝက်ခြံအတွက် ၃ သောင်းအောက်',
  'နေကာခရင်မ်',
  'အမဲစက်အတွက် စီရမ်',
  'ထိခိုက်လွယ်အသားအရေအတွက်',
];

export default function Assistant() {
  const { shopId } = useParams();
  const { shop } = useOutletContext();
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'မင်္ဂလာပါ။ အသားအရေအမျိုးအစား၊ စိုးရိမ်ချက် (ဝက်ခြံ၊ အမဲစက်…) ' +
        'နဲ့ ဘတ်ဂျက် ပြောပြရင် ဆိုင်မှာရှိတဲ့ ပစ္စည်းထဲက ရွေးပေးပါမယ်။',
      products: [],
    },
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

  return (
    <div className="space-y-4">
      <PageHeader title="AI အကူ"
        subtitle="ဆိုင်မှာရှိတဲ့ ပစ္စည်းနဲ့ ဈေးနှုန်းအတိုင်း အကြံပေးပါတယ်" />

      <section className={cardCls}>
        <p className={eyebrowCls}>Suggested prompts</p>
        <div className="mt-2.5 space-y-2">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} type="button" disabled={busy}
              className="flex min-h-11 w-full items-center justify-between rounded-control bg-tint px-3.5 py-2.5 text-left text-sm font-medium text-primary disabled:opacity-40"
              onClick={() => send(q)}>
              {q}
              <span aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      </section>

      <section className={`${cardCls} space-y-3 bg-tint/40`}>
        <h3 className={sectionTitleCls}>စကားပြောခန်း</h3>
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`max-w-[92%] rounded-2xl p-3.5 text-sm sm:max-w-[80%] ${
              m.role === 'user'
                ? 'border border-line bg-surface text-ink'
                : 'bg-tint text-ink'}`}>
              <p className="whitespace-pre-line">{m.content}</p>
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
                          <span className="text-muted"> · stock {p.stock} ခု</span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-sm text-muted">ရှာနေပါတယ်…</p>}
        <SubmitFeedback error={error} />
        <div ref={bottomRef} />
      </section>

      <form
        className="flex gap-2"
        onSubmit={(e) => { e.preventDefault(); send(input); }}
      >
        <input
          className={`${inputCls} min-w-0 flex-1`}
          placeholder="ဥပမာ — ဝက်ခြံအတွက် ၃ သောင်းအောက်"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className={btnCls} disabled={busy || !input.trim()}>မေးမယ်</button>
      </form>
      <p className="text-xs text-muted">
        အကြံပေးချက်များသည် ဆိုင်ပစ္စည်းအချက်အလက်အပေါ် အခြေခံပြီး
        ဆေးကုသမှု အစားထိုး မဟုတ်ပါ။
      </p>
    </div>
  );
}
