import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { asList, fmtDate, pick } from '../lib/shape.js';
import { IconAlert, IconCheck, IconMail, IconPlus, IconUsers } from '../components/icons.jsx';
import {
  ErrorBox, Field, Loading, PageHeader, PermissionBox, SubmitFeedback,
  btnCls, btnGhostCls, cardCls, chipCls, inputCls, sectionTitleCls, useLoad, useSubmit,
} from '../components/ui.jsx';

// Contract:
//   GET    /shops/:id/members            -> {members, invites}
//          member: {id (membership row), userId, email, displayName,
//                   role, status, joined_at}
//   POST   /shops/:id/members/invite     {email, role: 'MANAGER'}
//   PATCH  /shops/:id/members/:userId    {role} | {status}
//   DELETE /shops/:id/members/:userId
//   POST   /shops/:id/members/accept     {token}
// PATCH/DELETE take the USER id (member.userId), never the
// membership-row id. Ownership transfer is not supported by the
// backend, so there is no OWNER invite/role option in this UI.

function roleLabel(t, role) {
  if (role === 'OWNER') return t('ပိုင်ရှင်');
  if (role === 'MANAGER') return 'Manager';
  return role || '—';
}

/* v3 states: offline banner, success toast, empty ring (visual only). */
function OfflineBanner() {
  const { t } = useI18n();
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (online) return null;
  return (
    <div role="alert" className="flex items-center gap-3 rounded-card border border-warning-soft bg-warning-soft/60 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-warning-soft text-warning">
        <IconAlert className="h-5 w-5" />
      </span>
      <p className="min-w-0 text-sm leading-relaxed text-ink">
        <b className="font-extrabold">{t('အင်တာနက် ပြတ်နေပါတယ်')}</b>
        {' — '}{t('ပြန်ချိတ်မိရင် ဆက်လုပ်နိုင်ပါတယ်')}
      </p>
    </div>
  );
}

function Toast({ text }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-center gap-2.5 rounded-control bg-primary-deep px-4 py-3.5 text-sm leading-relaxed text-white">
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-lime text-primary-deep">
        <IconCheck className="h-3.5 w-3.5" />
      </span>
      {text}
    </p>
  );
}

function EmptyState({ text }) {
  return (
    <div className="rounded-card border border-line bg-surface px-5 py-10 text-center">
      <span className="mx-auto flex h-[58px] w-[58px] items-center justify-center rounded-full bg-tint text-brand">
        <IconUsers className="h-6 w-6" />
      </span>
      <p className="mx-auto mt-4 max-w-xs text-sm leading-relaxed text-muted">{text}</p>
    </div>
  );
}

export default function Members() {
  const { t, lang } = useI18n();
  const { shopId } = useParams();
  const { role: myRole, readOnly } = useOutletContext();
  const { loading, data, error, reload } = useLoad(
    () => api.get(`/shops/${shopId}/members`), [shopId]);
  const { busy, error: submitError, done, run } = useSubmit();
  const [email, setEmail] = useState('');
  const [inviteNotice, setInviteNotice] = useState(null);
  const isOwner = myRole === 'OWNER';

  const members = asList(data, 'members');
  const invites = asList(data, 'invites', 'pendingInvites', 'pending_invites');

  return (
    <div className="space-y-5">
      <OfflineBanner />
      <PageHeader title={t('ဆိုင်အဖွဲ့ဝင်များ')} subtitle={t('အဖွဲ့ဝင်များ နဲ့ ခွင့်ပြုချက်များ')} />
      <Toast text={done} />

      {error && error.status === 403 && (
        <PermissionBox text={t('အဖွဲ့ဝင်စာရင်းကို ဆိုင်ပိုင်ရှင်သာ ကြည့်နိုင်ပါတယ်')} />
      )}
      {error && error.status !== 403 && <ErrorBox error={error} onRetry={reload} />}
      {loading && <Loading />}

      {data && (
        <section className={cardCls}>
          <h2 className={`mb-2 flex items-center gap-2.5 ${sectionTitleCls}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-tint text-brand">
              <IconUsers className="h-5 w-5" />
            </span>
            {t('အဖွဲ့ဝင်များ')}
            <span className={`${chipCls} bg-surface-2 font-bold text-muted`}>{members.length}</span>
          </h2>
          {members.length === 0 && <EmptyState text={t('အဖွဲ့ဝင် မရှိသေးပါ')} />}
          <ul className="divide-y divide-line text-sm">
            {members.map((m) => {
              const userId = pick(m, 'userId', 'user_id');
              const status = pick(m, 'status');
              const inactive = status && status !== 'active';
              return (
                <li key={m.id || userId || m.email} className="flex min-h-[72px] flex-wrap items-center gap-[13px] py-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lime text-base font-extrabold text-primary-deep">
                    {(pick(m, 'displayName', 'display_name', 'name', 'email') || '?').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold leading-relaxed text-ink">
                      {pick(m, 'displayName', 'display_name', 'name') || m.email || '—'}
                    </span>
                    <span className="mt-0.5 block truncate text-meta leading-relaxed text-muted">
                      {[m.email, fmtDate(pick(m, 'joinedAt', 'joined_at', 'createdAt', 'created_at'), lang)]
                        .filter((v) => v && v !== '—').join(' · ')}
                    </span>
                  </span>
                  <span className={`${chipCls} gap-1.5 py-1 font-bold ${inactive
                    ? 'bg-danger-soft text-danger'
                    : m.role === 'OWNER' ? 'bg-primary text-on-primary' : 'bg-tint text-primary'}`}>
                    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                    {roleLabel(t, m.role)}{inactive ? ` · ${status}` : ''}
                  </span>
                  {isOwner && userId && m.role !== 'OWNER' && (
                    <span className="flex items-center gap-2">
                      {inactive && (
                        <button
                          className={btnGhostCls}
                          disabled={busy || readOnly}
                          onClick={() => run(async () => {
                            await api.patch(`/shops/${shopId}/members/${userId}`, { status: 'active' });
                            reload();
                          }, t('သိမ်းပြီးပြီ'))}
                        >
                          {t('ပြန်ဖွင့်မယ်')}
                        </button>
                      )}
                      <button
                        className={`${btnGhostCls} border-line-strong font-semibold text-danger`}
                        disabled={busy || readOnly}
                        onClick={() => {
                          if (!window.confirm(t('ဒီအဖွဲ့ဝင်ကို ဖယ်မှာ သေချာလား?'))) return;
                          run(async () => {
                            await api.delete(`/shops/${shopId}/members/${userId}`);
                            reload();
                          }, t('ဖယ်ပြီးပြီ'));
                        }}
                      >
                        {t('ဖယ်မယ်')}
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {!isOwner && (
            <p className="mt-3 text-sm leading-relaxed text-muted">
              {t('အဖွဲ့ဝင် ထည့်/ပြင်/ဖယ်တာကို ဆိုင်ပိုင်ရှင်သာ လုပ်နိုင်ပါတယ်')}
            </p>
          )}
        </section>
      )}

      {data && invites.length > 0 && (
        <section className={cardCls}>
          <h2 className={`mb-2 flex items-center gap-2.5 ${sectionTitleCls}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-warning-soft text-warning">
              <IconMail className="h-5 w-5" />
            </span>
            {t('ဖိတ်ခေါ်ထားဆဲ')}
            <span className={`${chipCls} bg-surface-2 font-bold text-muted`}>{invites.length}</span>
          </h2>
          <ul className="divide-y divide-line text-sm">
            {invites.map((inv) => (
              <li key={inv.id || inv.email} className="flex min-h-[72px] flex-wrap items-center gap-[13px] py-4">
                <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[13px] bg-tint text-brand">
                  <IconMail className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold leading-relaxed text-ink">{inv.email}</span>
                <span className={`${chipCls} gap-1.5 bg-warning-soft py-1 font-bold text-warning`}>
                  <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                  {roleLabel(t, inv.role)} · {pick(inv, 'status') || t('စောင့်ဆိုင်းဆဲ')}
                </span>
                <span className="text-meta tabular-nums text-muted">
                  {fmtDate(pick(inv, 'expiresAt', 'expires_at', 'createdAt', 'created_at'), lang)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isOwner && (
        <section className={cardCls}>
          <h2 className={`mb-4 flex items-center gap-2.5 ${sectionTitleCls}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-tint text-brand">
              <IconPlus className="h-5 w-5" />
            </span>
            {t('အဖွဲ့ဝင် ဖိတ်ခေါ်မယ်')}
          </h2>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setInviteNotice(null);
              run(async () => {
                const res = await api.post(`/shops/${shopId}/members/invite`,
                  { email: email.trim(), role: 'MANAGER' });
                setEmail('');
                if (res?.delivery === 'email') {
                  setInviteNotice(t('ဖိတ်ခေါ်စာ email ပို့ပြီးပြီ'));
                } else if (res?.delivery) {
                  setInviteNotice(t('ဖိတ်ခေါ်မှု ဆောက်ပြီးပြီ — ဒါပေမဲ့ email ပို့မရသေးပါ'));
                }
                reload();
              }, t('ဖိတ်ခေါ်မှု ဆောက်ပြီးပြီ'));
            }}
          >
            <Field label="Email">
              <input className={`${inputCls} h-[54px] border-line-strong`} type="email" required value={email} disabled={readOnly}
                onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <p className="flex items-center gap-2 text-sm leading-relaxed text-muted">
              <span className={`${chipCls} gap-1.5 bg-tint py-1 font-bold text-primary`}>
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                Manager
              </span>
              {t('ဖိတ်ခေါ်ခံရသူက Manager အဖြစ် ဝင်လာပါမယ်')}
            </p>
            <button className={`${btnCls} min-h-12 font-extrabold disabled:bg-surface-2 disabled:text-muted disabled:opacity-100`} disabled={busy || readOnly}>
              {busy ? (
                <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 rounded-full border-[2.5px] border-current/30 border-t-current motion-safe:animate-spin" />
              ) : <IconMail className="h-4 w-4" />}
              {t('ဖိတ်ခေါ်မယ်')}
            </button>
            {readOnly && (
              <p className="text-meta leading-relaxed text-muted">
                {t('အဖွဲ့ဝင် ထည့်/ပြင်/ဖယ်တာကို ဆိုင်ပိုင်ရှင်သာ လုပ်နိုင်ပါတယ်')}
              </p>
            )}
            {inviteNotice && (
              <p role="status" className="flex items-start gap-2.5 rounded-control border border-warning-soft bg-warning-soft/60 px-4 py-3.5 text-sm leading-relaxed text-warning">
                <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
                {inviteNotice}
              </p>
            )}
            <SubmitFeedback error={submitError} />
          </form>
        </section>
      )}
    </div>
  );
}

/** /accept-invite?token=… (&shopId=… when the invite link carries it) */
export function AcceptInvite() {
  const { t } = useI18n();
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const shopId = params.get('shopId') || params.get('shop_id') || '';
  const [state, setState] = useState(token ? 'ready' : 'missing');
  const [error, setError] = useState(null);
  const started = useRef(false);

  useEffect(() => {
    if (!ready || !user || !token || started.current) return;
    started.current = true;
    setState('accepting');
    (async () => {
      try {
        const path = shopId ? `/shops/${shopId}/members/accept` : '/members/accept';
        const res = await api.post(path, { token });
        setState('done');
        const targetShop = pick(res, 'shopId', 'shop_id') || res?.shop?.id || shopId;
        if (targetShop) navigate(`/shops/${targetShop}`, { replace: true });
      } catch (err) {
        setError(err);
        setState('failed');
      }
    })();
  }, [ready, user, token, shopId, navigate]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 pb-8 pt-20 sm:px-5">
      <HeaderControls corner />
      <div className="w-full rounded-card border border-line bg-surface p-5">
        <span className="flex h-[58px] w-[58px] items-center justify-center rounded-full bg-tint text-brand">
          <IconMail className="h-7 w-7" />
        </span>
        <h1 className="mb-4 mt-4 text-[23px] font-extrabold leading-tight tracking-tight text-ink">{t('ဖိတ်ခေါ်မှု လက်ခံမယ်')}</h1>
        <div className="mb-4"><OfflineBanner /></div>
        {!ready && <Loading />}
        {ready && !user && (
          <div className="space-y-3 text-sm text-ink">
            <p>{t('ဖိတ်ခေါ်မှု လက်ခံရန် အရင် ဝင်ပေးပါ')}</p>
            <Link
              to="/login"
              state={{ from: `/accept-invite?${params.toString()}` }}
              className={`${btnCls} min-h-[54px] w-full font-extrabold`}
            >
              {t('ဝင်မယ်')}
            </Link>
          </div>
        )}
        {ready && user && state === 'missing' && (
          <p role="alert" className="flex items-start gap-2.5 rounded-control border border-danger-soft bg-danger-soft/50 px-4 py-3.5 text-sm leading-relaxed text-danger">
            <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {t('လင့်ခ် မမှန်ပါ — token မပါပါ')}
          </p>
        )}
        {ready && user && (state === 'ready' || state === 'accepting') && <Loading />}
        {state === 'done' && (
          <div className="space-y-3 text-sm text-ink">
            <Toast text={t('ဖိတ်ခေါ်မှု လက်ခံပြီးပြီ')} />
            <Link to="/shops" className={`${btnCls} min-h-[54px] w-full font-extrabold`}>{t('ဆိုင်များသို့ သွားမယ်')}</Link>
          </div>
        )}
        {state === 'failed' && (
          <div className="space-y-3 text-sm text-ink">
            <p role="alert" className="flex items-start gap-2.5 rounded-control border border-danger-soft bg-danger-soft/50 px-4 py-3.5 text-sm leading-relaxed text-danger">
              <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
              {error?.message || t('အမှားဖြစ်သွားတယ်')}
            </p>
            <Link to="/shops" className={`${btnGhostCls} min-h-12 w-full border-line-strong font-semibold text-primary`}>{t('ဆိုင်များသို့ သွားမယ်')}</Link>
          </div>
        )}
      </div>
    </main>
  );
}
