import type { ReactNode } from 'react';
import { errorMessage } from '../lib/errors.ts';
import './ui.css';

/** An error with what to do about it, and an optional retry. */
export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="notice notice--error" role="alert">
      <span>{errorMessage(error)}</span>
      {onRetry && <button type="button" className="button button--quiet" onClick={onRetry}>Повторить</button>}
    </div>
  );
}

export function SuccessNotice({ children }: { children: ReactNode }) {
  return <div className="notice notice--success" role="status">{children}</div>;
}

/** Nothing to show: say why and what can be done. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty__title">{title}</p>
      {children && <div className="empty__body">{children}</div>}
    </div>
  );
}

export function Loading({ label = 'Загружаем…' }: { label?: string }) {
  return <div className="loading" role="status" aria-live="polite"><span className="loading__bar" />{label}</div>;
}
