import { queryOptions, useQuery } from '@tanstack/react-query';
import { scoringApi } from '../../shared/api/scoring.ts';
import { isApiError } from '../../shared/lib/errors.ts';

export const scoringKeys = {
  policy: ['scoring', 'policy'] as const,
  rules: ['scoring', 'rules'] as const,
  evaluation: (transactionId: string) => ['scoring', 'evaluation', transactionId] as const,
};

/** Thresholds rarely change; one read per session is enough. */
export function usePolicy() {
  return useQuery({ queryKey: scoringKeys.policy, queryFn: scoringApi.policy, staleTime: Infinity });
}

/** An evaluation never changes once stored. null: scoring never saw this transaction. */
export const evaluationQuery = (transactionId: string | undefined) =>
  queryOptions({
    queryKey: scoringKeys.evaluation(transactionId ?? ''),
    queryFn: () => scoringApi.evaluation(transactionId!).catch((error: unknown) => {
      if (isApiError(error, 'evaluation_not_found')) return null;
      throw error;
    }),
    enabled: Boolean(transactionId),
    staleTime: Infinity,
  });

export const useEvaluation = (transactionId: string | undefined) => useQuery(evaluationQuery(transactionId));
