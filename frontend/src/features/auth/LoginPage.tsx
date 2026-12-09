import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { ErrorNotice } from '../../shared/ui/Notice.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { useAuth } from './AuthProvider.tsx';
import { safeNext } from './session.ts';
import '../../shared/ui/ui.css';
import './LoginPage.css';

/** What the console does, shown as small cards over the picture on the right. Illustrative, not live data. */
const glimpses = [
  { tone: 'decline', icon: 'shield', title: 'Перевод отклонён', text: '1 502 009 ₸ · балл риска 82' },
  { tone: 'accent', icon: 'loop', title: 'Найден круг из 4 счетов', text: 'деньги вернулись отправителю за 3 часа' },
  { tone: 'approve', icon: 'check', title: 'Очередь разобрана', text: '18 операций за 12 минут' },
] as const;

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
      <section className="login__side">
        <div className="login__brand"><span className="brand-mark" aria-hidden="true" />AERO</div>

        <form className="login__form" onSubmit={submit} noValidate>
          <div className="login__heading login__rise" style={{ animationDelay: '60ms' }}>
            <h1>Добро пожаловать</h1>
            <p>Войдите, чтобы проверять операции и управлять правилами скоринга</p>
          </div>

          {signOutReason === 'expired' && !error && (
            <p className="login__note">Сессия закончилась. Войдите снова, чтобы продолжить.</p>
          )}

          <label className="login__field login__rise" style={{ animationDelay: '140ms' }}>
            <span>Рабочий email</span>
            <input
              type="email" name="email" autoComplete="username" required autoFocus placeholder="name@bank.kz"
              value={email} onChange={(event) => setEmail(event.target.value)}
            />
          </label>

          <label className="login__field login__rise" style={{ animationDelay: '200ms' }}>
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

          <button className="login__submit login__rise" style={{ animationDelay: '260ms' }} type="submit" disabled={busy || !email || !password}>
            {busy ? 'Входим…' : 'Войти'}
          </button>

          <p className="login__help login__rise" style={{ animationDelay: '320ms' }}>
            Нет доступа? Учётные записи аналитиков заводит администратор банка.
          </p>
        </form>

        <p className="login__foot">Антифрод-консоль · только для сотрудников</p>
      </section>

      <section className="login__art" aria-hidden="true">
        <div className="login__picture">
          <div className="login__glimpses">
            {glimpses.map((card, i) => (
              <div key={card.title} className={`login__glimpse login__glimpse--${card.tone}`} style={{ animationDelay: `${500 + i * 160}ms` }}>
                <span className="login__glimpse-icon"><Icon name={card.icon} size={18} /></span>
                <span className="login__glimpse-text">
                  <strong>{card.title}</strong>
                  <span>{card.text}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
