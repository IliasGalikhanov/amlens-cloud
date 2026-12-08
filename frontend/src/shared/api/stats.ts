import { http } from './http.ts';
import type { Decision, Money, RuleInput, RuleKind } from './types.ts';

// Analytics endpoints (frontend/docs/analytics-api.md, implemented in the services' openapi.yaml).
// Windows are [from, to) as RFC 3339 instants; buckets are in the bank's time zone.

export interface StatusCounts { pending: number; review: number; approved: number; declined: number }

export interface WindowTotals { total: number; by_status: StatusCounts; at_risk: Money[] }

export interface StatsSummary {
  from: string;
  to: string;
  current: WindowTotals;
  previous: WindowTotals;
  waiting: { count: number; oldest_created_at?: string | null };
}

export interface StatsActivity {
  bucket: 'hour' | 'day';
  time_zone: string;
  items: { start: string; total: number; by_status: StatusCounts }[];
}

export interface StatsScores { bins: { from: number; to: number; count: number }[]; unscored: number }

export interface StatsHeatmap { time_zone: string; cells: { weekday: number; hour: number; count: number; flagged: number }[] }

export interface DecisionCounts { approve: number; review: number; decline: number }

export interface RuleStats {
  evaluations: number;
  items: { rule_id: string; name: string; kind: RuleKind; enabled: boolean; hits: number; points: number; by_decision: DecisionCounts }[];
}

export type RuleChange =
  | { op: 'replace'; rule_id: string; rule: RuleInput }
  | { op: 'add'; rule: RuleInput }
  | { op: 'disable'; rule_id: string };

export interface SimulationRequest {
  from: string;
  to: string;
  changes?: RuleChange[];
  policy?: { review_at?: number; decline_at?: number };
  sample?: number;
}

export interface Simulation {
  evaluations: number;
  before: DecisionCounts;
  after: DecisionCounts;
  transitions: { from: Decision; to: Decision; count: number }[];
  daily: { date: string; before: DecisionCounts; after: DecisionCounts }[];
  rules: { rule_id: string; name: string; hits_before: number; hits_after: number }[];
  changed: {
    transaction_id: string; occurred_at: string; amount: Money;
    score_before: number; score_after: number; decision_before: Decision; decision_after: Decision;
  }[];
  incomplete: { count: number; reasons?: string[] };
}

type Window = { from: Date; to: Date };
const range = ({ from, to }: Window) => ({ from: from.toISOString(), to: to.toISOString() });

export const statsApi = {
  summary: (w: Window) => http.get<StatsSummary>('/api/v1/stats/summary', range(w)),
  activity: (w: Window, bucket: 'hour' | 'day') => http.get<StatsActivity>('/api/v1/stats/activity', { ...range(w), bucket }),
  scores: (w: Window, width = 10) => http.get<StatsScores>('/api/v1/stats/scores', { ...range(w), width }),
  heatmap: (w: Window) => http.get<StatsHeatmap>('/api/v1/stats/heatmap', range(w)),
  ruleStats: (w: Window) => http.get<RuleStats>('/api/v1/rules/stats', range(w)),
  simulate: (body: SimulationRequest) => http.post<Simulation>('/api/v1/rules/simulate', body),
};
