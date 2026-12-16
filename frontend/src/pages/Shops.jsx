import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { CURRENCIES } from '../lib/money.js';
import { isValidSlug, slugForName, slugify } from '../lib/slug.js';
import {
  Empty, ErrorBox, Field, Loading, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, inputCls, pageTitleCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';

export default function Shops() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { loading, data, error, reload } = useLoad(() => api.get('/shops'));
  const { busy, error: submitError, run } = useSubmit();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [currencyCode, setCurrencyCode] = useState('MMK');

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <header className="mb-6 flex items-center justify-between">
        <div><p className="text-lg font-bold tracking-wide text-primary">COSMATIC</p>
        <h1 className={pageTitleCls}>ကျွန်တော့်ဆိုင်များ</h1></div>
        <button className={btnGhostCls} onClick={async () => { await signOut(); navigate('/login'); }}>
          ထွက်မယ်{user?.dev ? ' (dev)' : ''}
        </button>
      </header>

      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && data.shops.length === 0 && <Empty text="ဆိုင် မရှိသေးပါ — အောက်မှာ ဆိုင်အသစ် ဆောက်ပါ" />}
      <div className="space-y-3">
        {data?.shops.map((shop) => (
          <Link key={shop.id} to={`/shops/${shop.id}`} className={`${cardCls} flex items-center gap-3 hover:border-brand/40`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime text-sm font-bold text-primary">
              {(shop.name || 'C').trim().charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold text-ink">{shop.name}</span>
              <span className="block text-sm text-muted">
                {shop.slug} · {shop.currency_code} · {shop.role === 'OWNER' ? 'ပိုင်ရှင်' : 'Manager'}
              </span>
            </span>
          </Link>
        ))}
      </div>

      <section className={`${cardCls} mt-8`}>
        <h2 className={`mb-3 ${sectionTitleCls}`}>ဆိုင်အသစ် ဆောက်မယ်</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              // Never submit an empty/invalid slug (e.g. owner cleared
              // the field): generate one so creation cannot silently
              // do nothing.
              const finalSlug = isValidSlug(slug) ? slug : (slugify(slug) || slugForName(name));
              if (finalSlug !== slug) setSlug(finalSlug);
              const res = await api.post('/shops', { name, slug: finalSlug, currencyCode });
              navigate(`/shops/${res.shop.id}`);
            });
          }}
        >
          <Field label="ဆိုင်နာမည်">
            <input className={inputCls} required maxLength={200} value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug((prev) => slugForName(e.target.value, prev));
              }} />
          </Field>
          <Field label="Slug (အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ)">
            <input className={inputCls} value={slug}
              onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} />
            <span className="mt-1 block text-xs text-muted">
              ဆိုင်နာမည် မြန်မာလိုဆိုရင် အလိုအလျောက် ဖြည့်ပေးမယ် — ကိုယ်ကြိုက်သလို ပြင်လို့ရတယ်
            </span>
          </Field>
          <Field label="ငွေကြေး (နောက်မှ ပြောင်းလို့မရပါ)">
            <select className={inputCls} value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <button className={btnCls} disabled={busy}>ဆောက်မယ် (Trial ၁၄ ရက် အခမဲ့)</button>
          <SubmitFeedback error={submitError} />
        </form>
      </section>
    </main>
  );
}
