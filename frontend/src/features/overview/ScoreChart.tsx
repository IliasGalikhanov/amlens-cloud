import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Policy } from '../../shared/api/types.ts';
import { zoneFor } from '../../shared/lib/risk.ts';
import { axisTick, chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartLegend, ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import type { ScoreBin } from './stats.ts';

/** How scores are spread, with the review and decline thresholds drawn across. */
export function ScoreChart({ bins, policy }: { bins: ScoreBin[]; policy: Policy }) {
  const c = chartColors();
  const zoneColor = { approve: c.approved, review: c.review, decline: c.declined };
  const zoneText = { approve: 'одобряется', review: 'на проверку', decline: 'отклоняется' };

  return (
    <section className="panel chart-card" aria-labelledby="score-title">
      <div className="chart-card__head">
        <div>
          <h2 id="score-title" className="panel__title">Баллы риска</h2>
          <p className="panel__subtitle">сколько операций получили каждый балл</p>
        </div>
        <ChartLegend items={[
          { color: c.approved, label: `до ${policy.review_at}` },
          { color: c.review, label: `${policy.review_at}–${policy.decline_at - 1}` },
          { color: c.declined, label: `от ${policy.decline_at}` },
        ]} />
      </div>
      <div className="chart-card__plot" style={{ height: 240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bins} margin={{ top: 18, right: 4, bottom: 0, left: -12 }} barCategoryGap="12%">
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} width={44} scale="sqrt" />
            <Tooltip
              cursor={{ fill: 'var(--chart-hover)', stroke: 'none', radius: 6 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const bin = payload[0].payload as ScoreBin;
                const zone = zoneFor(bin.from, policy);
                return (
                  <ChartTooltipCard
                    title={`Балл ${bin.from}–${bin.to}`}
                    rows={[{ color: zoneColor[zone], label: 'Операций', value: bin.count }]}
                    footer={`При таком балле операция ${zoneText[zone]}`}
                  />
                );
              }}
            />
            <ReferenceLine x={String(policy.review_at)} position="start" stroke={c.ink} strokeOpacity={0.5} label={{ value: 'проверка', position: 'top', fill: c.axis, fontSize: 11 }} />
            <ReferenceLine x={String(policy.decline_at)} position="start" stroke={c.ink} strokeOpacity={0.5} label={{ value: 'отказ', position: 'top', fill: c.axis, fontSize: 11 }} />
            <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={700}>
              {bins.map((bin) => <Cell key={bin.label} fill={zoneColor[zoneFor(bin.from, policy)]} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="chart-card__note">Шкала по вертикали сжата: иначе столбик нулевых баллов заслонил бы остальные.</p>
    </section>
  );
}
