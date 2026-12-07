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
    <main className="login">
      <div className="login__box">
        <div className="login__brand"><span className="brand-mark" aria-hidden="true" />Антифрод</div>
        <form className="login__form" onSubmit={submit} noValidate>
          <div className="login__heading">
            <h1>Вход в консоль</h1>
            <p className="muted">Проверка операций и управление правилами скоринга</p>
          </div>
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
        </form>
        <p className="login__help">Нет доступа? Учётные записи аналитиков заводит администратор.</p>
      </div>
    </main>
  );
}
