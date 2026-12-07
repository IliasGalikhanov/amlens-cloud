import { http } from './http.ts';
import type { Evaluation, Policy, Rule, RuleInput } from './types.ts';

// scoring-service: rules, thresholds and explanations of decisions.

export const scoringApi = {
  rules: () => http.get<{ items: Rule[] }>('/api/v1/rules'),
  rule: (id: string) => http.get<Rule>(`/api/v1/rules/${id}`),
  createRule: (input: RuleInput) => http.post<Rule>('/api/v1/rules', input),
  updateRule: (id: string, input: RuleInput) => http.put<Rule>(`/api/v1/rules/${id}`, input),
  policy: () => http.get<Policy>('/api/v1/policy'),
  /** 404 evaluation_not_found when scoring never saw the transaction (scoring_unavailable). */
  evaluation: (transactionId: string) => http.get<Evaluation>(`/api/v1/evaluations/${transactionId}`),
};
