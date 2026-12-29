import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n, LangToggle } from '../lib/i18n.jsx';
import { ThemeToggle } from '../lib/theme.jsx';
import { Empty, ErrorBox, Loading, inputCls } from '../components/ui.jsx';

export default function Marketplace() {
  const { t } = useI18n();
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
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xl font-extrabold text-primary">COSMATIC</p>
          <h1 className="text-2xl font-extrabold text-ink">{t('ဆိုင်များ စာရင်း')}</h1>
          <p className="text-sm text-muted">{t('အလှကုန်ဆိုင်များ ရှာပြီး ဝယ်ယူပါ')}</p>
        </div>
        <div className="flex gap-2"><LangToggle /><ThemeToggle /></div>
      </header>
      <input className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)}
        placeholder={t('ဆိုင်နာမည် ရှာမယ်…')} aria-label={t('ဆိုင်နာမည် ရှာမယ်…')} />
      {error ? <ErrorBox error={error} />
        : !shops ? <Loading />
        : shops.length === 0 ? <Empty text={t('ဆိုင် မတွေ့ပါ')} />
        : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shops.map((s) => (
              <Link key={s.slug} to={`/s/${s.slug}`}
                className="overflow-hidden rounded-card border border-line bg-surface">
                {s.bannerUrl
                  ? <img src={s.bannerUrl} alt="" className="h-28 w-full object-cover" />
                  : <div className="h-28 w-full bg-tint" />}
                <div className="flex items-center gap-3 p-4">
                  {s.logoUrl
                    ? <img src={s.logoUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
                    : <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lime font-extrabold text-primary-deep">{s.name?.[0]}</span>}
                  <span className="min-w-0">
                    <span className="block truncate font-bold text-ink">{s.name}</span>
                    <span className="block text-sm text-muted">{s.productCount} {t('ပစ္စည်းများ')}</span>
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
    </div>
  );
}
