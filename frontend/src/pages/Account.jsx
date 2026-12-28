import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { asList, fmtDateTime, pick } from '../lib/shape.js';
import { IconChevronRight, IconKey, IconLogout, IconShield, IconUser } from '../components/icons.jsx';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, ProfileCard, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

function SectionHeading({ icon: Icon, children }) {
  return (
    <h2 className={`mb-3 flex items-center gap-3 ${sectionTitleCls}`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
        <Icon className="h-4 w-4" />
      </span>
      {children}
    </h2>
  );
}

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
      <main className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-6">
        <p className="text-sm text-muted">{t('ဝင်ရောက်မှု သက်တမ်းကုန်သွားပြီ၊ ပြန်ဝင်ပေးပါ')}</p>
        <Link to="/login" className={`${btnCls} mt-3`}>{t('ဝင်မယ်')}</Link>
      </main>
    );
  }

  const sessionList = asList(sessions.data, 'sessions');

  return (
    <main className="mx-auto w-full max-w-2xl space-y-5 px-4 sm:px-5 py-6 lg:px-10">
      <header>
        <div className="flex items-center justify-between gap-2">
          <Link to="/shops" className="inline-flex min-h-12 items-center gap-1 text-sm font-medium text-brand">
            <IconChevronRight className="h-4 w-4 rotate-180" />
            {t('ဆိုင်များ')}
          </Link>
          <HeaderControls />
        </div>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
          <PageHeader title={t('အကောင့်')} subtitle={user.email} />
        <div className="flex items-center gap-2">
          <button
            className={btnGhostCls}
            onClick={async () => { await signOut(); navigate('/login'); }}
          >
            <IconLogout className="h-4 w-4" />
            {t('ထွက်')}
          </button>
        </div>
        </div>
      </header>

      <ProfileCard
        name={user.displayName || user.email}
        email={user.email}
        phone={user.phone}
        roleLabel={isPlatformAdmin ? 'Platform admin' : t('ပိုင်ရှင်')}
        planLabel={user.emailVerified ? t('အတည်ပြုပြီး') : t('အတည်မပြုရသေး')}
      />

      {isPlatformAdmin && (
        <Link to="/platform" className={`${cardCls} flex min-h-12 items-center gap-3 hover:border-brand/40`}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
            <IconShield className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-ink">{t('Platform စီမံခန့်ခွဲမှု')}</span>
            <span className="block text-sm text-muted">{t('ဆိုင်များ၊ catalog၊ plan နဲ့ invoice များ')}</span>
          </span>
          <IconChevronRight className="h-5 w-5 shrink-0 text-muted" />
        </Link>
      )}

      <section className={cardCls}>
        <SectionHeading icon={IconUser}>{t('ကိုယ်ရေးအချက်အလက်')}</SectionHeading>
        <dl className="mb-3 divide-y divide-line text-sm">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-muted">Email</dt>
            <dd className="flex items-center gap-2 font-medium text-ink">
              <span className="truncate">{user.email}</span>
              <span className={`${chipCls} ${user.emailVerified
                ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                {user.emailVerified ? t('အတည်ပြုပြီး') : t('အတည်မပြုရသေး')}
              </span>
            </dd>
          </div>
        </dl>
        {!user.emailVerified && (
          <div className="mb-3 rounded-control bg-warning-soft/60 p-3 text-sm text-warning">
            <p>{t('Email အတည်ပြုရန် လိုအပ်ပါတယ်')}</p>
            <button
              className={`${btnGhostCls} mt-2`}
              disabled={profile.busy}
              onClick={() => profile.run(async () => {
                await api.post('/auth/resend-verification', {});
              }, t('အတည်ပြုလင့်ခ် ထပ်ပို့ပြီးပြီ'))}
            >
              {t('အတည်ပြုလင့်ခ် ထပ်ပို့မယ်')}
            </button>
          </div>
        )}
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            profile.run(async () => {
              await api.patch('/auth/profile', { displayName: displayName.trim(), phone: phone.trim() || null });
              await refresh();
            }, t('သိမ်းပြီးပြီ'));
          }}
        >
          <Field label={t('အမည်')}>
            <input className={inputCls} value={displayName} maxLength={200}
              onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label={t('ဖုန်းနံပါတ် (COD ဆက်သွယ်ရန်)')}>
            <input className={inputCls} value={phone} maxLength={20} type="tel"
              onChange={(e) => setPhone(e.target.value)} autoComplete="tel"
              placeholder="09xxxxxxxxx" />
          </Field>
          <button className={btnCls} disabled={profile.busy}>{t('သိမ်းမယ်')}</button>
          <SubmitFeedback error={profile.error} done={profile.done} />
        </form>
      </section>

      <section className={cardCls}>
        <SectionHeading icon={IconKey}>{t('Password ပြောင်းမယ်')}</SectionHeading>
        <form
          className="space-y-3"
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
          <Field label={t('လက်ရှိ Password')}>
            <input className={inputCls} type="password" required value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          </Field>
          <Field label={t('Password အသစ်')}>
            <input className={inputCls} type="password" required value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label={t('Password ထပ်ထည့်ပါ')}>
            <input className={inputCls} type="password" required value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
          </Field>
          <button className={btnCls} disabled={passwordForm.busy}>{t('ပြောင်းမယ်')}</button>
          <SubmitFeedback error={passwordForm.error} done={passwordForm.done} />
        </form>
      </section>

      <section className={cardCls}>
        <SectionHeading icon={IconShield}>{t('ဝင်ထားတဲ့ စက်များ')}</SectionHeading>
        {sessions.loading && <Loading />}
        {sessions.error && <ErrorBox error={sessions.error} onRetry={sessions.reload} />}
        {sessions.data && sessionList.length === 0 && (
          <Empty text={t('Session မရှိပါ')} />
        )}
        <ul className="divide-y divide-line text-sm">
          {sessionList.map((s) => {
            const isCurrent = s.current ?? s.isCurrent ?? s.is_current;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">
                    {pick(s, 'device', 'userAgent', 'user_agent') || t('စက်')}
                    {isCurrent && (
                      <span className={`${chipCls} ml-2 bg-success-soft text-success`}>
                        {t('လက်ရှိစက်')}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-muted">
                    {[pick(s, 'ip', 'ipAddress', 'ip_address'),
                      fmtDateTime(pick(s, 'lastSeenAt', 'last_seen_at', 'createdAt', 'created_at'), lang)]
                      .filter(Boolean).join(' · ')}
                  </span>
                </span>
                <button
                  className={`${btnGhostCls} text-danger`}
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
    </main>
  );
}
