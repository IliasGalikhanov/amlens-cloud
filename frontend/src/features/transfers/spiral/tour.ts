import type { Transaction, TransactionStatus } from '../../../shared/api/types.ts';
import type { Ring, RingGroup, TransferEdge, TransferGraph } from '../transferGraph.ts';

// How money went round a loop, step by step. The graph only knows who sent to whom;
// here real transfers are lined up in time, so a step is never shown before the one that paid for it.

/** What is picked on the page. */
export type Selection =
  | { type: 'account'; id: string }
  | { type: 'edge'; id: string }
  | { type: 'ring'; index: number }
  | { type: 'group'; index: number }
  | null;

export interface Step {
  from: string;
  to: string;
  /** The edge the step goes along, "from>to". */
  edge: string;
  amount: string;
  currency: string;
  status: TransactionStatus;
  /** The one transfer of this step; null when the transfers did not go in order and the step is their sum. */
  transaction: Transaction | null;
}

export interface Tour {
  ring: Ring;
  /** Starts and ends with the account the money left from. */
  steps: Step[];
  /** Every step is a real transfer made after the step before it. */
  inOrder: boolean;
}

/** A group of loops as one tower: the shown loop is the spiral, the other people stand around it. */
export interface Tower {
  group: RingGroup;
  tour: Tour;
  /** Members of the group who are not in the shown loop. */
  others: string[];
  /** Everything sent inside the group, for the lines on the floor. */
  links: TransferEdge[];
}

const stopped = (status: TransactionStatus) => status === 'declined';
const at = (t: Transaction) => Date.parse(t.created_at);

const stepOf = (edge: TransferEdge, transaction: Transaction | null): Step => ({
  from: edge.source, to: edge.target, edge: edge.id, currency: edge.currency, transaction,
  amount: transaction?.amount.amount ?? edge.total,
  status: transaction?.status ?? edge.status,
});

/**
 * The transfers that make the loop one after another. Of all the ways to line them up
 * the one with the fewest declined transfers wins, then the quickest.
 */
export function makeTour(ring: Ring, edges: Map<string, TransferEdge>): Tour {
  const legs = ring.edges.map((id) => edges.get(id)!);
  const sorted = legs.map((leg) => [...leg.transactions].sort((a, b) => at(a) - at(b)));
  let best: { steps: Step[]; declined: number; span: number } | null = null;

  for (let start = 0; start < legs.length; start += 1) {
    const order = legs.map((_, i) => (start + i) % legs.length);
    // First without the declined transfers, then with them.
    for (const usable of [(t: Transaction) => !stopped(t.status), () => true]) {
      for (const first of sorted[order[0]].filter(usable)) {
        const chain = [first];
        for (const leg of order.slice(1)) {
          const next = sorted[leg].find((t) => usable(t) && at(t) >= at(chain[chain.length - 1]));
          if (!next) break;
          chain.push(next);
        }
        if (chain.length < legs.length) continue;
        const declined = chain.filter((t) => stopped(t.status)).length;
        const span = at(chain[chain.length - 1]) - at(first);
        const steps = chain.map((t, i) => stepOf(legs[order[i]], t));
        // Made at the same moment: money that goes round gets smaller, so the largest sum went first.
        const wins = !best || declined < best.declined || (declined === best.declined && (span < best.span
          || (span === best.span && Number(steps[0].amount) > Number(best.steps[0].amount))));
        if (wins) best = { steps, declined, span };
      }
    }
  }
  if (best) return { ring, steps: best.steps, inOrder: true };

  // No order fits: start from whoever sent first and show the sums of each direction.
  const earliest = sorted.map((list) => at(list[0]));
  const start = earliest.indexOf(Math.min(...earliest));
  return { ring, inOrder: false, steps: legs.map((_, i) => stepOf(legs[(start + i) % legs.length], null)) };
}

const declinedIn = (tour: Tour) => tour.steps.filter((s) => stopped(s.status)).length;

/** The loop to show for a group: the longest one that really went round, with the fewest declined steps. */
export function mainTour(tours: Tour[]): Tour {
  return [...tours].sort((a, b) => Number(b.inOrder) - Number(a.inOrder)
    || b.steps.length - a.steps.length || declinedIn(a) - declinedIn(b) || a.ring.index - b.ring.index)[0];
}

/** One tower per group; the selection decides which loop its group shows. */
export function buildTowers(graph: TransferGraph, selection: Selection, limit = 6): Tower[] {
  const edges = new Map(graph.edges.map((e) => [e.id, e]));
  const picked = selectedGroup(graph, selection);
  const groups = graph.groups.slice(0, limit);
  // A group from the tail of the list still gets its tower when it is picked.
  if (picked && !groups.includes(picked)) groups[groups.length - 1] = picked;
  return groups.map((group) => {
    const members = new Set(group.members);
    let loops = group.loops.map((index) => graph.rings[index - 1]);
    if (picked === group && selection) {
      const wanted = loops.filter((ring) => (selection.type === 'ring' ? ring.index === selection.index
        : selection.type === 'account' ? ring.members.includes(selection.id)
          : selection.type === 'edge' ? ring.edges.includes(selection.id) : true));
      if (wanted.length) loops = wanted;
    }
    const tour = mainTour(loops.map((ring) => makeTour(ring, edges)));
    return {
      group, tour,
      others: group.members.filter((id) => !tour.ring.members.includes(id)),
      links: graph.edges.filter((e) => members.has(e.source) && members.has(e.target)),
    };
  });
}

/** The group the picked thing belongs to; a person outside every loop has none. */
export function selectedGroup(graph: TransferGraph, selection: Selection): RingGroup | null {
  if (!selection) return null;
  if (selection.type === 'group') return graph.groups.find((g) => g.index === selection.index) ?? null;
  if (selection.type === 'ring') return graph.groups.find((g) => g.loops.includes(selection.index)) ?? null;
  const ids = selection.type === 'account' ? [selection.id] : selection.id.split('>');
  return graph.groups.find((g) => ids.every((id) => g.members.includes(id))) ?? null;
}

export type Verdict =
  | { kind: 'mixed' }
  /** Declined steps: the money did not go round. `step` is the first of them, from 1. */
  | { kind: 'stopped'; step: number; count: number }
  /** Nothing is declined, some steps wait for an analyst. */
  | { kind: 'waiting'; count: number; back: boolean }
  | { kind: 'returned' };

/** What became of the money. Only transfers that went through count as money that came back. */
export function verdictOf(tour: Tour): Verdict {
  if (!tour.inOrder) return { kind: 'mixed' };
  const count = declinedIn(tour);
  if (count) return { kind: 'stopped', step: tour.steps.findIndex((s) => stopped(s.status)) + 1, count };
  const waiting = tour.steps.filter((s) => s.status !== 'approved').length;
  if (waiting) return { kind: 'waiting', count: waiting, back: tour.steps.at(-1)!.status !== 'approved' };
  return { kind: 'returned' };
}
