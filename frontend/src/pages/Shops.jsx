import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { CURRENCIES } from '../lib/money.js';
import { isValidSlug, slugForName, slugify } from '../lib/slug.js';
import { IconChevronRight, IconLogout, IconPlus, IconShield } from '../components/icons.jsx';
import {
  Empty, ErrorBox, Field, Loading, SubmitFeedback,
  btnCls, cardCls, inputCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import {
  AmberAlert, InitialAvatar, ShopLogo, StatusChip, groupCapCls, hostOf,
  rowMetaCls, rowNameCls, setGroupCls,
} from './ShopLayout.jsx';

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
    <main className="mx-auto w-full max-w-2xl px-5 pb-6 pt-3.5 md:px-[30px] md:py-[26px] lg:px-10">
      <div className="flex flex-col gap-5">
        <header>
          <div className="flex min-h-12 items-center justify-between gap-3">
            <span className="block leading-[1.1]">
              <span className="block text-[17px] font-extrabold tracking-[0.07em] text-primary">COSMATIC</span>
              <span className="mt-0.5 block text-[8.5px] font-bold uppercase tracking-[0.24em] text-faint">
                Shop Management
              </span>
            </span>
            <HeaderControls />
          </div>
          <h1 className="mt-5 text-[23px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink lg:text-[26px]">
            {t('ကျွန်တော့်ဆိုင်များ')}
          </h1>
          {user && (
            <p className="mt-[5px] break-all text-[13px] leading-[1.55] text-muted">{user.email}</p>
          )}
        </header>

        {user && (
          <Link to="/account"
            className="flex min-h-[76px] items-center gap-3.5 rounded-[18px] border border-line bg-surface py-3 pl-3 pr-4">
            <InitialAvatar name={user.displayName || user.email} size={52} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-extrabold leading-[1.35] text-ink">
                {user.displayName || user.email}
              </span>
              <span className="block truncate text-[11.5px] leading-[1.4] text-muted">
                {user.email}
              </span>
            </span>
            <IconChevronRight className="h-[19px] w-[19px] shrink-0 text-faint" />
          </Link>
        )}

        {user && !user.emailVerified && (
          <AmberAlert action={(
            <Link to="/account"
              className="-my-3 whitespace-nowrap px-1 py-3 text-[13px] font-extrabold text-primary">
              {t('အကောင့်')} →
            </Link>
          )}>
            <b className="font-extrabold">{t('Email အတည်ပြုရန် လိုအပ်ပါတယ်')}</b>
          </AmberAlert>
        )}

        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && data.shops.length === 0 && (
          <Empty text={t('ဆိုင် မရှိသေးပါ — အောက်မှာ ဆိုင်အသစ် ဆောက်ပါ')} />
        )}
        {data && data.shops.length > 0 && (
          <>
            <p className={groupCapCls}>{t('သင့်ဆိုင်များ')}</p>
            <div className={setGroupCls}>
              {data.shops.map((shop, i) => (
                <Link key={shop.id} to={`/shops/${shop.id}`}
                  className="flex min-h-[72px] items-center gap-3.5 border-b border-line py-4 last:border-b-0">
                  <ShopLogo shop={shop} size={46} index={i} />
                  <span className="min-w-0 flex-1">
                    <span className={`block ${rowNameCls}`}>{shop.name}</span>
                    <span className={`block ${rowMetaCls}`}>
                      {hostOf()}/s/{shop.slug} · {shop.currency_code}
                    </span>
                  </span>
                  {shop.role === 'OWNER'
                    ? <StatusChip tone="dark">★ {t('ပိုင်ရှင်')}</StatusChip>
                    : <StatusChip tone="grey">{shop.role || 'Manager'}</StatusChip>}
                  <IconChevronRight className="h-[19px] w-[19px] shrink-0 text-faint" />
                </Link>
              ))}
            </div>
          </>
        )}

        <p className={groupCapCls}>{t('ဆိုင်အသစ် ဆောက်မယ်')}</p>
        <section className={cardCls}>
          <form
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
            <div className="space-y-5">
              <Field label={t('ဆိုင်နာမည်')}>
                <input className={inputCls} required maxLength={200} value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!slugTouched) setSlug((prev) => slugForName(e.target.value, prev));
                  }} />
              </Field>
              <div>
                <Field label={t('Slug (အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ)')}>
                  <input className={inputCls} value={slug} autoCapitalize="none"
                    onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} />
                </Field>
                <p className="mt-2 text-[12.5px] leading-[1.5] text-muted">
                  {t('ဆိုင်နာမည် မြန်မာလိုဆိုရင် အလိုအလျောက် ဖြည့်ပေးမယ် — ကိုယ်ကြိုက်သလို ပြင်လို့ရတယ်')}
                </p>
              </div>
              <Field label={t('ငွေကြေး (နောက်မှ ပြောင်းလို့မရပါ)')}>
                <select className={inputCls} value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <button className={`${btnCls} mt-[26px] min-h-[54px] w-full text-base sm:w-auto`} disabled={busy}>
              <IconPlus className="h-[18px] w-[18px]" />
              {t('ဆောက်မယ် (Trial ၁၄ ရက် အခမဲ့)')}
            </button>
            <div className="mt-3">
              <SubmitFeedback error={submitError} />
            </div>
          </form>
        </section>

        <div className="flex flex-wrap gap-2.5">
          {isPlatformAdmin && (
            <Link to="/platform"
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-control border border-line-strong bg-surface px-3.5 text-sm font-bold text-primary">
              <IconShield className="h-[18px] w-[18px]" />
              {t('Platform စီမံခန့်ခွဲမှု')}
            </Link>
          )}
          <button type="button"
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-control border border-danger-soft bg-surface px-3.5 text-sm font-bold text-danger"
            onClick={async () => { await signOut(); navigate('/login'); }}>
            <IconLogout className="h-[18px] w-[18px]" />
            {t('ထွက်')}
          </button>
        </div>
      </div>
    </main>
  );
}
