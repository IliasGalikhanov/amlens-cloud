import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../features/auth/AuthProvider.tsx';
import { useReviewQueue } from '../features/transactions/queries.ts';
import { roleLabel } from '../shared/lib/labels.ts';
import '../shared/ui/ui.css';
import './Layout.css';

const sections = [
  { to: '/queue', label: 'Очередь' },
  { to: '/accounts', label: 'Счета' },
  { to: '/rules', label: 'Правила скоринга' },
  { to: '/transfers', label: 'Схема переводов' },
];

/** Navigation rail on the left, the current screen on the right. */
export function Layout() {
  const { user, signOut } = useAuth();
  const queue = useReviewQueue();
  const waiting = queue.data?.items.length ?? 0;
  return (
    <div className="shell">
      <a className="skip-link" href="#main">К содержимому</a>
      <nav className="rail" aria-label="Разделы">
        <div className="rail__brand">
          <span className="brand-mark" aria-hidden="true" />
          Антифрод
        </div>
        <ul className="rail__nav">
          {sections.map((section) => (
            <li key={section.to}>
              <NavLink to={section.to} className="rail__link">
                {section.label}
                {section.to === '/queue' && waiting > 0 && <span className="rail__count" aria-label={`ждут: ${waiting}`}>{waiting}</span>}
              </NavLink>
            </li>
          ))}
        </ul>
        {user && (
          <div className="rail__footer">
            <span className="rail__user">{user.email}</span>
            <span className="rail__role">{roleLabel[user.role]}</span>
            <button type="button" className="rail__logout" onClick={() => signOut()}>Выйти</button>
          </div>
        )}
      </nav>
      <main id="main" className="shell__main">
        <Outlet />
      </main>
    </div>
  );
}
