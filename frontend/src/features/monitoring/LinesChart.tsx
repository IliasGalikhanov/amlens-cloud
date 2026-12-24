import { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import type { MetricLine, Monitoring, ServiceLoad } from '../../shared/api/monitoring.ts';
import { axisTicks, chartRows, isLonely, serviceTitle } from './monitoring.ts';

const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const moment = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Lines differ by shade and by dashes, not by colour: red is only for the limit. */
const looks: Record<string, { color: string; dash?: string }> = {
  'accounts-service': { color: 'var(--ink)' },
  'transactions-service': { color: 'var(--ink-3)', dash: '7 4' },
  'scoring-service': { color: '#8E8E8E' },
};

/** One measure of every service over the window. A service keeps its line on all charts. */
export function LinesChart({ id, title, subtitle, lines, data, format, floor, now, limit }: {
  id: string;
  title: string;
  subtitle: string;
  lines: MetricLine[];
  data: Monitoring;
  format: (value: number | null) => string;
  /** The axis reaches at least this value, so noise near zero does not look like a storm. */
  floor: number;
  /** The current value of a service, the same number as in the table below. */
  now: (service: ServiceLoad) => number | null;
  /** Where the alert fires; drawn only when the axis reaches it. */
  limit?: number;
}) {
  const c = chartColors();
  const rows = useMemo(() => chartRows(lines, data), [lines, data]);
  const ticks = axisTicks(lines, floor);
  const top = ticks[ticks.length - 1];
  const look = (name: string) => looks[name] ?? { color: 'var(--ink-3)', dash: '2 4' };
  const last = new Map(lines.map((line) => [line.name, rows.findLastIndex((row) => row[line.name] !== null)]));
  const current = (name: string) => {
    const service = data.services.find((s) => s.name === name);
    return service ? now(service) : null;
  };

  return (
    <section className="panel chart-card" aria-labelledby={id}>
      <div className="chart-card__head">
        <div>
          <h2 id={id} className="panel__title">{title}</h2>
          <p className="panel__subtitle">{subtitle}</p>
        </div>
        {lines.length > 0 && (
          <ul className="load-now" aria-label="Сейчас">
            {lines.map((line) => (
              <li key={line.name}>
                <span className="load-now__name"><Key {...look(line.name)} />{serviceTitle(line.name)}</span>
                <span className="load-now__value">{format(current(line.name))}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {lines.length === 0 ? <p className="chart-card__empty muted">За этот период данных нет.</p> : (
        <div className="load-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={c.grid} />
              <XAxis
                dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={axisTick} axisLine={false} tickLine={false}
                tickCount={9} tickFormatter={(t: number) => clock.format(t * 1000)} minTickGap={48} tickMargin={10}
              />
              <YAxis
                tick={axisTick} axisLine={false} tickLine={false} width={64} tickMargin={8} tickFormatter={(v: number) => format(v)}
                domain={[0, top]} ticks={ticks} interval={0}
              />
              {limit !== undefined && limit <= top && (
                <ReferenceLine
                  y={limit} stroke={c.declined} strokeDasharray="4 4"
                  label={{ value: `порог оповещения ${format(limit)}`, position: 'insideBottomRight', fill: c.axis, fontSize: 12, dy: limit === top ? 22 : 0 }}
                />
              )}
              <Tooltip
                cursor={{ stroke: c.axis, strokeWidth: 1 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as (typeof rows)[number];
                  return (
                    <ChartTooltipCard
                      title={moment.format(row.t * 1000)}
                      rows={lines.map((line) => ({ label: serviceTitle(line.name), value: format(row[line.name]) }))}
                    />
                  );
                }}
              />
              {lines.map((line) => (
                <Line
                  key={line.name} type="monotone" dataKey={line.name} stroke={look(line.name).color} strokeWidth={2} strokeDasharray={look(line.name).dash}
                  dot={({ cx, cy, index, key }) => (
                    index === last.get(line.name) || isLonely(rows, index ?? -1, line.name)
                      ? <circle key={key} cx={cx} cy={cy} r={4} fill={look(line.name).color} stroke={c.surface} strokeWidth={2} /> : <g key={key} />
                  )}
                  activeDot={{ r: 5, strokeWidth: 2, stroke: c.surface }} isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function Key({ color, dash }: { color: string; dash?: string }) {
  return <svg className="load-now__key" width="22" height="4" aria-hidden="true"><path d="M0 2H22" stroke={color} strokeWidth="3" strokeDasharray={dash} /></svg>;
}
