import { Link } from 'react-router';
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { plural } from '../../shared/lib/format.ts';
import { ruleKindLabel } from '../../shared/lib/labels.ts';
import type { RuleKind } from '../../shared/api/types.ts';
import { Loading } from '../../shared/ui/Notice.tsx';
import { axisTick, chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import type { RuleHits } from './stats.ts';

/** Which rules fire most: one series, so no legend; the title names it. */
export function RulesChart({ rules, sample, loading }: { rules: RuleHits[]; sample: number; loading: boolean }) {
  const c = chartColors();
  const top = rules.slice(0, 6);
  return (
    <section className="panel chart-card chart-card--wide" aria-labelledby="rules-title">
      <div className="chart-card__head">
        <div>
          <h2 id="rules-title" className="panel__title">Какие правила срабатывают</h2>
          <p className="panel__subtitle">из {sample.toLocaleString('ru-RU')} {plural(sample, ['оценки', 'оценок', 'оценок'])} скоринга за период</p>
        </div>
        <Link to="/rules" className="chart-card__link">Правила</Link>
      </div>
      {loading ? <Loading label="Загружаем объяснения скоринга…" /> : top.length === 0 ? (
        <p className="muted chart-card__empty">Правила пока не срабатывали.</p>
      ) : (
        <div className="chart-card__plot" style={{ minHeight: Math.max(140, top.length * 42) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={top} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 0 }} barCategoryGap="28%">
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="name" tick={{ ...axisTick, fill: c.ink, fontSize: 13 }} axisLine={false} tickLine={false} width={170} />
              <Tooltip
                cursor={{ fill: 'var(--chart-hover)', stroke: 'none', radius: 6 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const rule = payload[0].payload as RuleHits;
                  return (
                    <ChartTooltipCard
                      title={rule.name}
                      rows={[{ color: c.accent, label: 'Срабатываний', value: rule.hits }, { label: 'Добавило баллов', value: rule.points }]}
                      footer={ruleKindLabel[rule.kind as RuleKind] ?? rule.kind}
                    />
                  );
                }}
              />
              <Bar dataKey="hits" fill={c.accent} radius={[0, 4, 4, 0]} maxBarSize={20} animationDuration={700}>
                <LabelList dataKey="hits" position="right" fill={c.ink} fontSize={13} fontWeight={600} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
