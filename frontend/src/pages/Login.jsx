import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { LangToggle, useI18n } from '../lib/i18n.jsx';
import { ThemeToggle } from '../lib/theme.jsx';
import { IconMail, IconStore } from '../components/icons.jsx';
import { Field, Loading, SubmitFeedback, btnCls, btnGhostCls, inputCls, useSubmit } from '../components/ui.jsx';

function AuthShell({ title, children }) {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8 sm:px-5">
      <div className="mb-8 flex justify-end">
        <span className="flex items-center gap-2"><LangToggle /><ThemeToggle /></span>
      </div>
      <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
        <IconStore className="h-6 w-6" />
      </span>
      <h1 className="mb-1 text-center text-3xl font-bold tracking-wide text-primary">COSMATIC</h1>
      <p className="mb-1 text-center text-[9px] font-medium uppercase tracking-[0.25em] text-muted">Shop Management</p>
      <p className="mb-6 text-center text-muted">{t('ဆိုင်စီမံခန့်ခွဲမှု စနစ်')}</p>
      <div className="w-full rounded-card border border-line bg-surface p-5 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold text-ink">{title}</h2>
        {children}
      </div>
    </main>
  );
}

function EmailField({ value, onChange }) {
  return (
    <Field label="Email">
      <input className={inputCls} type="email" required value={value}
        onChange={onChange} autoComplete="email" inputMode="email" />
    </Field>
  );
}

function PasswordField({ label, value, onChange, autoComplete = 'current-password' }) {
  return (
    <Field label={label}>
      <input className={inputCls} type="password" required value={value}
        onChange={onChange} autoComplete={autoComplete} />
    </Field>
  );
}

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
    <AuthShell title={t('ဝင်မယ်')}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await signIn(email.trim(), password);
            navigate(from, { replace: true });
          });
        }}
      >
        <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label="Password" value={password}
          onChange={(e) => setPassword(e.target.value)} />
        <button className={`${btnCls} w-full`} disabled={busy}>
          {busy ? t('ခဏစောင့်ပါ…') : t('ဝင်မယ်')}
        </button>
        <SubmitFeedback error={error} />
        <p className="text-center text-sm">
          <Link to="/forgot-password" className="font-medium text-brand underline">
            {t('Password မေ့သွားလား?')}
          </Link>
        </p>
        <p className="text-center text-sm text-muted">
          {t('အကောင့် မရှိသေးဘူးလား?')}{' '}
          <Link to="/register" className="font-semibold text-brand underline">
            {t('အကောင့်ဖွင့်မယ်')}
          </Link>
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
        <div className="space-y-3 text-sm text-ink">
          <p className="flex items-start gap-2">
            <IconMail className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <span>{t('အတည်ပြုလင့်ခ်ကို သင့် email သို့ ပို့ထားပါတယ်။ Inbox မှာ စစ်ပြီး လင့်ခ်ကို နှိပ်ပေးပါ။')}</span>
          </p>
          <p className="text-muted">{email}</p>
          {user ? (
            <button className={`${btnCls} w-full`} onClick={() => navigate('/shops')}>
              {t('ဆိုင်များသို့ သွားမယ်')}
            </button>
          ) : (
            <Link to="/login" className={`${btnCls} w-full`}>{t('ဝင်မယ်')}</Link>
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('အကောင့်ဖွင့်မယ်')}>
      <form
        className="space-y-3"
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
        <Field label={t('အမည် (မထည့်လည်းရ)')}>
          <input className={inputCls} value={displayName} maxLength={200}
            onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
        </Field>
        <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label="Password" value={password} autoComplete="new-password"
          onChange={(e) => setPassword(e.target.value)} />
        <PasswordField label={t('Password ထပ်ထည့်ပါ')} value={confirm} autoComplete="new-password"
          onChange={(e) => setConfirm(e.target.value)} />
        <button className={`${btnCls} w-full`} disabled={busy}>
          {busy ? t('ခဏစောင့်ပါ…') : t('အကောင့်ဖွင့်မယ်')}
        </button>
        <SubmitFeedback error={error} />
        <p className="text-center text-sm text-muted">
          {t('အကောင့် ရှိပြီးသားလား?')}{' '}
          <Link to="/login" className="font-semibold text-brand underline">
            {t('ဝင်မယ်')}
          </Link>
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
        <div className="space-y-3 text-sm text-ink">
          <p>{t('ဒီ email နဲ့ အကောင့်ရှိရင် password ပြန်သတ်မှတ်လင့်ခ် ပို့ပေးပါမယ်။ Inbox မှာ စစ်ပေးပါ။')}</p>
          <Link to="/login" className={`${btnCls} w-full`}>{t('ဝင်မယ်')}</Link>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api.post('/auth/forgot-password', { email: email.trim() });
              setSent(true);
            });
          }}
        >
          <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className={`${btnCls} w-full`} disabled={busy}>
            {busy ? t('ခဏစောင့်ပါ…') : t('လင့်ခ် ပို့မယ်')}
          </button>
          <SubmitFeedback error={error} />
          <p className="text-center text-sm">
            <Link to="/login" className="font-medium text-brand underline">{t('ဝင်မယ်')}</Link>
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
        <div className="space-y-3 text-sm text-ink">
          <p className="text-danger">{t('လင့်ခ် မမှန်ပါ — token မပါပါ')}</p>
          <Link to="/forgot-password" className={`${btnGhostCls} w-full`}>
            {t('လင့်ခ် အသစ် တောင်းမယ်')}
          </Link>
        </div>
      ) : done ? (
        <div className="space-y-3 text-sm text-ink">
          <p className="text-success">{t('Password ပြောင်းပြီးပြီ။ အသစ်နဲ့ ပြန်ဝင်ပေးပါ။')}</p>
          <Link to="/login" className={`${btnCls} w-full`}>{t('ဝင်မယ်')}</Link>
        </div>
      ) : (
        <form
          className="space-y-3"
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
          <PasswordField label={t('Password အသစ်')} value={password} autoComplete="new-password"
            onChange={(e) => setPassword(e.target.value)} />
          <PasswordField label={t('Password ထပ်ထည့်ပါ')} value={confirm} autoComplete="new-password"
            onChange={(e) => setConfirm(e.target.value)} />
          <button className={`${btnCls} w-full`} disabled={busy}>
            {busy ? t('ခဏစောင့်ပါ…') : t('သိမ်းမယ်')}
          </button>
          <SubmitFeedback error={error} />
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
      {state === 'verifying' && <Loading />}
      {state === 'missing' && (
        <p className="text-sm text-danger">{t('လင့်ခ် မမှန်ပါ — token မပါပါ')}</p>
      )}
      {state === 'done' && (
        <div className="space-y-3 text-sm text-ink">
          <p className="text-success">{t('Email အတည်ပြုပြီးပြီ')}</p>
          <Link to={user ? '/shops' : '/login'} className={`${btnCls} w-full`}>
            {user ? t('ဆိုင်များသို့ သွားမယ်') : t('ဝင်မယ်')}
          </Link>
        </div>
      )}
      {state === 'failed' && (
        <div className="space-y-3 text-sm text-ink">
          <p className="text-danger">{error?.message || t('အမှားဖြစ်သွားတယ်')}</p>
          {ready && user && !user.emailVerified && (
            <button
              className={`${btnGhostCls} w-full`}
              disabled={busy}
              onClick={() => run(async () => {
                await api.post('/auth/resend-verification', {});
              }, t('အတည်ပြုလင့်ခ် ထပ်ပို့ပြီးပြီ'))}
            >
              {t('အတည်ပြုလင့်ခ် ထပ်ပို့မယ်')}
            </button>
          )}
          {ready && !user && (
            <Link to="/login" className={`${btnCls} w-full`}>{t('ဝင်မယ်')}</Link>
          )}
          <SubmitFeedback error={resendError} done={done} />
        </div>
      )}
    </AuthShell>
  );
}
