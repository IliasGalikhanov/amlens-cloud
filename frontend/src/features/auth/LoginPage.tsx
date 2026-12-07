import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { ErrorNotice } from '../../shared/ui/Notice.tsx';
import { useAuth } from './AuthProvider.tsx';
import { safeNext } from './session.ts';
import '../../shared/ui/ui.css';
import './LoginPage.css';

export function LoginPage() {
  const { user, signIn, signOutReason } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (user && !busy) return <Navigate to={next} replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      navigate(next, { replace: true });
    } catch (caught) {
      setError(caught);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login__intro" aria-hidden="true">
        <div className="login__brand"><span className="brand-mark" />Антифрод</div>
        <div className="login__scale">
          <p className="login__tagline">Каждая операция получает балл риска. Всё, что выше порога, попадает к вам.</p>
          <div className="login__track">
            <span className="login__zone login__zone--approve">одобрить</span>
            <span className="login__zone login__zone--review">на проверку</span>
            <span className="login__zone login__zone--decline">отклонить</span>
          </div>
          <div className="login__ticks"><span>0</span><span>40</span><span>80</span><span>100</span></div>
        </div>
      </section>

      <main className="login__panel">
        <form className="login__form" onSubmit={submit} noValidate>
          <h1>Вход в консоль</h1>
          {signOutReason === 'expired' && !error && (
            <p className="login__note">Сессия закончилась. Войдите снова, чтобы продолжить.</p>
          )}
          <label className="field">
            <span className="field__label">Рабочий email</span>
            <input
              className="input" type="email" name="email" autoComplete="username" required autoFocus
              value={email} onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">Пароль</span>
            <input
              className="input" type="password" name="password" autoComplete="current-password" required
              value={password} onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error !== null && <ErrorNotice error={error} />}
          <button className="button button--primary login__submit" type="submit" disabled={busy || !email || !password}>
            {busy ? 'Входим…' : 'Войти'}
          </button>
          <p className="login__help">Нет доступа? Учётные записи аналитиков заводит администратор.</p>
        </form>
      </main>
    </div>
  );
}
