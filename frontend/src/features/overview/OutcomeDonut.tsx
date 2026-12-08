import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { plural } from '../../shared/lib/format.ts';
import { chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';

/** Part of a whole, three parts: a ring with the total in the middle and the split listed beside it. */
export function OutcomeDonut({ totals }: { totals: { approved: number; review: number; declined: number } }) {
  const c = chartColors();
  const all = totals.approved + totals.review + totals.declined;
  const parts = [
    { key: 'approved', label: 'Одобрены', value: totals.approved, color: c.approved },
    { key: 'review', label: 'На проверке', value: totals.review, color: c.review },
    { key: 'declined', label: 'Отклонены', value: totals.declined, color: c.declined },
  ];
  const percent = (value: number) => (all ? `${Math.round((value / all) * 100)} %` : '0 %');

  return (
    <section className="panel chart-card" aria-labelledby="outcome-title">
      <div className="chart-card__head">
        <div>
          <h2 id="outcome-title" className="panel__title">Чем закончились</h2>
          <p className="panel__subtitle">решения по операциям за период</p>
        </div>
      </div>
      <div className="donut">
        <div className="donut__plot">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={parts} dataKey="value" nameKey="label" innerRadius="70%" outerRadius="100%"
                startAngle={90} endAngle={-270} paddingAngle={all ? 1.5 : 0} cornerRadius={4}
                stroke="none" animationDuration={700}
              >
                {parts.map((part) => <Cell key={part.key} fill={part.color} />)}
              </Pie>
              <Tooltip content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const part = payload[0].payload as (typeof parts)[number];
                return <ChartTooltipCard title={part.label} rows={[{ color: part.color, label: 'Операций', value: `${part.value} (${percent(part.value)})` }]} />;
              }} />
            </PieChart>
          </ResponsiveContainer>
          <div className="donut__center" aria-hidden="true">
            <span className="donut__total">{all.toLocaleString('ru-RU')}</span>
            <span className="donut__caption">{plural(all, ['операция', 'операции', 'операций'])}</span>
          </div>
        </div>
        <ul className="donut__list">
          {parts.map((part) => (
            <li key={part.key}>
              <span className="chart-key" style={{ background: part.color }} />
              <span>{part.label}</span>
              <strong>{percent(part.value)}</strong>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
