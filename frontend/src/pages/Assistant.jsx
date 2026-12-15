import { useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { formatMinor } from '../lib/money.js';
import {
  SubmitFeedback, btnCls, cardCls, inputCls, useSubmit,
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
    <div className="space-y-3">
      <section className={cardCls}>
        <h2 className="font-semibold">AI အရောင်းအကူ</h2>
        <p className="mt-1 text-sm text-slate-500">
          ဆိုင်မှာရှိတဲ့ ပစ္စည်းနဲ့ ဈေးနှုန်းအတိုင်း အကြံပေးပါတယ်။
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((q) => (
            <button key={q} type="button" disabled={busy}
              className="min-h-11 whitespace-nowrap rounded-full border border-pink-300 px-3 py-2 text-sm text-pink-700 disabled:opacity-40"
              onClick={() => send(q)}>
              {q}
            </button>
          ))}
        </div>
      </section>

      <div className="space-y-3">
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`max-w-[92%] rounded-2xl p-3 text-sm sm:max-w-[80%] ${
              m.role === 'user'
                ? 'bg-pink-600 text-white'
                : 'border border-slate-200 bg-white text-slate-800'}`}>
              <p className="whitespace-pre-line">{m.content}</p>
              {m.products?.length > 0 && (
                <div className="mt-3 space-y-2">
                  {m.products.map((p) => (
                    <div key={p.id}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2">
                      {p.imageUrl && (
                        <img src={p.imageUrl} alt="" loading="lazy"
                          className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800">{p.name}</p>
                        <p className="text-pink-700">
                          {formatMinor(p.priceMinor, shop.currency_code)}
                          <span className="text-slate-500"> · stock {p.stock} ခု</span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-sm text-slate-500">ရှာနေပါတယ်…</p>}
        <SubmitFeedback error={error} />
        <div ref={bottomRef} />
      </div>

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
        <button className={btnCls} disabled={busy || !input.trim()}>ပို့မယ်</button>
      </form>
      <p className="text-xs text-slate-400">
        အကြံပေးချက်များသည် ဆိုင်ပစ္စည်းအချက်အလက်အပေါ် အခြေခံပြီး
        ဆေးကုသမှု အစားထိုး မဟုတ်ပါ။
      </p>
    </div>
  );
}
