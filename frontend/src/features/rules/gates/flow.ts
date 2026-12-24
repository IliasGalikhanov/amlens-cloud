import type { Decision, Evaluation, Policy, Rule, RuleKind, Transaction } from '../../../shared/api/types.ts';

// Turns operations and their explanations into the picture of the gates: every rule is
// a gate, every operation flies through all of them and rises by the points of each rule
// that fired. No drawing here, see gatesRenderer.ts.

/** More than this is a cloud, not a picture: the newest operations are kept. */
export const MAX_FLAGGED = 240;
export const MAX_CALM = 500;

export interface Gate { id: string; name: string; score: number; state: 'on' | 'off' | 'gone'; hits: number }

/** What the operation gathered by the time it left a gate. */
export interface Rise { gate: number; to: number }

export interface Flight { id: string; transaction: Transaction; score: number; decision: Decision; route: string; rises: Rise[]; /** Side position, 0..1. */ lane: number }

/** Operations on which the same rules fired with the same result. */
export interface Route { key: string; gates: number[]; points: number[]; score: number; decision: Decision; flights: Flight[] }

export interface Flow { gates: Gate[]; flights: Flight[]; routes: Route[]; outcomes: Record<Decision, number>; hidden: number }

export type GatePick = { gate: string } | { route: string } | null;

const shortName: Record<RuleKind, string> = {
  amount_above: 'Крупная сумма', velocity: 'Частые операции', night_time: 'Ночь', merchant_keywords: 'Продавец',
  transfer_cycle: 'Круг денег', fraud_ring: 'Группа счетов', ml_model: 'Модель',
};

export const sortRules = (rules: Rule[]) =>
  [...rules].sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.score - a.score || a.name.localeCompare(b.name));

/** The short name of the kind, or the rule's own name when several rules share a kind. */
export function gateName(rule: Pick<Rule, 'name' | 'kind'>, rules: Pick<Rule, 'kind'>[]) {
  return rules.filter((r) => r.kind === rule.kind).length === 1 ? shortName[rule.kind] ?? rule.name : rule.name;
}

const newest = (a: Transaction, b: Transaction) => b.created_at.localeCompare(a.created_at);

/** The operations to draw. The scored ones only: the others never came to the rules. */
export function chooseOperations(transactions: Transaction[]) {
  const scored = transactions.filter((t) => t.risk_score !== undefined).sort(newest);
  const flagged = scored.filter((t) => t.risk_score! > 0);
  const calm = scored.filter((t) => t.risk_score === 0);
  const kept = { flagged: flagged.slice(0, MAX_FLAGGED), calm: calm.slice(0, MAX_CALM) };
  return { ...kept, hidden: scored.length - kept.flagged.length - kept.calm.length };
}

export function buildFlow(chosen: ReturnType<typeof chooseOperations>, evaluations: Evaluation[], rules: Rule[]): Flow {
  const sorted = sortRules(rules);
  const gates: Gate[] = sorted.map((rule) => ({ id: rule.id, name: gateName(rule, rules), score: rule.score, state: rule.enabled ? 'on' : 'off', hits: 0 }));
  const place = new Map(gates.map((gate, i) => [gate.id, i]));
  const explained = new Map(evaluations.map((e) => [e.transaction_id, e]));
  // A rule can be deleted after it fired: its points still have to come from somewhere.
  for (const { hits } of evaluations) {
    for (const hit of hits) {
      if (place.has(hit.rule_id)) continue;
      place.set(hit.rule_id, gates.length);
      gates.push({ id: hit.rule_id, name: hit.rule_name, score: hit.score, state: 'gone', hits: 0 });
    }
  }

  const routes = new Map<string, Route>();
  for (const transaction of chosen.flagged) {
    const evaluation = explained.get(transaction.id);
    if (!evaluation) continue;
    const { score, decision } = evaluation;
    const hits = evaluation.hits.map((hit) => ({ gate: place.get(hit.rule_id)!, points: hit.score })).sort((a, b) => a.gate - b.gate);
    let sum = 0;
    // Scoring caps the sum, so the flight never gets above the final score.
    const rises = hits.map((hit) => { sum += hit.points; gates[hit.gate].hits += 1; return { gate: hit.gate, to: Math.min(sum, score) }; });
    const key = `${hits.map((hit) => `${gates[hit.gate].id}:${hit.points}`).join('+')}=${score}${decision}`;
    const route = routes.get(key) ?? { key, gates: hits.map((h) => h.gate), points: hits.map((h) => h.points), score, decision, flights: [] };
    route.flights.push({ id: transaction.id, transaction, score, decision, route: key, rises, lane: 0 });
    routes.set(key, route);
  }

  const ordered = [...routes.values()].sort((a, b) => b.score - a.score || b.flights.length - a.flights.length || a.key.localeCompare(b.key));
  // Operations of one route fly side by side, so a frequent route is a wide ribbon.
  const flagged = ordered.flatMap((route) => route.flights);
  flagged.forEach((flight, i) => { flight.lane = (i + 0.5) / flagged.length; });
  const calm = chosen.calm.map((transaction, i): Flight => (
    { id: transaction.id, transaction, score: 0, decision: 'approve', route: '', rises: [], lane: (i * 0.754878) % 1 }));

  const flights = [...flagged, ...calm];
  const outcomes: Record<Decision, number> = { approve: 0, review: 0, decline: 0 };
  for (const flight of flights) outcomes[flight.decision] += 1;
  return { gates, flights, routes: ordered, outcomes, hidden: chosen.hidden };
}

/** The score a flight has at a place along the way, in gates: 2.5 is between the third and the fourth. */
export function scoreAt(rises: Rise[], along: number, climb = 0.3) {
  let from = 0;
  for (const { gate, to } of rises) {
    if (along <= gate) return from;
    if (along < gate + climb) {
      const part = (along - gate) / climb;
      return from + (to - from) * part * part * (3 - 2 * part);
    }
    from = to;
  }
  return from;
}

export function isPicked(flight: Flight, gates: Gate[], pick: GatePick) {
  if (!pick) return true;
  return 'route' in pick ? flight.route === pick.route : flight.rises.some((rise) => gates[rise.gate].id === pick.gate);
}

/** What the rule leads to when nothing else fires. */
export function aloneDecision(score: number, policy: Pick<Policy, 'review_at' | 'decline_at'>): Decision {
  return score >= policy.decline_at ? 'decline' : score >= policy.review_at ? 'review' : 'approve';
}
