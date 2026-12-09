import { useMemo, useState } from 'react';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { useAllTransactions } from '../transactions/queries.ts';
import { useAccountDirectory } from '../transfers/queries.ts';
import { buildTransferGraph } from '../transfers/transferGraph.ts';
import { ActivityChart } from './ActivityChart.tsx';
import { ActivityHeatmap } from './ActivityHeatmap.tsx';
import { FunnelCard } from './FunnelCard.tsx';
import { LiveFeed } from './LiveFeed.tsx';
import { OutcomeDonut } from './OutcomeDonut.tsx';
import { RingsCard } from './RingsCard.tsx';
import { RulesChart } from './RulesChart.tsx';
import { ScoreChart } from './ScoreChart.tsx';
import { StatTiles } from './StatTiles.tsx';
import { useOverviewStats } from './queries.ts';
import {
  binsFromScores, bucketsFromActivity, cellsFromHeatmap, compareSeries, funnelFrom, hitsFromRuleStats, kpisFromSummary, outcomesFromSummary, rangeLength, within,
  type Metric, type Range,
} from './stats.ts';
import '../../shared/ui/charts/charts.css';
import './overview.css';

const ranges: { value: Range; label: string }[] = [
  { value: 'day', label: 'Сутки' },
  { value: 'week', label: '7 дней' },
  { value: 'month', label: '30 дней' },
];

const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** The first screen: how the day is going, in numbers and pictures, from the statistics endpoints. */
export function OverviewPage() {
  const [range, setRange] = useState<Range>('day');
  const [metric, setMetric] = useState<Metric>('total');
  const [showPrevious, setShowPrevious] = useState(true);
  const stats = useOverviewStats(range);
  const policy = usePolicy();
  const accounts = useAccountDirectory();
  // Circles of transfers need the transfers themselves, not totals: they still come from the operation list.
  // Also feeds the live list, so it reloads every 15 seconds while the overview is open.
  const all = useAllTransactions(15_000);

  const updatedAt = stats.summary.dataUpdatedAt;
  const kpis = useMemo(() => stats.summary.data && kpisFromSummary(stats.summary.data, updatedAt), [stats.summary.data, updatedAt]);
  const loops = useMemo(() => {
    if (!all.data) return null;
    const now = all.data.loadedAt;
    return buildTransferGraph(within(all.data.items, now - rangeLength[range], now + 1));
  }, [all.data, range]);

  const buckets = useMemo(() => (stats.activity.data ? bucketsFromActivity(stats.activity.data) : []), [stats.activity.data]);
  const previous = useMemo(() => (stats.previous.data ? bucketsFromActivity(stats.previous.data) : undefined), [stats.previous.data]);

  const error = stats.summary.error ?? stats.activity.error ?? stats.scores.error;
  const ready = stats.summary.data && stats.activity.data && stats.scores.data && policy.data;

  return (
    <>
      <PageHeader title="Обзор">
        {updatedAt > 0 && <span className="muted overview__updated">Обновлено в {time.format(updatedAt)}</span>}
        <div className="segmented" role="group" aria-label="Период">
          {ranges.map((item) => (
            <button key={item.value} type="button" className="segmented__item" aria-pressed={range === item.value} onClick={() => setRange(item.value)}>
              {item.label}
            </button>
          ))}
        </div>
      </PageHeader>

      {error && <ErrorNotice error={error} onRetry={() => { void stats.summary.refetch(); void stats.activity.refetch(); void stats.scores.refetch(); }} />}
      {!ready && !error && <Loading label="Считаем показатели…" />}

      {ready && kpis && (
        <div className="overview">
          <StatTiles kpis={kpis} range={range} buckets={buckets} metric={metric} onMetric={setMetric} />
          <div className="overview__grid">
            <ActivityChart
              data={compareSeries(buckets, previous, metric)} metric={metric} range={range}
              showPrevious={showPrevious} onShowPrevious={setShowPrevious}
            />
            {all.data ? <LiveFeed items={all.data.items} accounts={accounts.data} loadedAt={all.data.loadedAt} waiting={kpis.waiting} /> : <section className="panel chart-card"><Loading /></section>}
            <FunnelCard steps={funnelFrom(stats.summary.data!, binsFromScores(stats.scores.data!), policy.data!.review_at)} />
            <OutcomeDonut totals={outcomesFromSummary(stats.summary.data!)} />
            <ScoreChart bins={binsFromScores(stats.scores.data!)} policy={policy.data!} />
            <RulesChart
              rules={stats.rules.data ? hitsFromRuleStats(stats.rules.data).filter((r) => r.hits > 0) : []}
              sample={stats.rules.data?.evaluations ?? 0}
              loading={stats.rules.isPending}
            />
            {loops && <RingsCard graph={loops} accounts={accounts.data} />}
            {stats.heatmap.data && <ActivityHeatmap cells={cellsFromHeatmap(stats.heatmap.data)} days={30} />}
          </div>
        </div>
      )}
    </>
  );
}
