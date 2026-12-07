import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { transactionsApi } from '../../shared/api/transactions.ts';
import type { Transaction, TransactionFilter } from '../../shared/api/types.ts';

export const transactionKeys = {
  all: ['transactions'] as const,
  list: (filter: TransactionFilter) => ['transactions', 'list', filter] as const,
  one: (id: string) => ['transactions', 'one', id] as const,
  receipt: (id: string) => ['transactions', 'receipt', id] as const,
};

/** Operations waiting for an analyst. 200 is the backend's page cap. */
export const reviewFilter: TransactionFilter = { status: 'review', limit: 200 };

export function useReviewQueue() {
  return useQuery({
    queryKey: transactionKeys.list(reviewFilter),
    queryFn: ({ signal }) => transactionsApi.list(reviewFilter, signal),
    refetchInterval: 30_000,
  });
}

export function useTransaction(id: string | undefined) {
  return useQuery({
    queryKey: transactionKeys.one(id ?? ''),
    queryFn: () => transactionsApi.get(id!),
    enabled: Boolean(id),
  });
}

export type Decision = { id: string; verdict: 'approve' } | { id: string; verdict: 'decline'; reason: string };

/** Approve or decline; the queue and lists refresh, the card shows the result at once. */
export function useDecide() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (decision: Decision) => decision.verdict === 'approve'
      ? transactionsApi.approve(decision.id)
      : transactionsApi.decline(decision.id, decision.reason),
    onSuccess: (transaction: Transaction) => {
      client.setQueryData(transactionKeys.one(transaction.id), transaction);
      client.setQueryData(transactionKeys.list(reviewFilter), (page: { items: Transaction[] } | undefined) =>
        page && { ...page, items: page.items.filter((item) => item.id !== transaction.id) });
      void client.invalidateQueries({ queryKey: ['transactions', 'list'] });
    },
  });
}
