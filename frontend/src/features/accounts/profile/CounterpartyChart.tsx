import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Account } from '../../../shared/api/types.ts';
import { shortId } from '../../../shared/lib/format.ts';
import { axisTick, chartColors, compactNumber } from '../../../shared/ui/charts/chartTheme.ts';
import { ChartLegend, ChartTooltipCard } from '../../../shared/ui/charts/ChartTooltip.tsx';
import type { Counterparty } from './profileStats.ts';

/**
 * Money out to the left, money in to the right, one row per counterparty, on one shared scale.
 * A pair that both sends and receives a lot is what a loop looks like from one account.
 */
export function CounterpartyChart({ items, accounts, currency }: { items: Counterparty[]; accounts: Map<string, Account> | undefined; currency: string }) {
  // Both directions are neutral here: red is kept for risk.
  const c = { ...chartColors(), received: 'var(--line-strong)' };
  const name = (id: string) => accounts?.get(id)?.holder_name ?? shortId(id);
  const data = items.map((item) => ({ ...item, name: name(item.id), out: -item.sent, in: item.received }));
  const extent = Math.max(1, ...items.map((item) => Math.max(item.sent, item.received)));
  const money = (value: number) => `${Math.round(value).toLocaleString('ru-RU')} ${currency === 'KZT' ? '₸' : currency}`;

  return (
    <section className="panel chart-card" aria-labelledby="partners-title">
      <div className="chart-card__head">
        <div>
          <h2 id="partners-title" className="panel__title">С кем обменивается деньгами</h2>
          <p className="panel__subtitle">переводы этого счёта и на этот счёт</p>
        </div>
        <ChartLegend items={[{ color: c.accent, label: 'Отправил' }, { color: c.received, label: 'Получил' }]} />
      </div>
      {items.length === 0 ? <p className="muted chart-card__empty">Переводов с другими счетами не было.</p> : (
        <div className="chart-card__plot" style={{ height: Math.max(150, items.length * 44 + 30) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" stackOffset="sign" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barCategoryGap="30%">
              <CartesianGrid horizontal={false} stroke={c.grid} />
              <XAxis type="number" domain={[-extent, extent]} tickFormatter={(v: number) => compactNumber(Math.abs(v))} tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={150} tick={{ ...axisTick, fill: c.ink, fontSize: 13 }} axisLine={false} tickLine={false} />
              <ReferenceLine x={0} stroke={c.axis} strokeOpacity={0.4} />
              <Tooltip
                cursor={{ fill: 'rgb(0 0 0 / 0.04)', stroke: 'none' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as Counterparty & { name: string };
                  return (
                    <ChartTooltipCard title={row.name} rows={[
                      { color: c.accent, label: `Отправил (${row.sentCount})`, value: money(row.sent) },
                      { color: c.received, label: `Получил (${row.receivedCount})`, value: money(row.received) },
                    ]} />
                  );
                }}
              />
              <Bar dataKey="out" stackId="flow" fill={c.accent} maxBarSize={18} animationDuration={600} />
              <Bar dataKey="in" stackId="flow" fill={c.received} maxBarSize={18} animationDuration={600} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
