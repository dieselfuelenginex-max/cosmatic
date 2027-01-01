import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { asList, fmtDateTime, pick } from '../lib/shape.js';
import { IconChevronRight, IconLogout, IconShield, IconStore } from '../components/icons.jsx';
import {
  Empty, ErrorBox, Field, Loading, ProfileCard, SectionHeader, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, inputCls, useLoad, useSubmit,
} from '../components/ui.jsx';
import { AmberAlert, StatusChip, groupCapCls } from './ShopLayout.jsx';

const ghostSmCls =
  'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border-[1.5px] border-line-strong bg-surface px-4 text-sm font-bold text-primary shadow-soft transition hover:bg-primary-soft';

export default function Account() {
  const { t, lang } = useI18n();
  const { user, ready, signOut, refresh, isPlatformAdmin } = useAuth();
  const navigate = useNavigate();
  const profile = useSubmit();
  const passwordForm = useSubmit();
  const sessionForm = useSubmit();
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const sessions = useLoad(
    () => (user ? api.get('/auth/sessions') : Promise.resolve({ sessions: [] })),
    [user?.id],
  );

  useEffect(() => {
    if (user) { setDisplayName(user.displayName || ''); setPhone(user.phone || ''); }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <Loading />;
  if (!user) {
    return (
      <main className="mx-auto w-full max-w-2xl px-5 py-6">
        <p className="text-sm leading-[1.6] text-muted">{t('ဝင်ရောက်မှု သက်တမ်းကုန်သွားပြီ၊ ပြန်ဝင်ပေးပါ')}</p>
        <Link to="/login" className={`${btnCls} mt-5`}>{t('ဝင်မယ်')}</Link>
      </main>
    );
  }

  const sessionList = asList(sessions.data, 'sessions');

  return (
    <main className="mx-auto w-full max-w-2xl px-5 pb-6 pt-3.5 md:px-[30px] md:py-[26px] lg:px-10">
      <div className="flex flex-col gap-5">
        <header>
          <div className="flex min-h-12 items-center justify-between gap-3">
            <Link to="/shops"
              className="-ml-1 inline-flex min-h-12 items-center gap-1 px-1 text-sm font-bold text-brand">
              <IconChevronRight className="h-4 w-4 rotate-180" />
              {t('ဆိုင်များ')}
            </Link>
            <HeaderControls />
          </div>
          <span className="section-bar mt-2" aria-hidden="true" />
          <h1 className="mt-3 text-[23px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink lg:text-[26px]">
            {t('အကောင့်')}
          </h1>
          <p className="mt-[5px] break-all text-[13px] leading-[1.55] text-muted">{user.email}</p>
        </header>

        <p className={groupCapCls}>{t('ကိုယ်ရေးအချက်အလက်')}</p>
        <ProfileCard
          name={user.displayName || user.email}
          email={user.email}
          phone={user.phone}
          roleLabel={isPlatformAdmin ? 'Platform admin' : t('ပိုင်ရှင်')}
          planLabel={user.emailVerified ? t('အတည်ပြုပြီး') : t('အတည်မပြုရသေး')}
          action={<>
            <Link to="/shops" className={ghostSmCls}>
              <IconStore className="h-[18px] w-[18px]" />{t('ဆိုင်ပြောင်းမယ်')}
            </Link>
            <button type="button"
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border-[1.5px] border-danger-soft bg-surface px-4 text-sm font-bold text-danger shadow-soft transition hover:bg-danger-soft/50"
              onClick={async () => { await signOut(); navigate('/login'); }}>
              <IconLogout className="h-[18px] w-[18px]" />{t('ထွက်')}
            </button>
          </>}
        />

        {isPlatformAdmin && (
          <Link to="/platform"
            className="premium-card flex min-h-[72px] items-center gap-3.5 px-4 py-4 transition hover:bg-surface-2">
            <span className="icon-circle h-11 w-11 ring-4 ring-primary-soft/60">
              <IconShield className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-[650] leading-[1.45] text-ink">
                {t('Platform စီမံခန့်ခွဲမှု')}
              </span>
              <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">
                {t('ဆိုင်များ၊ catalog၊ plan နဲ့ invoice များ')}
              </span>
            </span>
            <IconChevronRight className="h-[19px] w-[19px] shrink-0 text-faint" />
          </Link>
        )}

        <p className={groupCapCls}>{t('ကိုယ်ရေးအချက်အလက် ပြင်မယ်')}</p>
        <section className={cardCls}>
          <dl>
            <div className="flex items-center justify-between gap-[18px] rounded-2xl bg-surface-2 px-4 py-3.5 text-[13.5px] leading-[1.55]">
              <dt className="shrink-0 text-muted">Email</dt>
              <dd className="flex min-w-0 items-center gap-2 text-right font-bold text-ink">
                <span className="truncate">{user.email}</span>
                <StatusChip tone={user.emailVerified ? 'green' : 'amber'}>
                  {user.emailVerified ? t('အတည်ပြုပြီး') : t('အတည်မပြုရသေး')}
                </StatusChip>
              </dd>
            </div>
          </dl>
          {!user.emailVerified && (
            <div className="mt-4">
              <AmberAlert action={(
                <button type="button" disabled={profile.busy}
                  className="shrink-0 whitespace-nowrap px-1 py-3 text-[13px] font-extrabold text-primary disabled:opacity-40"
                  onClick={() => profile.run(async () => {
                    await api.post('/auth/resend-verification', {});
                  }, t('အတည်ပြုလင့်ခ် ထပ်ပို့ပြီးပြီ'))}>
                  {t('အတည်ပြုလင့်ခ် ထပ်ပို့မယ်')}
                </button>
              )}>
                <b className="font-extrabold">{t('Email အတည်ပြုရန် လိုအပ်ပါတယ်')}</b>
              </AmberAlert>
            </div>
          )}
          <form
            className="mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              profile.run(async () => {
                await api.patch('/auth/profile', { displayName: displayName.trim(), phone: phone.trim() || null });
                await refresh();
              }, t('သိမ်းပြီးပြီ'));
            }}
          >
            <div className="space-y-5">
              <Field label={t('အမည်')}>
                <input className={inputCls} value={displayName} maxLength={200}
                  onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
              </Field>
              <Field label={t('ဖုန်းနံပါတ် (COD ဆက်သွယ်ရန်)')}>
                <input className={inputCls} value={phone} maxLength={20} type="tel"
                  onChange={(e) => setPhone(e.target.value)} autoComplete="tel"
                  placeholder="09xxxxxxxxx" />
              </Field>
            </div>
            <button className={`${btnCls} mt-[26px] min-h-[54px] w-full text-base sm:w-auto`} disabled={profile.busy}>
              {t('သိမ်းမယ်')}
            </button>
            <div className="mt-3">
              <SubmitFeedback error={profile.error} done={profile.done} />
            </div>
          </form>
        </section>

        <p className={groupCapCls}>{t('Password နဲ့ လုံခြုံရေး')}</p>
        <section className={cardCls}>
          <SectionHeader icon={<IconShield className="h-5 w-5" />} title={t('Password ပြောင်းမယ်')} />
          <form
            className="mt-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (newPassword !== confirmPassword) {
                passwordForm.run(async () => { throw new Error(t('Password နှစ်ခု မတူပါ')); });
                return;
              }
              passwordForm.run(async () => {
                await api.post('/auth/change-password', { currentPassword, newPassword });
                setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
                sessions.reload();
              }, t('Password ပြောင်းပြီးပြီ'));
            }}
          >
            <div className="space-y-5">
              <Field label={t('လက်ရှိ Password')}>
                <input className={inputCls} type="password" required value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
              </Field>
              <div>
                <Field label={t('Password အသစ်')}>
                  <input className={inputCls} type="password" required value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
                </Field>
                <p className="mt-2 pl-2 text-[12.5px] leading-[1.5] text-muted">
                  {t('အနည်းဆုံး စာလုံး ၁၂ လုံး ထည့်ပါ')}
                </p>
              </div>
              <Field label={t('Password ထပ်ထည့်ပါ')}>
                <input className={inputCls} type="password" required value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
              </Field>
            </div>
            <button className={`${btnCls} mt-[26px] min-h-[54px] w-full text-base sm:w-auto`} disabled={passwordForm.busy}>
              {t('ပြောင်းမယ်')}
            </button>
            <div className="mt-3">
              <SubmitFeedback error={passwordForm.error} done={passwordForm.done} />
            </div>
          </form>
        </section>

        <p className={groupCapCls}>{t('ဝင်ထားတဲ့ စက်များ')}</p>
        <section className={cardCls}>
          {sessions.loading && <Loading />}
          {sessions.error && <ErrorBox error={sessions.error} onRetry={sessions.reload} />}
          {sessions.data && sessionList.length === 0 && (
            <Empty text={t('Session မရှိပါ')} />
          )}
          <ul className="divide-y divide-line">
            {sessionList.map((s) => {
              const isCurrent = s.current ?? s.isCurrent ?? s.is_current;
              return (
                <li key={s.id} className="flex min-h-[72px] flex-wrap items-center gap-3.5 py-4">
                  <span className="icon-circle h-11 w-11 ring-4 ring-primary-soft/60">
                    <IconShield className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-[650] leading-[1.45] text-ink">
                      <span className="min-w-0 truncate">
                        {pick(s, 'device', 'userAgent', 'user_agent') || t('စက်')}
                      </span>
                      {isCurrent && <StatusChip tone="green">{t('လက်ရှိစက်')}</StatusChip>}
                    </span>
                    <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">
                      {[pick(s, 'ip', 'ipAddress', 'ip_address'),
                        fmtDateTime(pick(s, 'lastSeenAt', 'last_seen_at', 'createdAt', 'created_at'), lang)]
                        .filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <button
                    className={`${btnGhostCls} min-h-11 px-3.5 text-sm text-danger`}
                    disabled={sessionForm.busy}
                    onClick={() => {
                      if (!window.confirm(t('ဒီ session ကို ပိတ်မှာ သေချာလား?'))) return;
                      sessionForm.run(async () => {
                        await api.delete(`/auth/sessions/${s.id}`);
                        if (isCurrent) { await signOut(); navigate('/login'); return; }
                        sessions.reload();
                      }, t('ပိတ်ပြီးပြီ'));
                    }}
                  >
                    {t('ပိတ်မယ်')}
                  </button>
                </li>
              );
            })}
          </ul>
          <SubmitFeedback error={sessionForm.error} done={sessionForm.done} />
        </section>
      </div>
    </main>
  );
}
