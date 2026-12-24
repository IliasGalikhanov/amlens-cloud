import { useState } from 'react';
import { plural } from '../../shared/lib/format.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import { heatTotals, type HeatCell } from './stats.ts';

type Measure = 'count' | 'risk';
const dayNames = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const fullDayNames = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];

/** Below this many operations a share is noise; such cells stay neutral in the risk view. */
const MIN_FOR_SHARE = 3;

/**
 * When operations happen and when the risky ones do: one hue, light to dark.
 * Each cell is a button so the details are reachable by keyboard too.
 */
export function ActivityHeatmap({ cells, days }: { cells: HeatCell[]; days: number }) {
  const [measure, setMeasure] = useState<Measure>('count');
  const [active, setActive] = useState<HeatCell | null>(null);

  const valueOf = (cell: HeatCell) => (measure === 'count' ? cell.count : cell.count >= MIN_FOR_SHARE ? cell.risky / cell.count : 0);
  const max = Math.max(...cells.map(valueOf), measure === 'count' ? 1 : 0.01);
  const fill = (cell: HeatCell) => {
    const value = valueOf(cell);
    if (value === 0) return 'var(--neutral-wash)';
    const strength = Math.round(14 + 86 * Math.sqrt(value / max));
    return `color-mix(in oklab, var(--accent) ${strength}%, var(--ramp-low))`;
  };
  const shareText = (cell: HeatCell) => (cell.count ? `${Math.round((cell.risky / cell.count) * 100)} %` : '—');
  const maxText = measure === 'count' ? `${max}` : `${Math.round(max * 100)} %`;
  const totals = heatTotals(cells);
  const hourText = (hour: number | null) => (hour === null ? '—' : `${String(hour).padStart(2, '0')}:00–${String(hour).padStart(2, '0')}:59`);

  return (
    <section className="panel chart-card chart-card--full" aria-labelledby="heatmap-title">
      <div className="chart-card__head">
        <div>
          <h2 id="heatmap-title" className="panel__title">Когда идут операции</h2>
          <p className="panel__subtitle">день недели и час по времени банка, за последние {days} {plural(days, ['день', 'дня', 'дней'])}</p>
        </div>
        <div className="segmented" role="group" aria-label="Что показать">
          <button type="button" className="segmented__item" aria-pressed={measure === 'count'} onClick={() => setMeasure('count')}>Операций</button>
          <button type="button" className="segmented__item" aria-pressed={measure === 'risk'} onClick={() => setMeasure('risk')}>Доля рискованных</button>
        </div>
      </div>

      <div className="heatmap" onMouseLeave={() => setActive(null)}>
        <div className="heatmap__hours" aria-hidden="true">
          {Array.from({ length: 24 }, (_, hour) => <span key={hour}>{hour % 3 === 0 ? String(hour).padStart(2, '0') : ''}</span>)}
        </div>
        {dayNames.map((name, day) => (
          <div key={name} className="heatmap__row">
            <span className="heatmap__day">{name}</span>
            {cells.slice(day * 24, day * 24 + 24).map((cell) => (
              <button
                key={cell.hour} type="button" className="heatmap__cell" style={{ background: fill(cell) }}
                aria-label={`${fullDayNames[day]}, ${cell.hour}:00: ${cell.count} операций, рискованных ${cell.risky}`}
                onMouseEnter={() => setActive(cell)} onFocus={() => setActive(cell)} onBlur={() => setActive(null)}
                aria-pressed={active === cell}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="heatmap__foot">
        <div className="heatmap__scale" aria-hidden="true">
          <span>0</span>
          <span className="heatmap__ramp" />
          <span>{maxText}</span>
        </div>
        <div className="heatmap__detail" aria-live="polite">
          {active ? (
            <ChartTooltipCard
              title={`${fullDayNames[active.day][0].toUpperCase()}${fullDayNames[active.day].slice(1)}, ${String(active.hour).padStart(2, '0')}:00–${String(active.hour).padStart(2, '0')}:59`}
              rows={[
                { label: 'Операций', value: active.count },
                { label: 'На проверке или отклонены', value: `${active.risky} (${shareText(active)})` },
              ]}
            />
          ) : (
            <p className="muted">Наведите на клетку, чтобы увидеть цифры.{measure === 'risk' && ` Клетки, где меньше ${MIN_FOR_SHARE} операций, не закрашены.`}</p>
          )}
        </div>
      </div>
      <dl className="heat-totals">
        <div><dt>Всего за {days} {plural(days, ['день', 'дня', 'дней'])}</dt><dd>{totals.total.toLocaleString('ru-RU')}</dd></div>
        <div><dt>Пиковый час</dt><dd>{hourText(totals.peakHour)}</dd></div>
        <div><dt>Самый активный день</dt><dd>{totals.busiestDay === null ? '—' : fullDayNames[totals.busiestDay]}</dd></div>
        <div><dt>Рискованных</dt><dd>{totals.risky.toLocaleString('ru-RU')}{totals.total > 0 && <span className="muted"> · {Math.round((totals.risky / totals.total) * 100)} %</span>}</dd></div>
      </dl>
    </section>
  );
}
