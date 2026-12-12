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
      <h1 className="mb-1 text-center text-3xl font-bold text-pink-700">COSMATIC</h1>
      <p className="mb-6 text-center text-slate-500">ဆိုင်စီမံခန့်ခွဲမှု စနစ်</p>
      <div className={cardCls}>
        {mode === 'none' && (
          <div className="text-sm text-slate-700">
            <p className="font-medium text-amber-700">Auth မသတ်မှတ်ရသေးပါ</p>
            <p className="mt-2">
              Firebase config (<code>VITE_FIREBASE_*</code>) သို့မဟုတ် dev အတွက်
              <code> VITE_DEV_AUTH_TOKEN</code> ကို <code>frontend/.env</code> မှာ
              ထည့်ပြီးမှ ဝင်လို့ရမယ်။ အသေးစိတ်ကို Slice 5 report မှာ ကြည့်ပါ။
            </p>
          </div>
        )}
        {mode === 'dev' && (
          <div className="space-y-3">
            <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">
              Dev mode — fake token နဲ့ ဝင်မယ် (local development အတွက်သာ)
            </p>
            <button
              className={`${btnCls} w-full`}
              disabled={busy}
              onClick={() => run(async () => { await signIn(); navigate('/shops'); })}
            >
              Dev mode နဲ့ ဝင်မယ်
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
            <p className="text-center text-sm text-slate-600">
              {isRegister ? 'အကောင့် ရှိပြီးသားလား? ' : 'အကောင့် မရှိသေးဘူးလား? '}
              <button type="button" className="font-medium text-pink-700 underline"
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
