import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accountsApi } from '../../shared/api/accounts.ts';
import type { Account, AccountFilter } from '../../shared/api/types.ts';

export const accountKeys = {
  all: ['accounts'] as const,
  list: (filter: AccountFilter) => ['accounts', 'list', filter] as const,
  one: (id: string) => ['accounts', 'one', id] as const,
};

export function useAccounts(filter: AccountFilter) {
  return useQuery({
    queryKey: accountKeys.list(filter),
    queryFn: ({ signal }) => accountsApi.list(filter, signal),
    placeholderData: keepPreviousData,
  });
}

export function useAccount(id: string | undefined) {
  return useQuery({
    queryKey: accountKeys.one(id ?? ''),
    queryFn: () => accountsApi.get(id!),
    enabled: Boolean(id),
  });
}

/** Every change returns the new account: put it in the cache, refresh lists. */
function useAccountChange<Args>(change: (args: Args) => Promise<Account>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (account) => {
      client.setQueryData(accountKeys.one(account.id), account);
      void client.invalidateQueries({ queryKey: ['accounts', 'list'] });
    },
  });
}

export const useBlockAccount = () =>
  useAccountChange(({ id, reason }: { id: string; reason: string }) => accountsApi.block(id, reason));
export const useUnblockAccount = () => useAccountChange((id: string) => accountsApi.unblock(id));
export const useCloseAccount = () => useAccountChange((id: string) => accountsApi.close(id));
export const useSetDailyLimit = () =>
  useAccountChange(({ id, amount }: { id: string; amount: string }) => accountsApi.setDailyLimit(id, amount));
