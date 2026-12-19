import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../features/auth/AuthProvider.tsx';
import { useReviewQueue } from '../features/transactions/queries.ts';
import '../shared/ui/ui.css';
import { UserMenu } from './UserMenu.tsx';
import './Layout.css';

const sections: { to: string; label: string; admin?: boolean }[] = [
  { to: '/overview', label: 'Обзор' },
  { to: '/queue', label: 'Очередь' },
  { to: '/accounts', label: 'Счета' },
  { to: '/rules', label: 'Правила' },
  { to: '/transfers', label: 'Схема переводов' },
  { to: '/monitoring', label: 'Мониторинг', admin: true },
];

/** A floating glass bar on top, the screen below it in one centred column. */
export function Layout() {
  const queue = useReviewQueue();
  const { can } = useAuth();
  const waiting = queue.data?.items.length ?? 0;
  return (
    <div className="shell">
      <a className="skip-link" href="#main">К содержимому</a>
      <header className="topbar">
        <div className="topbar__inner">
          <NavLink to="/" className="topbar__brand glass-pill">
            <span className="brand-mark" aria-hidden="true" />
            AERO
          </NavLink>
          <nav className="topbar__nav glass-pill" aria-label="Разделы">
            {sections.filter((section) => !section.admin || can('viewMonitoring')).map((section) => (
              <NavLink key={section.to} to={section.to} className="topbar__link">
                {section.label}
                {section.to === '/queue' && waiting > 0 && (
                  <span className="topbar__count" aria-label={`ждут решения: ${waiting}`}>{waiting}</span>
                )}
              </NavLink>
            ))}
          </nav>
          <UserMenu />
        </div>
      </header>
      <main id="main" className="shell__main">
        <Outlet />
      </main>
    </div>
  );
}
