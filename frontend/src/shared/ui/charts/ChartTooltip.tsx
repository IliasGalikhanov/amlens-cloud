import type { ReactNode } from 'react';
import './charts.css';

export interface TooltipRow {
  color?: string;
  label: string;
  value: ReactNode;
}

/** The floating card shown on hover: a title and aligned rows, the colour only as a key beside the text. */
export function ChartTooltipCard({ title, rows, footer }: { title: ReactNode; rows: TooltipRow[]; footer?: ReactNode }) {
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip__title">{title}</p>
      {rows.map((row) => (
        <p key={row.label} className="chart-tooltip__row">
          {row.color && <span className="chart-key" style={{ background: row.color }} />}
          <span className="chart-tooltip__label">{row.label}</span>
          <span className="chart-tooltip__value">{row.value}</span>
        </p>
      ))}
      {footer && <p className="chart-tooltip__footer">{footer}</p>}
    </div>
  );
}

/** Legend above a chart: identity never rests on colour alone. */
export function ChartLegend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <ul className="chart-legend">
      {items.map((item) => (
        <li key={item.label}><span className="chart-key" style={{ background: item.color }} />{item.label}</li>
      ))}
    </ul>
  );
}
