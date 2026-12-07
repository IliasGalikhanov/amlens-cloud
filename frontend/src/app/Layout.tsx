import { NavLink, Outlet } from 'react-router';
import './Layout.css';

const sections = [
  { to: '/queue', label: 'Очередь на проверку' },
  { to: '/accounts', label: 'Счета' },
  { to: '/rules', label: 'Правила скоринга' },
  { to: '/transfers', label: 'Схема переводов' },
];

/** Navigation rail on the left, the current screen on the right. */
export function Layout() {
  return (
    <div className="shell">
      <a className="skip-link" href="#main">К содержимому</a>
      <nav className="rail" aria-label="Разделы">
        <div className="rail__brand">
          <span className="rail__mark" aria-hidden="true" />
          Антифрод
        </div>
        <ul className="rail__nav">
          {sections.map((section) => (
            <li key={section.to}>
              <NavLink to={section.to} className="rail__link">{section.label}</NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main id="main" className="shell__main">
        <Outlet />
      </main>
    </div>
  );
}
