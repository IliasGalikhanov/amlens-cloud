import { useMemo, useState } from 'react';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { TRANSACTION_CAP, useAllTransactions } from '../transactions/queries.ts';
import { useAccountDirectory } from '../transfers/queries.ts';
import { buildTransferGraph } from '../transfers/transferGraph.ts';
import { ActivityChart } from './ActivityChart.tsx';
import { ActivityHeatmap } from './ActivityHeatmap.tsx';
import { OutcomeDonut } from './OutcomeDonut.tsx';
import { RingsCard } from './RingsCard.tsx';
import { RulesChart } from './RulesChart.tsx';
import { ScoreChart } from './ScoreChart.tsx';
import { StatTiles } from './StatTiles.tsx';
import { useEvaluations } from './queries.ts';
import { activity, heatmap, kpis, outcomes, rangeLength, ruleHits, scoreHistogram, scoredWithHits, sparkline, within, type Range } from './stats.ts';
import '../../shared/ui/charts/charts.css';
import './overview.css';

const ranges: { value: Range; label: string }[] = [
  { value: 'day', label: 'Сутки' },
  { value: 'week', label: '7 дней' },
  { value: 'month', label: '30 дней' },
];

const RULE_SAMPLE = 150;
const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** The first screen: how the day is going, in numbers and pictures. */
export function OverviewPage() {
  const [range, setRange] = useState<Range>('day');
  const all = useAllTransactions();
  const policy = usePolicy();
  const accounts = useAccountDirectory();

  const view = useMemo(() => {
    if (!all.data) return null;
    const now = all.data.loadedAt;
    const items = all.data.items;
    const inRange = within(items, now - rangeLength[range], now + 1);
    return {
      kpis: kpis(items, range, now),
      activity: activity(items, range, now),
      scores: scoreHistogram(inRange),
      outcomes: outcomes(inRange),
      spark: sparkline(items, now),
      explained: scoredWithHits(inRange, RULE_SAMPLE),
      rings: buildTransferGraph(inRange).rings,
      // A rhythm needs several weeks; the heatmap always looks at the last 30 days.
      heat: heatmap(within(items, now - rangeLength.month, now + 1)),
    };
  }, [all.data, range]);

  const evaluations = useEvaluations(view?.explained ?? []);
  const rules = useMemo(() => ruleHits(evaluations.data ?? []), [evaluations.data]);

  return (
    <>
      <PageHeader title="Обзор">
        {all.data && <span className="muted overview__updated">Обновлено в {time.format(all.data.loadedAt)}</span>}
        <div className="segmented" role="group" aria-label="Период">
          {ranges.map((item) => (
            <button key={item.value} type="button" className="segmented__item" aria-pressed={range === item.value} onClick={() => setRange(item.value)}>
              {item.label}
            </button>
          ))}
        </div>
      </PageHeader>

      {all.isError && <ErrorNotice error={all.error} onRetry={() => void all.refetch()} />}
      {(all.isPending || policy.isPending) && <Loading label="Считаем показатели…" />}

      {view && policy.data && (
        <div className="overview">
          <StatTiles kpis={view.kpis} range={range} spark={view.spark} />
          <div className="overview__grid">
            <ActivityChart data={view.activity} range={range} />
            <OutcomeDonut totals={view.outcomes} />
            <ScoreChart bins={view.scores} policy={policy.data} />
            <RulesChart rules={rules} sample={view.explained.length} loading={evaluations.isPending && view.explained.length > 0} />
            <RingsCard rings={view.rings} accounts={accounts.data} />
            <ActivityHeatmap cells={view.heat} days={30} />
          </div>
          {all.data?.capped && (
            <p className="muted overview__note">Показатели посчитаны по последним {TRANSACTION_CAP} операциям.</p>
          )}
        </div>
      )}
    </>
  );
}
