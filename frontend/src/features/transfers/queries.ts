import { useQuery } from '@tanstack/react-query';
import { accountsApi } from '../../shared/api/accounts.ts';
import { listAllTransactions } from '../../shared/api/transactions.ts';
import type { Account } from '../../shared/api/types.ts';

/**
 * There is no graph endpoint: the graph is built here from the transaction list
 * (the backend has no kind filter, so all operations are read and transfers kept).
 * Capped at 2000 operations, like scoring's own neighbourhood limit.
 */
export const TRANSACTION_CAP = 2000;

export function useTransfers() {
  return useQuery({
    queryKey: ['transactions', 'all-transfers'],
    queryFn: async () => {
      const all = await listAllTransactions({}, TRANSACTION_CAP);
      return { transfers: all.filter((t) => t.kind === 'transfer'), capped: all.length >= TRANSACTION_CAP };
    },
    staleTime: 60_000,
  });
}

/** Names for the nodes. */
export function useAccountDirectory() {
  return useQuery({
    queryKey: ['accounts', 'directory'],
    queryFn: async () => {
      const directory = new Map<string, Account>();
      for (let offset = 0; offset < 5000; offset += 200) {
        const page = await accountsApi.list({ limit: 200, offset });
        for (const account of page.items) directory.set(account.id, account);
        if (page.items.length < 200) break;
      }
      return directory;
    },
    staleTime: 5 * 60_000,
  });
}
