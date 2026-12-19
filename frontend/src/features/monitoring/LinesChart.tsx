import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartLegend, ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import type { MetricLine, Monitoring } from '../../shared/api/monitoring.ts';
import { axisTicks, chartRows, isLonely } from './monitoring.ts';

const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const moment = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** One measure of every service over the window. A service keeps its colour on all charts. */
export function LinesChart({ id, title, subtitle, lines, data, colors, format, floor }: {
  id: string;
  title: string;
  subtitle: string;
  lines: MetricLine[];
  data: Monitoring;
  colors: Map<string, string>;
  format: (value: number | null) => string;
  /** The axis reaches at least this value, so noise near zero does not look like a storm. */
  floor: number;
}) {
  const c = chartColors();
  const rows = chartRows(lines, data);
  const ticks = axisTicks(lines, floor);
  const color = (name: string) => colors.get(name) ?? c.axis;

  return (
    <section className="panel chart-card" aria-labelledby={id}>
      <div className="chart-card__head">
        <div>
          <h2 id={id} className="panel__title">{title}</h2>
          <p className="panel__subtitle">{subtitle}</p>
        </div>
      </div>
      {lines.length === 0 ? <p className="chart-card__empty muted">За этот период данных нет.</p> : (
        <div className="monitoring__chart">
          <ChartLegend items={lines.map((line) => ({ color: color(line.name), label: line.name }))} />
          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={c.grid} />
                <XAxis
                  dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={axisTick} axisLine={false} tickLine={false}
                  tickFormatter={(t: number) => clock.format(t * 1000)} minTickGap={40} tickMargin={8}
                />
                <YAxis
                  tick={axisTick} axisLine={false} tickLine={false} width={64} tickFormatter={(v: number) => format(v)}
                  domain={[0, ticks[ticks.length - 1]]} ticks={ticks} interval={0}
                />
                <Tooltip
                  cursor={{ stroke: c.axis, strokeWidth: 1 }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as (typeof rows)[number];
                    return (
                      <ChartTooltipCard
                        title={moment.format(row.t * 1000)}
                        rows={lines.map((line) => ({ color: color(line.name), label: line.name, value: format(row[line.name]) }))}
                      />
                    );
                  }}
                />
                {lines.map((line) => (
                  <Line
                    key={line.name} type="linear" dataKey={line.name} stroke={color(line.name)} strokeWidth={2}
                    dot={({ cx, cy, index, key }) => (
                      isLonely(rows, index ?? -1, line.name) ? <circle key={key} cx={cx} cy={cy} r={3} fill={color(line.name)} /> : <g key={key} />
                    )}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: c.surface }} isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}
