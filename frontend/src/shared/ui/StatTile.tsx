import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';

export type StatTone = 'accent' | 'approve' | 'review' | 'decline' | 'dots' | 'plain';

/**
 * One figure in a small card, the same on every screen: a grey label, a large
 * value, one line under it, an icon or a ring in the corner, and a background
 * glow in the colour of what the figure means. With `onClick` it is a filter or
 * a tab, and `selected` marks the chosen one.
 */
export function StatTile({ label, value, hint, tone = 'plain', icon, corner, onClick, selected }: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: StatTone;
  icon?: IconName;
  corner?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
}) {
  return (
    <article className={`stat-tile stat-tile--${tone}`} data-selected={selected || undefined}>
      {onClick && <button type="button" className="stat-tile__hit" aria-pressed={!!selected} aria-label={label} onClick={onClick} />}
      {icon && <span className={`stat-tile__icon stat-tile__icon--${tone}`}><Icon name={icon} size={20} /></span>}
      {corner && <span className="stat-tile__corner">{corner}</span>}
      <p className="stat-tile__label">{label}</p>
      <p className="stat-tile__value">{value}</p>
      {hint && <p className="stat-tile__hint">{hint}</p>}
    </article>
  );
}

export function StatTiles({ label, children }: { label: string; children: ReactNode }) {
  return <section className="stat-tiles" aria-label={label}>{children}</section>;
}
