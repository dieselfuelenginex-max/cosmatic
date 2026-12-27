import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { CURRENCIES } from '../lib/money.js';
import { isValidSlug, slugForName, slugify } from '../lib/slug.js';
import { IconChevronRight, IconLogout, IconPlus, IconShield, IconStore, IconUser } from '../components/icons.jsx';
import {
  Empty, ErrorBox, Field, Loading, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, inputCls, pageTitleCls, sectionTitleCls,
  useLoad, useSubmit,
} from '../components/ui.jsx';

export default function Shops() {
  const { user, signOut, isPlatformAdmin } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const { loading, data, error, reload } = useLoad(() => api.get('/shops'));
  const { busy, error: submitError, run } = useSubmit();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [currencyCode, setCurrencyCode] = useState('MMK');

  return (
    <main className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-6 lg:px-10">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-2">
          <p className="text-lg font-bold tracking-wide text-primary">COSMATIC</p>
          <HeaderControls />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <h1 className={pageTitleCls}>{t('ကျွန်တော့်ဆိုင်များ')}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {isPlatformAdmin && (
            <Link to="/platform" className={btnGhostCls}>
              <IconShield className="h-4 w-4" />
              {t('Platform စီမံခန့်ခွဲမှု')}
            </Link>
          )}
          <Link to="/account" className={btnGhostCls}>
            <IconUser className="h-4 w-4" />
            {t('အကောင့်')}
          </Link>
          <button className={btnGhostCls} onClick={async () => { await signOut(); navigate('/login'); }}>
            <IconLogout className="h-4 w-4" />
            {t('ထွက်')}
          </button>
        </div>
        </div>
      </header>

      {user && !user.emailVerified && (
        <p className="mb-4 rounded-card border border-warning-soft bg-warning-soft/60 p-3 text-sm text-warning">
          {t('Email အတည်ပြုရန် လိုအပ်ပါတယ်')}{' '}
          <Link to="/account" className="font-semibold underline">{t('အကောင့်')}</Link>
        </p>
      )}
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && data.shops.length === 0 && (
        <Empty text={t('ဆိုင် မရှိသေးပါ — အောက်မှာ ဆိုင်အသစ် ဆောက်ပါ')} />
      )}
      <div className="space-y-3">
        {data?.shops.map((shop) => (
          <Link key={shop.id} to={`/shops/${shop.id}`}
            className={`${cardCls} flex items-center gap-3 hover:border-brand/40`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime text-primary-deep">
              <IconStore className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-ink">{shop.name}</span>
              <span className="block truncate text-sm text-muted">
                {shop.slug} · {shop.currency_code} · {shop.role === 'OWNER' ? t('ပိုင်ရှင်') : shop.role || 'Manager'}
              </span>
            </span>
            <IconChevronRight className="h-5 w-5 shrink-0 text-muted" />
          </Link>
        ))}
      </div>

      <section className={`${cardCls} mt-8`}>
        <h2 className={`mb-3 flex items-center gap-3 ${sectionTitleCls}`}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
            <IconPlus className="h-4 w-4" />
          </span>
          {t('ဆိုင်အသစ် ဆောက်မယ်')}
        </h2>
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
          <Field label={t('ဆိုင်နာမည်')}>
            <input className={inputCls} required maxLength={200} value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug((prev) => slugForName(e.target.value, prev));
              }} />
          </Field>
          <Field label={t('Slug (အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ)')}>
            <input className={inputCls} value={slug}
              onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} />
            <span className="mt-1 block text-xs text-muted">
              {t('ဆိုင်နာမည် မြန်မာလိုဆိုရင် အလိုအလျောက် ဖြည့်ပေးမယ် — ကိုယ်ကြိုက်သလို ပြင်လို့ရတယ်')}
            </span>
          </Field>
          <Field label={t('ငွေကြေး (နောက်မှ ပြောင်းလို့မရပါ)')}>
            <select className={inputCls} value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <button className={btnCls} disabled={busy}>
            <IconPlus className="h-4 w-4" />
            {t('ဆောက်မယ် (Trial ၁၄ ရက် အခမဲ့)')}
          </button>
          <SubmitFeedback error={submitError} />
        </form>
      </section>
    </main>
  );
}
