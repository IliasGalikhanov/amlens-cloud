import { Link, useLocation } from 'react-router';
import './lost.css';

export function NotFound() {
  const { pathname } = useLocation();
  return (
    <section className="lost">
      <h1>Такой страницы нет</h1>
      <p>По адресу <span className="mono">{pathname}</span> ничего не нашлось. Возможно, в ссылке опечатка.</p>
      <div className="lost__ways">
        <Link className="button button--primary" to="/overview">Открыть обзор</Link>
        <Link to="/queue">Очередь на проверку</Link>
      </div>
    </section>
  );
}
