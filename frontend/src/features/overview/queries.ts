import { useQuery } from '@tanstack/react-query';
import { scoringApi } from '../../shared/api/scoring.ts';
import { statsApi } from '../../shared/api/stats.ts';
import { windowFor, type Range } from './stats.ts';
import type { Evaluation, Transaction } from '../../shared/api/types.ts';

/** Runs `work` over the items with at most `limit` requests in flight. */
export async function inBatches<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      results.push(await work(item));
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Explanations of the given operations, for "which rules fire". Evaluations never
 * change, so the set is keyed by the operations asked for and kept for the session.
 */
export function useEvaluations(transactions: Transaction[]) {
  const ids = transactions.map((t) => t.id);
  return useQuery({
    queryKey: ['scoring', 'evaluations', ids],
    queryFn: async () => {
      const found = await inBatches(ids, 8, (id) => scoringApi.evaluation(id).catch(() => null));
      return found.filter((evaluation): evaluation is Evaluation => evaluation !== null);
    },
    enabled: ids.length > 0,
    staleTime: Infinity,
  });
}

/**
 * Everything the overview draws, from the statistics endpoints. The window is
 * taken at fetch time, so keys stay stable and a refetch moves it forward.
 */
export function useOverviewStats(range: Range) {
  const day = range === 'day';
  const fresh = { staleTime: 30_000, refetchInterval: 60_000 } as const;
  const summary = useQuery({ queryKey: ['stats', 'summary', range], queryFn: () => statsApi.summary(windowFor(range, Date.now())), ...fresh });
  const activity = useQuery({
    queryKey: ['stats', 'activity', range],
    queryFn: () => statsApi.activity(windowFor(range, Date.now()), day ? 'hour' : 'day'),
    ...fresh,
  });
  // The same stretch just before, for the dashed "previous period" line.
  const previous = useQuery({
    queryKey: ['stats', 'activity', range, 'previous'],
    queryFn: () => {
      const now = windowFor(range, Date.now());
      const length = now.to.getTime() - now.from.getTime();
      return statsApi.activity({ from: new Date(now.from.getTime() - length), to: now.from }, day ? 'hour' : 'day');
    },
    ...fresh,
  });
  const scores = useQuery({ queryKey: ['stats', 'scores', range], queryFn: () => statsApi.scores(windowFor(range, Date.now())), ...fresh });
  // A weekly rhythm needs several weeks: the heatmap always looks at 30 days.
  const heatmap = useQuery({ queryKey: ['stats', 'heatmap', 'month'], queryFn: () => statsApi.heatmap(windowFor('month', Date.now())), ...fresh });
  const rules = useRuleStats(range);
  return { summary, activity, previous, scores, heatmap, rules };
}

export function useRuleStats(range: Range) {
  return useQuery({
    queryKey: ['stats', 'rules', range],
    queryFn: () => statsApi.ruleStats(windowFor(range, Date.now())),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
