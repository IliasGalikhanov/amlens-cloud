import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import type { ComparePoint, Metric, Range } from './stats.ts';

const titles: Record<Metric, string> = { total: 'Операции', review: 'Ушли на проверку', declined: 'Отклонено' };
const tabs: { value: Metric; label: string }[] = [
  { value: 'total', label: 'Все' }, { value: 'review', label: 'На проверку' }, { value: 'declined', label: 'Отклонено' },
];
const per: Record<Range, string> = { day: 'по часам', week: 'по дням', month: 'по дням' };
const previousLabel: Record<Range, string> = { day: 'прошлые сутки', week: 'прошлая неделя', month: 'прошлые 30 дней' };

/**
 * One measure at a time, over the period, with the same stretch just
 * before drawn as a dashed line underneath.
 */
export function ActivityChart({ data, metric, onMetric, range, showPrevious, onShowPrevious }: {
  data: ComparePoint[]; metric: Metric; onMetric: (metric: Metric) => void; range: Range; showPrevious: boolean; onShowPrevious: (show: boolean) => void;
}) {
  const c = chartColors();
  const color = metric === 'total' ? c.accent : metric === 'review' ? c.review : c.declined;
  const hasPrevious = data.some((p) => p.before !== null);

  return (
    <section className="panel chart-card chart-card--wide" aria-labelledby="activity-title">
      <div className="chart-card__head">
        <div>
          <h2 id="activity-title" className="panel__title">{titles[metric]} {per[range]}</h2>
          <p className="panel__subtitle">по времени банка, Алматы</p>
        </div>
        <div className="trend__tools">
          <div className="segmented" role="group" aria-label="Показатель">
            {tabs.map((tab) => (
              <button key={tab.value} type="button" className="segmented__item" aria-pressed={metric === tab.value} onClick={() => onMetric(tab.value)}>{tab.label}</button>
            ))}
          </div>
        {hasPrevious && (
          <label className="switch">
            <input type="checkbox" checked={showPrevious} onChange={(event) => onShowPrevious(event.target.checked)} />
            <span className="switch__track" aria-hidden="true" />
            <span>Прошлый период</span>
          </label>
        )}
        </div>
      </div>
      <div className="chart-card__plot" style={{ minHeight: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 24, bottom: 0, left: -12 }}>
            <defs>
              <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.18} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={range === 'month' ? 4 : range === 'day' ? 2 : 0} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
            <Tooltip
              cursor={{ stroke: c.grid, strokeWidth: 1 }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const point = payload[0].payload as ComparePoint;
                return (
                  <ChartTooltipCard
                    title={label}
                    rows={[
                      { color, label: 'Сейчас', value: point.now },
                      ...(showPrevious && point.before !== null ? [{ label: previousLabel[range], value: point.before }] : []),
                    ]}
                  />
                );
              }}
            />
            {showPrevious && hasPrevious && (
              <Line type="monotone" dataKey="before" stroke={c.axis} strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} connectNulls />
            )}
            <Area
              type="monotone" dataKey="now" stroke={color} strokeWidth={2} fill="url(#trend-fill)"
              activeDot={{ r: 4, strokeWidth: 2, stroke: c.surface }} animationDuration={600}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
