import { useRouteError } from 'react-router';
import '../shared/ui/ui.css';

/** Last line of defence when a screen crashes: say so plainly and offer a way back. */
export function RouteError() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);
  return (
    <main className="empty" role="alert">
      <p className="empty__title">Экран не открылся из-за ошибки в интерфейсе</p>
      <div className="empty__body">
        <p>Данные не потеряны. Обновите страницу; если ошибка повторяется, сообщите команде разработки.</p>
        <p style={{ marginTop: 12 }}>
          <button type="button" className="button" onClick={() => window.location.reload()}>Обновить страницу</button>
        </p>
      </div>
    </main>
  );
}
