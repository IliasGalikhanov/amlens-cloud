import { useNavigate } from 'react-router';
import { CartesianGrid, Cell, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import type { Policy } from '../../../shared/api/types.ts';
import { formatDateTime } from '../../../shared/lib/format.ts';
import { transactionStatusLabel } from '../../../shared/lib/labels.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import { axisTick, chartColors } from '../../../shared/ui/charts/chartTheme.ts';
import { ChartLegend, ChartTooltipCard } from '../../../shared/ui/charts/ChartTooltip.tsx';
import type { RiskPoint } from './profileStats.ts';

const day = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Almaty', day: 'numeric', month: 'short' });

/** Every operation of the account as a dot: when it happened and what score it got. Click opens it. */
export function RiskTimeline({ points, policy }: { points: RiskPoint[]; policy: Policy }) {
  const c = chartColors();
  const navigate = useNavigate();
  const color = { approved: c.approved, pending: c.review, review: c.review, declined: c.declined };
  const from = points[0]?.at ?? Date.now();
  const to = points.at(-1)?.at ?? Date.now();
  const pad = Math.max((to - from) * 0.04, 3_600_000);

  return (
    <section className="panel chart-card" aria-labelledby="timeline-title">
      <div className="chart-card__head">
        <div>
          <h2 id="timeline-title" className="panel__title">Балл риска по времени</h2>
          <p className="panel__subtitle">каждая точка — операция; нажмите, чтобы открыть</p>
        </div>
        <ChartLegend items={[
          { color: c.approved, label: 'Одобрена' }, { color: c.review, label: 'На проверке' }, { color: c.declined, label: 'Отклонена' },
        ]} />
      </div>
      <div className="chart-card__plot" style={{ height: 240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 10, right: 12, bottom: 0, left: -16 }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <ReferenceArea y1={policy.review_at} y2={policy.decline_at} fill={c.review} fillOpacity={0.06} />
            <ReferenceArea y1={policy.decline_at} y2={policy.max_score} fill={c.declined} fillOpacity={0.06} />
            <ReferenceLine y={policy.review_at} stroke={c.review} strokeOpacity={0.6} label={{ value: 'проверка', position: 'insideBottomLeft', fill: c.axis, fontSize: 11 }} />
            <ReferenceLine y={policy.decline_at} stroke={c.declined} strokeOpacity={0.6} label={{ value: 'отказ', position: 'insideBottomLeft', fill: c.axis, fontSize: 11 }} />
            <XAxis dataKey="at" type="number" domain={[from - pad, to + pad]} tickFormatter={(ms: number) => day.format(ms)}
              tick={axisTick} axisLine={false} tickLine={false} tickCount={6} />
            <YAxis dataKey="score" type="number" domain={[-4, policy.max_score + 4]} ticks={[0, policy.review_at, policy.decline_at, policy.max_score]}
              tick={axisTick} axisLine={false} tickLine={false} width={44} />
            {/* Dots of 10px: big enough to see and to hit with the pointer */}
            <ZAxis range={[100, 100]} />
            <Tooltip
              cursor={false}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const point = payload[0].payload as RiskPoint;
                return (
                  <ChartTooltipCard
                    title={formatMoney(point.amount, point.currency)}
                    rows={[{ color: color[point.status], label: transactionStatusLabel[point.status], value: `балл ${point.score}` }]}
                    footer={formatDateTime(new Date(point.at).toISOString())}
                  />
                );
              }}
            />
            <Scatter data={points} onClick={(data) => { const id = (data as unknown as { payload?: RiskPoint }).payload?.id; if (id) navigate(`/transactions/${id}`); }}
              animationDuration={600} cursor="pointer">
              {points.map((point) => <Cell key={point.id} fill={color[point.status]} stroke={c.surface} strokeWidth={2} />)}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
