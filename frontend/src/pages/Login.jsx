import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { HeaderControls } from '../lib/theme.jsx';
import { IconCheck, IconEye, IconEyeOff, IconMail } from '../components/icons.jsx';
import { Loading, SubmitFeedback, btnCls, btnGhostCls, inputCls, useSubmit } from '../components/ui.jsx';

/* Mockup v3 screen 9: 62px mark, 27px title, top labels, 54px
   inputs, hint/error beside the field, 54px primary action. */
function AuthShell({ title, subtitle, children }) {
  const { t } = useI18n();
  const host = typeof window !== 'undefined' ? window.location.host : '';
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-6 pt-[34px] sm:justify-center sm:py-10">
      <HeaderControls corner />
      <div className="w-full rounded-card border border-transparent p-0 sm:border-line sm:bg-surface sm:p-6">
        <span aria-hidden="true"
          className="flex h-[62px] w-[62px] items-center justify-center rounded-[19px] bg-primary-deep text-[27px] font-extrabold tracking-[-0.02em] text-lime">
          C
        </span>
        <h1 className="mt-[22px] text-[27px] font-extrabold leading-[1.25] tracking-[-0.025em] text-ink">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-[7px] max-w-[300px] text-sm leading-[1.6] text-muted">{subtitle}</p>
        )}
        {children}
      </div>
      <p className="mt-auto pt-7 text-center text-xs leading-[1.6] text-faint sm:mt-10">
        {t('သင့်ဆိုင် လင့်ခ်က ဒီအတိုင်းပဲ ရှိနေမယ်')}:<br />
        <b className="font-bold text-muted">{host}/s/…</b>
      </p>
    </main>
  );
}

const labelRowCls = 'mb-2 flex items-baseline justify-between gap-3 text-[13px] font-bold leading-[1.5] text-ink';
const hintCls = 'mt-2 text-[12.5px] leading-[1.5] text-muted';
const errorInputCls = 'border-[#b4482f] shadow-[0_0_0_4px_var(--color-danger-soft)] focus:border-[#b4482f]';

function ErrorHint({ children }) {
  return (
    <p role="alert" className="mt-2 flex items-start gap-[7px] text-[12.5px] font-[650] leading-[1.5] text-danger">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="mt-0.5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.5" />
      </svg>
      <span>{children}</span>
    </p>
  );
}

function EmailField({ value, onChange }) {
  const looksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  return (
    <div>
      <label className={labelRowCls} htmlFor="auth-email"><span>Email</span></label>
      <div className="relative">
        <input id="auth-email" className={`${inputCls} pr-12`} type="email" required value={value}
          onChange={onChange} autoComplete="email" inputMode="email" />
        {looksValid && (
          <span aria-hidden="true"
            className="pointer-events-none absolute right-[15px] top-1/2 -translate-y-1/2 text-brand">
            <IconCheck className="h-[19px] w-[19px]" />
          </span>
        )}
      </div>
    </div>
  );
}

function PasswordField({ label, value, onChange, autoComplete = 'current-password', action, error, hint, id }) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  const fieldId = id || `auth-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div>
      <label className={labelRowCls} htmlFor={fieldId}>
        <span>{label}</span>
        {action}
      </label>
      <div className="relative">
        <input id={fieldId}
          className={`${inputCls} pr-12 ${error ? errorInputCls : ''}`}
          type={show ? 'text' : 'password'} required value={value}
          onChange={onChange} autoComplete={autoComplete}
          aria-invalid={error ? 'true' : undefined} />
        <button type="button" onClick={() => setShow((v) => !v)}
          aria-label={t(show ? 'Password ဖျောက်မယ်' : 'Password ပြမယ်')}
          aria-pressed={show}
          className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-faint">
          {show ? <IconEyeOff className="h-5 w-5" /> : <IconEye className="h-5 w-5" />}
        </button>
      </div>
      {error ? <ErrorHint>{error}</ErrorHint> : hint ? <p className={hintCls}>{hint}</p> : null}
    </div>
  );
}

const primaryBtnCls = `${btnCls} min-h-[54px] w-full text-base`;
const altCls = 'mt-[22px] text-center text-[13.5px] leading-[1.6] text-muted';
const altLinkCls = 'px-0.5 py-2.5 font-extrabold text-brand';

export default function Login() {
  const { user, ready, signIn } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const { busy, error, run } = useSubmit();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const from = location.state?.from || '/shops';

  if (!ready) return <Loading />;
  if (user) return <Navigate to={from} replace />;

  return (
    <AuthShell title={t('ပြန်လည်ကြိုဆိုပါတယ်')}
      subtitle={t('ဆိုင်ကို စီမံရန် ဝင်ပါ — အော်ဒါ၊ ပစ္စည်းနဲ့ ဝယ်သူတွေ တစ်နေရာတည်းမှာ။')}>
      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await signIn(email.trim(), password);
            navigate(from, { replace: true });
          });
        }}
      >
        <div className="space-y-5">
          <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordField label="Password" value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={error?.message}
            action={(
              <Link to="/forgot-password"
                className="-my-2 py-2 text-[13px] font-bold text-brand">
                {t('Password မေ့သွားလား?')}
              </Link>
            )} />
        </div>
        <button className={`${primaryBtnCls} mt-[26px]`} disabled={busy}>
          {busy ? t('ခဏစောင့်ပါ…') : t('ဝင်မယ်')}
        </button>
        <p className={altCls}>
          {t('Glovera မှာ အသစ်လား?')}{' '}
          <Link to="/register" className={altLinkCls}>{t('ဆိုင်အသစ် ဖွင့်မယ်')}</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function Register() {
  const { user, ready, register } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const { busy, error, run } = useSubmit();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [sent, setSent] = useState(false);

  if (!ready) return <Loading />;
  if (user && !sent) return <Navigate to="/shops" replace />;

  if (sent) {
    return (
      <AuthShell title={t('Email အတည်ပြုပါ')}>
        <div className="mt-5 space-y-5 text-sm leading-[1.6] text-ink">
          <p className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-brand">
              <IconMail className="h-5 w-5" />
            </span>
            <span>{t('အတည်ပြုလင့်ခ်ကို သင့် email သို့ ပို့ထားပါတယ်။ Inbox မှာ စစ်ပြီး လင့်ခ်ကို နှိပ်ပေးပါ။')}</span>
          </p>
          <p className="break-all text-muted">{email}</p>
          {user ? (
            <button className={primaryBtnCls} onClick={() => navigate('/shops')}>
              {t('ဆိုင်များသို့ သွားမယ်')}
            </button>
          ) : (
            <Link to="/login" className={primaryBtnCls}>{t('ဝင်မယ်')}</Link>
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('အကောင့်ဖွင့်မယ်')}
      subtitle={t('ဆိုင်ကို စီမံရန် ဝင်ပါ — အော်ဒါ၊ ပစ္စည်းနဲ့ ဝယ်သူတွေ တစ်နေရာတည်းမှာ။')}>
      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (password !== confirm) {
            run(async () => { throw new Error(t('Password နှစ်ခု မတူပါ')); });
            return;
          }
          run(async () => {
            await register(email.trim(), password, displayName);
            setSent(true);
          });
        }}
      >
        <div className="space-y-5">
          <div>
            <label className={labelRowCls} htmlFor="auth-name">
              <span>{t('အမည် (မထည့်လည်းရ)')}</span>
            </label>
            <input id="auth-name" className={inputCls} value={displayName} maxLength={200}
              onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
          </div>
          <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordField label="Password" value={password} autoComplete="new-password"
            hint={t('အနည်းဆုံး စာလုံး ၁၂ လုံး ထည့်ပါ')}
            onChange={(e) => setPassword(e.target.value)} />
          <PasswordField label={t('Password ထပ်ထည့်ပါ')} value={confirm} autoComplete="new-password"
            error={error?.message}
            onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <button className={`${primaryBtnCls} mt-[26px]`} disabled={busy}>
          {busy ? t('ခဏစောင့်ပါ…') : t('အကောင့်ဖွင့်မယ်')}
        </button>
        <p className={altCls}>
          {t('အကောင့် ရှိပြီးသားလား?')}{' '}
          <Link to="/login" className={altLinkCls}>{t('ဝင်မယ်')}</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const { t } = useI18n();
  const { busy, error, run } = useSubmit();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  return (
    <AuthShell title={t('Password ပြန်သတ်မှတ်မယ်')}>
      {sent ? (
        <div className="mt-5 space-y-5 text-sm leading-[1.6] text-ink">
          <p>{t('ဒီ email နဲ့ အကောင့်ရှိရင် password ပြန်သတ်မှတ်လင့်ခ် ပို့ပေးပါမယ်။ Inbox မှာ စစ်ပေးပါ။')}</p>
          <Link to="/login" className={primaryBtnCls}>{t('ဝင်မယ်')}</Link>
        </div>
      ) : (
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.post('/auth/forgot-password', { email: email.trim() });
              setSent(true);
            });
          }}
        >
          <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <ErrorHint>{error.message}</ErrorHint>}
          <button className={`${primaryBtnCls} mt-[26px]`} disabled={busy}>
            {busy ? t('ခဏစောင့်ပါ…') : t('လင့်ခ် ပို့မယ်')}
          </button>
          <p className={altCls}>
            <Link to="/login" className={altLinkCls}>{t('ဝင်မယ်')}</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPassword() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const { busy, error, run } = useSubmit();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);

  return (
    <AuthShell title={t('Password အသစ် သတ်မှတ်မယ်')}>
      {!token ? (
        <div className="mt-5 space-y-5 text-sm leading-[1.6] text-ink">
          <ErrorHint>{t('လင့်ခ် မမှန်ပါ — token မပါပါ')}</ErrorHint>
          <Link to="/forgot-password" className={`${btnGhostCls} min-h-[54px] w-full text-base`}>
            {t('လင့်ခ် အသစ် တောင်းမယ်')}
          </Link>
        </div>
      ) : done ? (
        <div className="mt-5 space-y-5 text-sm leading-[1.6] text-ink">
          <p className="flex items-start gap-2 text-success">
            <IconCheck className="mt-0.5 h-5 w-5 shrink-0" />
            {t('Password ပြောင်းပြီးပြီ။ အသစ်နဲ့ ပြန်ဝင်ပေးပါ။')}
          </p>
          <Link to="/login" className={primaryBtnCls}>{t('ဝင်မယ်')}</Link>
        </div>
      ) : (
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (password !== confirm) {
              run(async () => { throw new Error(t('Password နှစ်ခု မတူပါ')); });
              return;
            }
            run(async () => {
              await api.post('/auth/reset-password', { token, password });
              setDone(true);
            });
          }}
        >
          <div className="space-y-5">
            <PasswordField label={t('Password အသစ်')} value={password} autoComplete="new-password"
              hint={t('အနည်းဆုံး စာလုံး ၁၂ လုံး ထည့်ပါ')}
              onChange={(e) => setPassword(e.target.value)} />
            <PasswordField label={t('Password ထပ်ထည့်ပါ')} value={confirm} autoComplete="new-password"
              error={error?.message}
              onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <button className={`${primaryBtnCls} mt-[26px]`} disabled={busy}>
            {busy ? t('ခဏစောင့်ပါ…') : t('သိမ်းမယ်')}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyEmail() {
  const { t } = useI18n();
  const { user, ready, refresh } = useAuth();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState(token ? 'verifying' : 'missing');
  const [error, setError] = useState(null);
  const started = useRef(false);
  const { busy, error: resendError, done, run } = useSubmit();

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    (async () => {
      try {
        await api.post('/auth/verify-email', { token });
        setState('done');
        refresh();
      } catch (err) {
        setError(err);
        setState('failed');
      }
    })();
  }, [token, refresh]);

  return (
    <AuthShell title={t('Email အတည်ပြုပါ')}>
      <div className="mt-5">
        {state === 'verifying' && <Loading />}
        {state === 'missing' && (
          <ErrorHint>{t('လင့်ခ် မမှန်ပါ — token မပါပါ')}</ErrorHint>
        )}
        {state === 'done' && (
          <div className="space-y-5 text-sm leading-[1.6] text-ink">
            <p className="flex items-start gap-2 text-success">
              <IconCheck className="mt-0.5 h-5 w-5 shrink-0" />
              {t('Email အတည်ပြုပြီးပြီ')}
            </p>
            <Link to={user ? '/shops' : '/login'} className={primaryBtnCls}>
              {user ? t('ဆိုင်များသို့ သွားမယ်') : t('ဝင်မယ်')}
            </Link>
          </div>
        )}
        {state === 'failed' && (
          <div className="space-y-5 text-sm leading-[1.6] text-ink">
            <ErrorHint>{error?.message || t('အမှားဖြစ်သွားတယ်')}</ErrorHint>
            {ready && user && !user.emailVerified && (
              <button
                className={`${btnGhostCls} min-h-[54px] w-full text-base`}
                disabled={busy}
                onClick={() => run(async () => {
                  await api.post('/auth/resend-verification', {});
                }, t('အတည်ပြုလင့်ခ် ထပ်ပို့ပြီးပြီ'))}
              >
                {t('အတည်ပြုလင့်ခ် ထပ်ပို့မယ်')}
              </button>
            )}
            {ready && !user && (
              <Link to="/login" className={primaryBtnCls}>{t('ဝင်မယ်')}</Link>
            )}
            <SubmitFeedback error={resendError} done={done} />
          </div>
        )}
      </div>
    </AuthShell>
  );
}
