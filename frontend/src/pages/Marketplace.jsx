import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n, LangToggle } from '../lib/i18n.jsx';
import { ThemeToggle } from '../lib/theme.jsx';
import { BrandWordmark, Empty, ErrorBox, Loading } from '../components/ui.jsx';
import { IconChevronRight, IconSearch } from '../components/icons.jsx';

/* KB marketplace (audit §6): porcelain hero, neutral search,
   flat hairline shop cards. Visual only — fetch/search logic
   unchanged, real shop name/banner/logo/product count only. */
export default function Marketplace() {
  const { t, lang } = useI18n();
  const L = (mm, en) => (lang === 'en' ? en : mm);
  const [shops, setShops] = useState(null);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => {
      api.get(`/public/marketplace${search ? `?search=${encodeURIComponent(search)}` : ''}`)
        .then((r) => { setShops(r.shops); setError(null); })
        .catch(setError);
    }, 250);
    return () => clearTimeout(id);
  }, [search]);
  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6">
        <header className="flex items-center justify-between gap-3">
          <BrandWordmark />
          <div className="flex gap-2"><LangToggle /><ThemeToggle /></div>
        </header>

        <section className="relative overflow-hidden rounded-card border border-line bg-surface-2 p-6 sm:p-8">
          <div className="relative">
            <p className="text-eyebrow font-bold uppercase tracking-[0.16em] text-primary">
              GLOVERA
            </p>
            <h1 className="mt-1.5 text-[28px] font-bold leading-[1.25] tracking-tight text-ink sm:text-[36px]">
              {t('ဆိုင်များ စာရင်း')}
            </h1>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
              {t('အလှကုန်ဆိုင်များ ရှာပြီး ဝယ်ယူပါ')}
            </p>
            <div className="relative mt-5 max-w-xl">
              <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" />
              <input
                className="min-h-[52px] w-full rounded-control border-[1.5px] border-line-strong bg-surface pl-11 pr-4 text-base text-ink placeholder:text-muted focus:border-accent"
                value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder={t('ဆိုင်နာမည် ရှာမယ်…')} aria-label={t('ဆိုင်နာမည် ရှာမယ်…')} />
            </div>
          </div>
        </section>

        {error ? <ErrorBox error={error} />
          : !shops ? <Loading />
          : shops.length === 0 ? <Empty text={t('ဆိုင် မတွေ့ပါ')} />
          : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shops.map((s) => (
                <Link key={s.slug} to={`/s/${s.slug}`}
                  className="group overflow-hidden rounded-card border border-line bg-surface transition hover:-translate-y-0.5 hover:shadow-soft">
                  {s.bannerUrl
                    ? <img src={s.bannerUrl} alt="" loading="lazy" className="h-32 w-full object-cover" />
                    : (
                      <span aria-hidden="true"
                        className="flex h-32 w-full items-center justify-center bg-surface-2 text-4xl font-bold text-primary">
                        {(s.name || 'G').trim().charAt(0).toUpperCase()}
                      </span>
                    )}
                  <div className="p-4 pt-0">
                    {s.logoUrl
                      ? <img src={s.logoUrl} alt="" loading="lazy"
                          className="-mt-7 h-14 w-14 rounded-full border-4 border-surface object-cover shadow-md" />
                      : (
                        <span aria-hidden="true"
                          className="-mt-7 flex h-14 w-14 items-center justify-center rounded-full border-4 border-surface bg-primary text-lg font-bold text-on-primary shadow-md">
                          {(s.name || 'G').trim().charAt(0).toUpperCase()}
                        </span>
                      )}
                    <span className="mt-2.5 block truncate text-[17px] font-bold leading-snug text-ink">
                      {s.name}
                    </span>
                    <span className="mt-2 flex items-center justify-between gap-2">
                      <span className="rounded-full bg-primary-soft px-3 py-1 text-meta font-bold tabular-nums text-primary">
                        {s.productCount} {t('ပစ္စည်းများ')}
                      </span>
                      <span className="inline-flex min-h-11 items-center gap-1 rounded-control bg-primary px-4 text-meta font-bold text-on-primary">
                        {L('ဆိုင်သို့ သွားမယ်', 'Visit shop')}
                        <IconChevronRight className="h-4 w-4" />
                      </span>
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
      </div>
    </div>
  );
}
