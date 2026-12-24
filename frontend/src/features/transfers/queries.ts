import { useQuery } from '@tanstack/react-query';
import { accountsApi } from '../../shared/api/accounts.ts';
import { useMemo } from 'react';
import type { Account } from '../../shared/api/types.ts';
import { useAllTransactions } from '../transactions/queries.ts';

export { TRANSACTION_CAP } from '../transactions/queries.ts';

/** There is no graph endpoint: the graph is built from the transfers in the shared transaction list. */
export function useTransfers() {
  const all = useAllTransactions();
  const data = useMemo(
    () => all.data && { transfers: all.data.items.filter((t) => t.kind === 'transfer'), capped: all.data.capped },
    [all.data],
  );
  return { ...all, data };
}

/** No more accounts than this are read. */
export const ACCOUNT_CAP = 5000;

/** Every account by its id. `fresh` reads them again each time the screen opens. */
export function useAccountDirectory({ fresh = false } = {}) {
  return useQuery({
    queryKey: ['accounts', 'directory'],
    queryFn: async () => {
      const directory = new Map<string, Account>();
      for (let offset = 0; offset < ACCOUNT_CAP; offset += 200) {
        const page = await accountsApi.list({ limit: 200, offset });
        for (const account of page.items) directory.set(account.id, account);
        if (page.items.length < 200) break;
      }
      return directory;
    },
    staleTime: 5 * 60_000,
    refetchOnMount: fresh ? 'always' : true,
  });
}
