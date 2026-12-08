import type { DecisionCounts, RuleChange, Simulation } from '../../shared/api/stats.ts';
import type { Decision, Rule, RuleInput } from '../../shared/api/types.ts';

/** The change to replay: an edited rule replaces itself, a new one is added. */
export function changeFor(rule: Rule | null, input: RuleInput): RuleChange {
  return rule ? { op: 'replace', rule_id: rule.id, rule: input } : { op: 'add', rule: input };
}

export const decisionWord: Record<Decision, string> = { approve: 'одобрение', review: 'проверка', decline: 'отказ' };

export interface OutcomeRow { decision: Decision; before: number; after: number; delta: number }

export function outcomeRows(sim: Pick<Simulation, 'before' | 'after'>): OutcomeRow[] {
  return (['approve', 'review', 'decline'] as const).map((decision) => ({
    decision, before: sim.before[decision], after: sim.after[decision], delta: sim.after[decision] - sim.before[decision],
  }));
}

const flagged = (c: DecisionCounts) => c.review + c.decline;

/** Per day: how many operations would need a person (review or decline), before and after. */
export const dailyFlagged = (sim: Pick<Simulation, 'daily'>) =>
  sim.daily.map((d) => ({ date: d.date, before: flagged(d.before), after: flagged(d.after) }));

/** One sentence for the result: what the change does to the analysts' workload. */
export function verdict(sim: Pick<Simulation, 'before' | 'after' | 'evaluations'>): string {
  if (sim.evaluations === 0) return 'За выбранный период оценок нет: проверять не на чем.';
  const diff = flagged(sim.after) - flagged(sim.before);
  if (diff === 0) return 'На проверку и в отказ ушло бы столько же операций, сколько и сейчас.';
  const n = Math.abs(diff);
  return diff > 0 ? `На ${n} ${ops(n)} больше ушло бы на проверку или в отказ.` : `На ${n} ${ops(n)} меньше ушло бы на проверку или в отказ.`;
}

function ops(n: number) {
  const mod10 = n % 10; const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'операцию';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'операции';
  return 'операций';
}

/**
 * Isolates the effect of the change. The service compares a replay with the
 * decisions stored back then; those can differ for reasons that have nothing
 * to do with this change (rules edited since, history that changed). So the
 * screen runs two replays, as things are and with the change, and compares them.
 */
export function compareReplays(baseline: Simulation, candidate: Simulation): Simulation & { drift: number } {
  const drift = baseline.transitions.reduce((sum, t) => sum + t.count, 0);
  const noise = new Map(baseline.changed.map((op) => [op.transaction_id, op]));
  const byDate = new Map(baseline.daily.map((d) => [d.date, d.after]));
  return {
    ...candidate,
    before: baseline.after,
    after: candidate.after,
    daily: candidate.daily.map((d) => ({ date: d.date, before: byDate.get(d.date) ?? d.before, after: d.after })),
    // Moves between decisions are only exact when the plain replay agrees with what was stored.
    transitions: drift === 0 ? candidate.transitions : [],
    // An operation that changes the same way without the edit did not change because of it.
    changed: candidate.changed.filter((op) => {
      const same = noise.get(op.transaction_id);
      return !same || same.decision_after !== op.decision_after || same.score_after !== op.score_after;
    }),
    drift,
  };
}
