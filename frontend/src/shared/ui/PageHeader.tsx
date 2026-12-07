import type { ReactNode } from 'react';
import './ui.css';

export function PageHeader({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <header className="page-header">
      {back && <div className="page-header__back">{back}</div>}
      <div className="page-header__row">
        <h1>{title}</h1>
        {children && <div className="page-header__actions">{children}</div>}
      </div>
    </header>
  );
}
