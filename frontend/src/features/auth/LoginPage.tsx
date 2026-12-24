import { Component, lazy, Suspense, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { hasWebGL } from '../../shared/lib/webgl.ts';
import { ErrorNotice } from '../../shared/ui/Notice.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { useAuth } from './AuthProvider.tsx';
import { safeNext } from './session.ts';
import '../../shared/ui/ui.css';
import './LoginPage.css';

// three.js is large and only decorates this page, so the form never waits for it.
const LoginNetwork = lazy(() => import('./LoginNetwork.tsx'));

/** The picture may fail to load; signing in must still work. */
class Quiet extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? null : this.props.children; }
}

export function LoginPage() {
  const { user, signIn, signOutReason } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // A phone shows the form alone and does not download the picture.
  const [wide] = useState(() => window.matchMedia('(min-width: 901px)').matches && hasWebGL());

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
    <main className={`login${wide ? '' : ' login--plain'}`}>
      <section className="login__side">
        <div className="login__brand"><span className="brand-mark" aria-hidden="true" />AERO</div>

        <form className="login__form" onSubmit={submit} noValidate>
          <div className="login__heading">
            <h1>Добро пожаловать</h1>
            <p>Войдите, чтобы проверять операции и управлять правилами скоринга</p>
          </div>

          {signOutReason === 'expired' && !error && (
            <p className="login__note">Сессия закончилась. Войдите снова, чтобы продолжить.</p>
          )}

          <label className="login__field">
            <span>Рабочий email</span>
            <input
              type="email" name="email" autoComplete="username" required autoFocus placeholder="name@bank.kz"
              value={email} onChange={(event) => setEmail(event.target.value)}
            />
          </label>

          <label className="login__field">
            <span>Пароль</span>
            <span className="login__password">
              <input
                type={shown ? 'text' : 'password'} name="password" autoComplete="current-password" required placeholder="Ваш пароль"
                value={password} onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button" className="login__eye" onClick={() => setShown((value) => !value)}
                aria-label={shown ? 'Скрыть пароль' : 'Показать пароль'} aria-pressed={shown}
              >
                <Icon name={shown ? 'eyeOff' : 'eye'} size={20} />
              </button>
            </span>
          </label>

          {error !== null && <ErrorNotice error={error} />}

          <button className="login__submit" type="submit" disabled={busy || !email || !password}>
            {busy ? 'Входим…' : 'Войти'}
          </button>

          <p className="login__help">
            Нет доступа? Учётные записи аналитиков заводит администратор банка.
          </p>
        </form>

        <p className="login__foot">Антифрод-консоль · только для сотрудников</p>
      </section>

      {wide && (
        <section className="login__art" aria-hidden="true">
          <Quiet><Suspense fallback={null}><LoginNetwork /></Suspense></Quiet>
          <p>Так консоль видит переводы: красным отмечен круг, по которому деньги вернулись к отправителю. Это пример, а не данные банка.</p>
        </section>
      )}
    </main>
  );
}
