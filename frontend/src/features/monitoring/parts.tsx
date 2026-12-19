import { formatShare, loadHealth, sparkPath, type ChartRow, type Health } from './monitoring.ts';

const tone: Record<Health, string> = { good: 'approve', warning: 'review', bad: 'decline', unknown: 'neutral' };

export function HealthBadge({ health, label }: { health: Health; label: string }) {
  return <span className={`badge badge--${tone[health]}`}>{label}</span>;
}

/** Share of something used: the number, and a bar that changes colour near the limit. */
export function Meter({ ratio, label }: { ratio: number | null; label: string }) {
  if (ratio === null) return <span className="muted">нет данных</span>;
  return (
    <span className="meter">
      <span className="meter__track" role="img" aria-label={`${label}: ${formatShare(ratio)}`}>
        <span className={`meter__fill meter__fill--${loadHealth(ratio)}`} style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
      </span>
      <span className="meter__value">{formatShare(ratio)}</span>
    </span>
  );
}

/** A small line of one measure over the window, with what it shows in words. */
export function Spark({ rows, name, max, stepped = false, label }: { rows: ChartRow[]; name: string; max: number; stepped?: boolean; label: string }) {
  const path = sparkPath(rows, name, max, stepped);
  if (!path) return <span className="muted">нет данных</span>;
  return (
    <svg className="spark" viewBox="0 -0.06 1 1.12" preserveAspectRatio="none" role="img" aria-label={label}>
      <title>{label}</title>
      <path d={path} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
