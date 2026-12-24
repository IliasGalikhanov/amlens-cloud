import { useRouteError } from 'react-router';
import './lost.css';

/** Last line of defence when a screen crashes: say so plainly and offer a way back. */
export function RouteError() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);
  return (
    <main className="lost lost--alone" role="alert">
      <h1>Экран не открылся</h1>
      <p>Это ошибка в интерфейсе, данные не потеряны. Обновите страницу. Если ошибка повторится, сообщите команде разработки.</p>
      <div className="lost__ways">
        <button type="button" className="button button--primary" onClick={() => window.location.reload()}>Обновить страницу</button>
      </div>
    </main>
  );
}
