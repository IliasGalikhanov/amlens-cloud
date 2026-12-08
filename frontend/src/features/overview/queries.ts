import { useQuery } from '@tanstack/react-query';
import { scoringApi } from '../../shared/api/scoring.ts';
import type { Evaluation, Transaction } from '../../shared/api/types.ts';

/** Runs `work` over the items with at most `limit` requests in flight. */
async function inBatches<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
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
