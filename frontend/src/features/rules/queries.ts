import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { scoringApi } from '../../shared/api/scoring.ts';
import type { Evaluation, Rule, RuleInput } from '../../shared/api/types.ts';
import { inBatches } from '../overview/queries.ts';
import { evaluationQuery, scoringKeys } from '../scoring/queries.ts';

export function useRules() {
  return useQuery({ queryKey: scoringKeys.rules, queryFn: async () => (await scoringApi.rules()).items });
}

export function useRule(id: string | undefined) {
  const client = useQueryClient();
  return useQuery({
    queryKey: [...scoringKeys.rules, id],
    queryFn: () => scoringApi.rule(id!),
    enabled: Boolean(id),
    // Opened from the list: show what we have while the fresh copy loads.
    initialData: () => client.getQueryData<Rule[]>(scoringKeys.rules)?.find((rule) => rule.id === id),
  });
}

/** Create when there is no id, otherwise replace the rule (PUT is a full replacement). */
export function useSaveRule() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: RuleInput }) =>
      id ? scoringApi.updateRule(id, input) : scoringApi.createRule(input),
    onSuccess: (rule) => {
      client.setQueryData([...scoringKeys.rules, rule.id], rule);
      client.setQueryData<Rule[]>(scoringKeys.rules, (rules) => rules && (
        rules.some((item) => item.id === rule.id) ? rules.map((item) => (item.id === rule.id ? rule : item)) : [...rules, rule]
      ));
      void client.invalidateQueries({ queryKey: scoringKeys.rules });
    },
  });
}

export const ruleToInput = (rule: Rule): RuleInput =>
  ({ name: rule.name, kind: rule.kind, params: rule.params, score: rule.score, enabled: rule.enabled });

/** Why each of these operations got its score. Known explanations are not asked for again, so a new operation costs one request. */
export function useExplanations(ids: string[] | undefined) {
  const client = useQueryClient();
  return useQuery({
    queryKey: ['scoring', 'explanations', ids],
    queryFn: async () => {
      // One that failed to load is left out: the picture is worth showing without it.
      const found = await inBatches(ids!, 8, (id) => client.fetchQuery(evaluationQuery(id)).catch(() => null));
      return found.filter((evaluation): evaluation is Evaluation => evaluation !== null);
    },
    enabled: Boolean(ids),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
}
