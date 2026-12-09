import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartLegend, ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import type { Bucket, Range } from './stats.ts';

const title: Record<Range, string> = { day: 'Операции по часам', week: 'Операции по дням', month: 'Операции по дням' };

/** Stacked columns: how many operations each hour or day, and how they ended. */
export function ActivityChart({ data, range }: { data: Bucket[]; range: Range }) {
  const c = chartColors();
  const series = [
    { key: 'approved', label: 'Одобрены', color: c.approved },
    { key: 'review', label: 'На проверке', color: c.review },
    { key: 'declined', label: 'Отклонены', color: c.declined },
  ] as const;

  return (
    <section className="panel chart-card chart-card--wide" aria-labelledby="activity-title">
      <div className="chart-card__head">
        <div>
          <h2 id="activity-title" className="panel__title">{title[range]}</h2>
          <p className="panel__subtitle">по времени банка, Алматы</p>
        </div>
        <ChartLegend items={series.map((s) => ({ color: s.color, label: s.label }))} />
      </div>
      <div className="chart-card__plot" style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -12 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={range === 'month' ? 4 : range === 'day' ? 2 : 0} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
            <Tooltip
              cursor={{ fill: 'rgb(0 0 0 / 0.04)', stroke: 'none', radius: 6 }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const bucket = payload[0].payload as Bucket;
                return (
                  <ChartTooltipCard
                    title={label}
                    rows={series.map((s) => ({ color: s.color, label: s.label, value: bucket[s.key] }))}
                    footer={`Всего ${bucket.total}`}
                  />
                );
              }}
            />
            {series.map((s, i) => (
              <Bar
                key={s.key} dataKey={s.key} stackId="status" fill={s.color} maxBarSize={24}
                stroke={c.surface} strokeWidth={1}
                radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                animationDuration={700}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
