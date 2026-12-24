import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { statsApi, type Simulation } from '../../shared/api/stats.ts';
import type { Rule, RuleInput } from '../../shared/api/types.ts';
import { formatShortDateTime, plural } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { ErrorNotice } from '../../shared/ui/Notice.tsx';
import { axisTick, chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { ChartLegend, ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import { changeFor, compareReplays, dailyFlagged, decisionWord, outcomeRows, verdict } from './backtest.ts';
import '../../shared/ui/charts/charts.css';
import './backtest.css';

/** Bars of the rules as they are now, beside the black ones with the change. */
const before = '#B5B5B5';

const periods = [7, 14, 30] as const;
const dayLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

interface Props {
  rule: Rule | null;
  /** The form as a request body, or null while it has errors. */
  input: RuleInput | null;
}

/**
 * Replays past operations with the rule as it is in the form, nothing saved:
 * how many would go to review or be declined before and after the change.
 */
export default function RuleBacktest({ rule, input }: Props) {
  const [days, setDays] = useState<(typeof periods)[number]>(14);
  const run = useMutation({
    // Two replays of the same window: as things are, and with the change. Comparing them shows the change alone.
    mutationFn: async () => {
      const to = new Date();
      const from = new Date(to.getTime() - days * 86_400_000);
      const window = { from: from.toISOString(), to: to.toISOString(), sample: 100 };
      const [baseline, candidate] = await Promise.all([
        statsApi.simulate({ ...window, changes: [] }),
        statsApi.simulate({ ...window, changes: [changeFor(rule, input!)] }),
      ]);
      return compareReplays(baseline, candidate);
    },
  });

  return (
    <section className="backtest" aria-labelledby="backtest-title">
      <div className="backtest__body">
        <div className="backtest__head">
          <div>
            <h2 id="backtest-title" className="backtest__title">Проверить на истории</h2>
            <p className="muted backtest__meta">Прогоним прошлые операции через правило как в форме, ничего не сохраняя.</p>
          </div>
          <div className="backtest__controls">
            <div className="segmented" role="group" aria-label="Период">
              {periods.map((d) => (
                <button key={d} type="button" className="segmented__item" aria-pressed={days === d} onClick={() => setDays(d)}>{d} дней</button>
              ))}
            </div>
            <button type="button" className="button button--primary" disabled={!input || run.isPending} onClick={() => run.mutate()}>
              {run.isPending ? 'Считаем…' : 'Проверить'}
            </button>
          </div>
        </div>
        {!input && <p className="field__hint">Исправьте ошибки в форме, чтобы проверить правило.</p>}
        {run.isError && <ErrorNotice error={run.error} />}
        {run.data ? <Result sim={run.data} days={days} /> : !run.isPending && (
          <div className="backtest__empty">
            <strong>Сколько операций ушло бы на проверку с этим правилом?</strong>
            Измените условия или балл слева и нажмите «Проверить»: увидите одобрение, проверку и отказ «было → стало»,
            нагрузку по дням и операции, у которых поменялось бы решение.
          </div>
        )}
      </div>
    </section>
  );
}

function Result({ sim, days }: { sim: Simulation & { drift: number }; days: number }) {
  const c = chartColors();
  const rows = outcomeRows(sim);
  const daily = dailyFlagged(sim).map((d) => ({ ...d, label: dayLabel.format(Date.parse(d.date)) }));
  return (
    <div className="backtest__result">
      <p className="backtest__verdict">{verdict(sim)}</p>
      <p className="muted backtest__meta">
        Прогнали {sim.evaluations.toLocaleString('ru-RU')} {plural(sim.evaluations, ['оценку', 'оценки', 'оценок'])} за {days} дней.
      </p>

      <div className="backtest__rows">
        {rows.map((row) => (
          <div key={row.decision} className={`backtest__row backtest__row--${row.decision}`}>
            <span className="backtest__label">{decisionWord[row.decision][0].toUpperCase() + decisionWord[row.decision].slice(1)}</span>
            <span className="backtest__numbers"><span className="muted">{row.before}</span><span aria-hidden="true">→</span><strong>{row.after}</strong></span>
            <span className={`backtest__delta ${row.delta > 0 ? 'is-up' : row.delta < 0 ? 'is-down' : ''}`}>
              {row.delta === 0 ? 'без изменений' : `${row.delta > 0 ? '+' : '−'}${Math.abs(row.delta)}`}
            </span>
          </div>
        ))}
      </div>

      {sim.drift > 0 && (
        <p className="backtest__drift">
          {sim.drift} {plural(sim.drift, ['операция', 'операции', 'операций'])} и без правки {plural(sim.drift, ['получила', 'получили', 'получили'])} бы
          сейчас другое решение, чем при оценке: с тех пор менялись правила или история переводов. Поэтому сравниваем прогон
          «как сейчас» с прогоном «с изменением», а не с решениями тех дней.
        </p>
      )}

      {sim.transitions.length > 0 && (
        <ul className="backtest__moves" aria-label="Как поменялись решения">
          {sim.transitions.map((t) => (
            <li key={`${t.from}-${t.to}`}>{decisionWord[t.from]} → {decisionWord[t.to]}: <strong>{t.count}</strong></li>
          ))}
        </ul>
      )}

      {daily.length > 1 && (
        <div className="backtest__chart">
          <div className="chart-card__head">
            <p className="backtest__chart-title">На проверку или в отказ, по дням</p>
            <ChartLegend items={[{ color: before, label: 'Сейчас' }, { color: c.accent, label: 'С изменением' }]} />
          </div>
          <div style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={daily} margin={{ top: 8, right: 4, bottom: 0, left: -16 }} barGap={2} barCategoryGap="24%">
                <CartesianGrid vertical={false} stroke={c.grid} />
                <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
                <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} width={40} />
                <Tooltip cursor={{ fill: 'rgb(0 0 0 / 0.04)', stroke: 'none' }} content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as { before: number; after: number };
                  return <ChartTooltipCard title={label} rows={[{ color: before, label: 'Сейчас', value: d.before }, { color: c.accent, label: 'С изменением', value: d.after }]} />;
                }} />
                <Bar dataKey="before" fill={before} maxBarSize={14} />
                <Bar dataKey="after" fill={c.accent} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {sim.changed.length > 0 && (
        <div className="backtest__changed">
          <p className="backtest__chart-title">Операции, у которых решение поменялось бы из-за правки</p>
          <ul>
            {sim.changed.map((op) => (
              <li key={op.transaction_id}>
                <Link to={`/transactions/${op.transaction_id}`}>{formatMoney(op.amount.amount, op.amount.currency)}</Link>
                <span className="muted">{formatShortDateTime(op.occurred_at)}</span>
                <span>балл с изменением <strong>{op.score_after}</strong></span>
                <span className={`backtest__pill backtest__pill--${op.decision_after}`}>{decisionWord[op.decision_after]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sim.incomplete.count > 0 && (
        <p className="notice notice--error backtest__incomplete">
          У {sim.incomplete.count} {plural(sim.incomplete.count, ['операции', 'операций', 'операций'])} не сохранилось название продавца:
          для них правило по ключевым словам считалось несработавшим, и результат для них неточный.
        </p>
      )}
    </div>
  );
}
