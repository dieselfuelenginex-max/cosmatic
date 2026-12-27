import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { asList, fmtDate, pick } from '../lib/shape.js';
import { IconMail, IconPlus, IconUsers } from '../components/icons.jsx';
import {
  Empty, ErrorBox, Field, Loading, PageHeader, PermissionBox, SubmitFeedback,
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
    <div className="space-y-4">
      <PageHeader title={t('ဆိုင်အဖွဲ့ဝင်များ')} subtitle={t('အဖွဲ့ဝင်များ နဲ့ ခွင့်ပြုချက်များ')} />

      {error && error.status === 403 && (
        <PermissionBox text={t('အဖွဲ့ဝင်စာရင်းကို ဆိုင်ပိုင်ရှင်သာ ကြည့်နိုင်ပါတယ်')} />
      )}
      {error && error.status !== 403 && <ErrorBox error={error} onRetry={reload} />}
      {loading && <Loading />}

      {data && (
        <section className={`${cardCls} sm:p-5`}>
          <h2 className={`mb-3 flex items-center gap-2 ${sectionTitleCls}`}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
              <IconUsers className="h-[18px] w-[18px]" />
            </span>
            {t('အဖွဲ့ဝင်များ')}
          </h2>
          {members.length === 0 && <Empty text={t('အဖွဲ့ဝင် မရှိသေးပါ')} />}
          <ul className="divide-y divide-line text-sm">
            {members.map((m) => {
              const userId = pick(m, 'userId', 'user_id');
              const status = pick(m, 'status');
              const inactive = status && status !== 'active';
              return (
                <li key={m.id || userId || m.email} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime text-meta font-bold text-primary-deep">
                    {(pick(m, 'displayName', 'display_name', 'name', 'email') || '?').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">
                      {pick(m, 'displayName', 'display_name', 'name') || m.email || '—'}
                    </span>
                    <span className="block truncate text-muted">
                      {[m.email, fmtDate(pick(m, 'joinedAt', 'joined_at', 'createdAt', 'created_at'), lang)]
                        .filter((v) => v && v !== '—').join(' · ')}
                    </span>
                  </span>
                  <span className={`${chipCls} ${inactive
                    ? 'bg-danger-soft text-danger' : 'bg-tint text-primary'}`}>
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
                        className={`${btnGhostCls} text-danger`}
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
            <p className="mt-3 text-sm text-muted">
              {t('အဖွဲ့ဝင် ထည့်/ပြင်/ဖယ်တာကို ဆိုင်ပိုင်ရှင်သာ လုပ်နိုင်ပါတယ်')}
            </p>
          )}
        </section>
      )}

      {data && invites.length > 0 && (
        <section className={`${cardCls} sm:p-5`}>
          <h2 className={`mb-3 ${sectionTitleCls}`}>{t('ဖိတ်ခေါ်ထားဆဲ')}</h2>
          <ul className="divide-y divide-line text-sm">
            {invites.map((inv) => (
              <li key={inv.id || inv.email} className="flex flex-wrap items-center gap-3 py-3">
                <IconMail className="h-5 w-5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{inv.email}</span>
                <span className={`${chipCls} bg-warning-soft text-warning`}>
                  {roleLabel(t, inv.role)} · {pick(inv, 'status') || t('စောင့်ဆိုင်းဆဲ')}
                </span>
                <span className="text-muted">
                  {fmtDate(pick(inv, 'expiresAt', 'expires_at', 'createdAt', 'created_at'), lang)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isOwner && (
        <section className={`${cardCls} sm:p-5`}>
          <h2 className={`mb-3 flex items-center gap-2 ${sectionTitleCls}`}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
              <IconPlus className="h-[18px] w-[18px]" />
            </span>
            {t('အဖွဲ့ဝင် ဖိတ်ခေါ်မယ်')}
          </h2>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setInviteNotice(null);
              run(async () => {
                const res = await api.post(`/shops/${shopId}/members/invite`,
                  { email: email.trim(), role: 'MANAGER' });
                setEmail('');
                // No email provider yet: be honest that the invite
                // email was not actually delivered.
                if (res?.delivery === 'email-adapter-unavailable') {
                  setInviteNotice(t('ဖိတ်ခေါ်မှု ဆောက်ပြီးပြီ — ဒါပေမဲ့ email ပို့စနစ် မရှိသေးလို့ ဖိတ်ခေါ်စာ မရောက်သေးပါ'));
                }
                reload();
              }, t('ဖိတ်ခေါ်မှု ဆောက်ပြီးပြီ'));
            }}
          >
            <Field label="Email">
              <input className={inputCls} type="email" required value={email} disabled={readOnly}
                onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <p className="text-sm text-muted">
              {t('ဖိတ်ခေါ်ခံရသူက Manager အဖြစ် ဝင်လာပါမယ်')}
            </p>
            <button className={btnCls} disabled={busy || readOnly}>
              <IconMail className="h-4 w-4" />
              {t('ဖိတ်ခေါ်မယ်')}
            </button>
            {inviteNotice && <p className="text-sm text-warning">{inviteNotice}</p>}
            <SubmitFeedback error={submitError} done={done} />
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
        <h1 className="mb-4 text-lg font-semibold text-ink">{t('ဖိတ်ခေါ်မှု လက်ခံမယ်')}</h1>
        {!ready && <Loading />}
        {ready && !user && (
          <div className="space-y-3 text-sm text-ink">
            <p>{t('ဖိတ်ခေါ်မှု လက်ခံရန် အရင် ဝင်ပေးပါ')}</p>
            <Link
              to="/login"
              state={{ from: `/accept-invite?${params.toString()}` }}
              className={`${btnCls} w-full`}
            >
              {t('ဝင်မယ်')}
            </Link>
          </div>
        )}
        {ready && user && state === 'missing' && (
          <p className="text-sm text-danger">{t('လင့်ခ် မမှန်ပါ — token မပါပါ')}</p>
        )}
        {ready && user && (state === 'ready' || state === 'accepting') && <Loading />}
        {state === 'done' && (
          <div className="space-y-3 text-sm text-ink">
            <p className="text-success">{t('ဖိတ်ခေါ်မှု လက်ခံပြီးပြီ')}</p>
            <Link to="/shops" className={`${btnCls} w-full`}>{t('ဆိုင်များသို့ သွားမယ်')}</Link>
          </div>
        )}
        {state === 'failed' && (
          <div className="space-y-3 text-sm text-ink">
            <p className="text-danger">{error?.message || t('အမှားဖြစ်သွားတယ်')}</p>
            <Link to="/shops" className={`${btnGhostCls} w-full`}>{t('ဆိုင်များသို့ သွားမယ်')}</Link>
          </div>
        )}
      </div>
    </main>
  );
}
