import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { Field, SubmitFeedback, btnCls, cardCls, inputCls, useSubmit } from '../components/ui.jsx';

export default function Login() {
  const { user, mode, signIn, register } = useAuth();
  const navigate = useNavigate();
  const { busy, error, run } = useSubmit();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isRegister, setIsRegister] = useState(false);

  if (user) return <Navigate to="/shops" replace />;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4">
      <h1 className="mb-1 text-center text-3xl font-bold tracking-wide text-primary">COSMATIC</h1>
      <p className="mb-1 text-center text-[9px] font-medium uppercase tracking-[0.25em] text-muted">Shop Management</p>
      <p className="mb-6 text-center text-muted">ဆိုင်စီမံခန့်ခွဲမှု စနစ်</p>
      <div className={cardCls}>
        {mode === 'none' && (
          <div className="text-sm text-ink">
            <p className="font-medium text-warning">ဝင်ရောက်မှု မရသေးပါ</p>
            <p className="mt-2">
              စနစ် ပြင်ဆင်နေဆဲ ဖြစ်ပါတယ်။ ခဏနေ ပြန်ကြိုးစားပါ၊
              မရသေးရင် ဆိုင်ပိုင်ရှင်ကို ဆက်သွယ်ပါ။
            </p>
          </div>
        )}
        {mode === 'dev' && (
          <div className="space-y-3">
            <p className="rounded-control bg-warning-soft px-3 py-2 text-sm text-warning">
              စမ်းသပ်ဝင်ရောက်မှု
            </p>
            <button
              className={`${btnCls} w-full`}
              disabled={busy}
              onClick={() => run(async () => { await signIn(); navigate('/shops'); })}
            >
              စမ်းသပ်အကောင့်ဖြင့် ဝင်မယ်
            </button>
            <SubmitFeedback error={error} />
          </div>
        )}
        {mode === 'firebase' && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                if (isRegister) await register(email, password);
                else await signIn(email, password);
                navigate('/shops');
              });
            }}
          >
            <Field label="Email">
              <input className={inputCls} type="email" required value={email}
                onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <Field label="Password">
              <input className={inputCls} type="password" required value={password}
                onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </Field>
            <button className={`${btnCls} w-full`} disabled={busy}>
              {isRegister ? 'အကောင့်ဖွင့်မယ်' : 'ဝင်မယ်'}
            </button>
            <SubmitFeedback error={error} />
            <p className="text-center text-sm text-muted">
              {isRegister ? 'အကောင့် ရှိပြီးသားလား? ' : 'အကောင့် မရှိသေးဘူးလား? '}
              <button type="button" className="font-semibold text-brand underline"
                onClick={() => setIsRegister(!isRegister)}>
                {isRegister ? 'ဝင်မယ်' : 'အကောင့်ဖွင့်မယ်'}
              </button>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
