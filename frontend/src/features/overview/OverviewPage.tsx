import { lazy, useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { shortId } from '../../shared/lib/format.ts';
import { hasWebGL } from '../../shared/lib/webgl.ts';
import { Amount } from '../../shared/ui/Amount.tsx';
import { LazyView } from '../../shared/ui/LazyView.tsx';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { useAllTransactions } from '../transactions/queries.ts';
import { useAccountDirectory } from '../transfers/queries.ts';
import { buildTransferGraph } from '../transfers/transferGraph.ts';
import { ActivityChart } from './ActivityChart.tsx';
import { ActivityHeatmap } from './ActivityHeatmap.tsx';
import { FunnelCard } from './FunnelCard.tsx';
import { RulesChart } from './RulesChart.tsx';
import { ScoreChart } from './ScoreChart.tsx';
import { PickPanel } from './network/PickPanel.tsx';
import { buildNetwork, type NetPick } from './network/networkScene.ts';
import { useOverviewStats } from './queries.ts';
import {
  binsFromScores, bucketsFromActivity, cellsFromHeatmap, compareSeries, funnelFrom, hitsFromRuleStats, kpisFromSummary, outcomesFromSummary, rangeLength, within,
  type Metric, type Range,
} from './stats.ts';
import { useNightTheme } from './useNightTheme.ts';
import '../../shared/ui/charts/charts.css';
import './overview.css';
import './night.css';
import './network/network.css';

// three.js is large: the figures are on screen before it arrives.
const NetworkStage = lazy(async () => ({ default: (await import('./network/NetworkStage.tsx')).NetworkStage }));

const ranges: { value: Range; label: string; caption: string }[] = [
  { value: 'day', label: 'Сутки', caption: 'за сутки' },
  { value: 'week', label: '7 дней', caption: 'за 7 дней' },
  { value: 'month', label: '30 дней', caption: 'за 30 дней' },
];

const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

/** The first screen: the bank's accounts and operations as a living 3D network, with the figures over it and the charts below. */
export function OverviewPage() {
  useNightTheme();
  const [range, setRange] = useState<Range>('month');
  const [metric, setMetric] = useState<Metric>('total');
  const [showPrevious, setShowPrevious] = useState(true);
  const [pick, setPick] = useState<NetPick>(null);
  const stats = useOverviewStats(range);
  const policy = usePolicy();
  const accounts = useAccountDirectory();
  // The network needs the operations themselves, not totals. Reloaded every 15 seconds, so new ones appear in it by themselves.
  const all = useAllTransactions(15_000);

  const directory = accounts.data;
  const name = useCallback((id: string) => {
    const [first, last] = (directory?.get(id)?.holder_name ?? shortId(id)).split(' ');
    return last ? `${first} ${last[0]}.` : first;
  }, [directory]);

  const network = useMemo(() => {
    if (!all.data) return null;
    const now = all.data.loadedAt;
    const items = within(all.data.items, now - rangeLength[range], now + 1);
    const graph = buildTransferGraph(items);
    return { graph, scene: buildNetwork(items, graph, name), operations: new Map(items.map((t) => [t.id, t])) };
  }, [all.data, range, name]);

  const updatedAt = stats.summary.dataUpdatedAt;
  const kpis = useMemo(() => stats.summary.data && kpisFromSummary(stats.summary.data, updatedAt), [stats.summary.data, updatedAt]);
  const outcomes = stats.summary.data && outcomesFromSummary(stats.summary.data);
  const buckets = useMemo(() => (stats.activity.data ? bucketsFromActivity(stats.activity.data) : []), [stats.activity.data]);
  const previous = useMemo(() => (stats.previous.data ? bucketsFromActivity(stats.previous.data) : undefined), [stats.previous.data]);

  const error = stats.summary.error ?? stats.activity.error ?? stats.scores.error ?? policy.error ?? all.error;
  const retry = () => { for (const query of [stats.summary, stats.activity, stats.scores, policy, all]) if (query.error) void query.refetch(); };
  const choose = (next: Range) => { setRange(next); setPick(null); };
  const caption = ranges.find((r) => r.value === range)!.caption;
  const empty = network !== null && network.scene.operations.length === 0;

  return (
    <>
      <h1 className="visually-hidden">Обзор</h1>
      <section className="network" aria-label="Сеть счетов и операций">
        {!network && !all.error && <div className="network__loading"><Loading label="Собираем сеть…" /></div>}
        {network && empty && (
          <div className="network__empty">
            <p>Операций {caption} не было.</p>
            {range !== 'month' && <button type="button" className="button button--primary" onClick={() => choose('month')}>Показать 30 дней</button>}
          </div>
        )}
        {network && !empty && (hasWebGL() ? (
          <LazyView label="Загружаем 3D…" failed="Не удалось загрузить 3D. Обновите страницу.">
            <NetworkStage scene={network.scene} graph={network.graph} operations={network.operations} pick={pick} onPick={setPick} />
          </LazyView>
        ) : <div className="network__failed"><p>Этот браузер не показывает 3D. Схема переводов в 2D есть на <Link to="/transfers">отдельной странице</Link>.</p></div>)}

        <div className="network__over">
          <div className="network__figures">
            {kpis && outcomes ? (
              <>
                <p className="network__caption">Под риском {caption}</p>
                <p className="network__main"><Amount amount={kpis.atRisk} currency="KZT" /></p>
                <dl className="network__numbers">
                  <div><dt>Операций</dt><dd>{kpis.total.toLocaleString('ru-RU')}</dd></div>
                  <div className="is-declined"><dt>Отклонено</dt><dd>{outcomes.declined.toLocaleString('ru-RU')} <small>{percent.format(kpis.declinedShare * 100)} %</small></dd></div>
                  <div className="is-review"><dt>Ждут проверки</dt><dd><Link to="/queue">{kpis.waiting.toLocaleString('ru-RU')}</Link></dd></div>
                </dl>
              </>
            ) : !error && <Loading label="Считаем показатели…" />}
          </div>

          {network && all.data && (
            <PickPanel
              pick={pick} onPick={setPick} graph={network.graph} operations={network.operations}
              all={all.data.items} loadedAt={all.data.loadedAt} accounts={directory} name={name}
            />
          )}

          <div className="network__foot">
            <div className="network__groups">
              <div className="network__groups" role="group" aria-label="Период">
                {ranges.map((item) => <button key={item.value} type="button" aria-pressed={range === item.value} onClick={() => choose(item.value)}>{item.label}</button>)}
              </div>
              {network && network.graph.groups.length > 0 && (
                <div className="network__groups network__groups--loops" role="group" aria-label="Круговые схемы">
                  {network.graph.groups.slice(0, 4).map((group) => {
                    const on = pick?.type === 'group' && pick.index === group.index;
                    return (
                      <button key={group.index} type="button" aria-pressed={on} onClick={() => setPick(on ? null : { type: 'group', index: group.index })}>
                        <i className={`is-${group.worst}`} aria-hidden="true" />Круговая схема {group.index}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <p className="network__legend">
              <span>Шар — счёт, точка — операция, дуга — перевод</span>
              <span>Чем дальше точка от счёта, тем выше балл риска</span>
              <span>Тяните мышью, Ctrl + колесо меняет масштаб</span>
            </p>
          </div>
        </div>
      </section>

      {error && <ErrorNotice error={error} onRetry={retry} />}

      <div className="overview">
        <div className="overview__grid">
          {stats.activity.data && (
            <ActivityChart
              data={compareSeries(buckets, previous, metric)} metric={metric} onMetric={setMetric} range={range}
              showPrevious={showPrevious} onShowPrevious={setShowPrevious}
            />
          )}
          {stats.summary.data && stats.scores.data && policy.data && (
            <>
              <FunnelCard steps={funnelFrom(stats.summary.data, binsFromScores(stats.scores.data), policy.data.review_at)} />
              <ScoreChart bins={binsFromScores(stats.scores.data)} policy={policy.data} />
            </>
          )}
          <RulesChart
            rules={stats.rules.data ? hitsFromRuleStats(stats.rules.data).filter((r) => r.hits > 0) : []}
            sample={stats.rules.data?.evaluations ?? 0}
            loading={stats.rules.isPending}
          />
          {stats.heatmap.data && <ActivityHeatmap cells={cellsFromHeatmap(stats.heatmap.data)} days={30} />}
        </div>
      </div>
    </>
  );
}
