import type { Transaction, TransactionStatus } from '../../shared/api/types.ts';
import { sumAmounts } from '../../shared/lib/money.ts';

/**
 * The money-movement graph built from transfers: accounts are nodes, all
 * transfers from one account to another are one directed edge. A ring is a
 * short loop A -> B -> ... -> A of at most `maxLength` transfers: money that
 * comes back to the sender, as the transfer_cycle rule of scoring-service sees it.
 * An account can sit in several rings.
 */

export interface TransferEdge {
  id: string;
  source: string;
  target: string;
  count: number;
  /** Sum per currency; transfers only go between accounts of one currency. */
  total: string;
  currency: string;
  /** The most serious status among the transfers: declined > review > pending > approved. */
  status: TransactionStatus;
  transactions: Transaction[];
}

export interface TransferNode {
  id: string;
  /** The first (largest) ring the account is in, or null. */
  ring: number | null;
  /** Every ring the account is in. */
  rings: number[];
  /** Money sent and received in the period, as a number for sizing the node. */
  volume: number;
  /** The most serious status among the account's transfers. */
  status: TransactionStatus;
  sent: number;
  received: number;
}

export interface Ring {
  /** 1-based number for people; rings are numbered by money moved, largest first. */
  index: number;
  /** Accounts in the order money goes round, starting from the smallest id. */
  members: string[];
  /** The edges of the loop, in the same order. */
  edges: string[];
  /** The group of overlapping loops this one belongs to. */
  group: number;
  transfers: number;
  total: string;
  currency: string;
}

/**
 * Loops that share accounts, taken together: one money-cycling scheme as an
 * analyst sees it. Named after its hub, the account that moved the most money.
 */
export interface RingGroup {
  index: number;
  hub: string;
  /** Biggest volume first. */
  members: string[];
  /** Indices of the loops in the group. */
  loops: number[];
  /** Money on the edges the loops use, each edge counted once. */
  total: string;
  currency: string;
  worst: TransactionStatus;
}

export interface TransferGraph {
  nodes: TransferNode[];
  edges: TransferEdge[];
  rings: Ring[];
  groups: RingGroup[];
  /** More loops existed than were kept. */
  ringsCapped: boolean;
}

export const DEFAULT_MAX_CYCLE = 4;
const RING_LIMIT = 200;

const severity: Record<TransactionStatus, number> = { approved: 0, pending: 1, review: 2, declined: 3 };

export function buildTransferGraph(transactions: Transaction[], maxLength = DEFAULT_MAX_CYCLE): TransferGraph {
  const edges = new Map<string, TransferEdge>();
  for (const t of transactions) {
    if (t.kind !== 'transfer' || !t.counterparty_account_id || t.counterparty_account_id === t.account_id) continue;
    const id = `${t.account_id}>${t.counterparty_account_id}`;
    const edge = edges.get(id) ?? {
      id, source: t.account_id, target: t.counterparty_account_id, count: 0, total: '0.00',
      currency: t.amount.currency, status: 'approved' as TransactionStatus, transactions: [],
    };
    edge.count += 1;
    edge.total = sumAmounts([edge.total, t.amount.amount]);
    if (severity[t.status] > severity[edge.status]) edge.status = t.status;
    edge.transactions.push(t);
    edges.set(id, edge);
  }

  const nodes = new Map<string, TransferNode>();
  const node = (id: string) => {
    let n = nodes.get(id);
    if (!n) { n = { id, ring: null, rings: [], sent: 0, received: 0, volume: 0, status: 'approved' }; nodes.set(id, n); }
    return n;
  };
  for (const edge of edges.values()) {
    for (const end of [node(edge.source), node(edge.target)]) {
      end.volume += Number(edge.total);
      if (severity[edge.status] > severity[end.status]) end.status = edge.status;
    }
    node(edge.source).sent += edge.count;
    node(edge.target).received += edge.count;
  }

  const adjacency = new Map<string, string[]>();
  for (const edge of edges.values()) adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]);

  // Loops only exist inside strongly connected groups, so search there.
  const groups = stronglyConnected([...nodes.keys()], (id) => adjacency.get(id) ?? []).filter((g) => g.length >= 2);
  const loops: string[][] = [];
  let capped = false;
  for (const group of groups) {
    const found = simpleCycles(group, (id) => adjacency.get(id) ?? [], maxLength, RING_LIMIT - loops.length);
    loops.push(...found.cycles);
    if (found.capped) { capped = true; break; }
  }

  const rings: Ring[] = loops
    .map((members) => {
      const ringEdges = members.map((id, k) => edges.get(`${id}>${members[(k + 1) % members.length]}`)!);
      return {
        index: 0,
        members,
        edges: ringEdges.map((e) => e.id),
        group: 0,
        transfers: ringEdges.reduce((sum, e) => sum + e.count, 0),
        total: sumAmounts(ringEdges.map((e) => e.total)),
        currency: ringEdges[0]?.currency ?? '',
      };
    })
    .sort((a, b) => compareTotals(b.total, a.total) || a.members.length - b.members.length || a.members.join().localeCompare(b.members.join()))
    .map((ring, k) => ({ ...ring, index: k + 1 }));

  for (const ring of rings) {
    for (const id of ring.members) {
      const n = nodes.get(id)!;
      n.rings.push(ring.index);
      if (n.ring === null) n.ring = ring.index;
    }
  }

  const loopGroups = groupLoops(rings, nodes, edges);
  return { nodes: [...nodes.values()], edges: [...edges.values()], rings, groups: loopGroups, ringsCapped: capped };
}

/** Joins loops that share an account; groups are numbered by money, largest first. */
function groupLoops(rings: Ring[], nodes: Map<string, TransferNode>, edges: Map<string, TransferEdge>): RingGroup[] {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const p = parent.get(id) ?? id;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  };
  for (const ring of rings) for (const id of ring.members.slice(1)) parent.set(find(id), find(ring.members[0]));

  const byRoot = new Map<string, Ring[]>();
  for (const ring of rings) byRoot.set(find(ring.members[0]), [...(byRoot.get(find(ring.members[0])) ?? []), ring]);

  const groups = [...byRoot.values()].map((loops) => {
    const members = [...new Set(loops.flatMap((r) => r.members))]
      .sort((a, b) => nodes.get(b)!.volume - nodes.get(a)!.volume || a.localeCompare(b));
    const used = [...new Set(loops.flatMap((r) => r.edges))].map((id) => edges.get(id)!);
    const worst = used.reduce<TransactionStatus>((w, e) => (severity[e.status] > severity[w] ? e.status : w), 'approved');
    return {
      index: 0, hub: members[0], members, loops: loops.map((r) => r.index),
      total: sumAmounts(used.map((e) => e.total)), currency: used[0]?.currency ?? '', worst,
    };
  }).sort((a, b) => compareTotals(b.total, a.total) || a.hub.localeCompare(b.hub))
    .map((group, k) => ({ ...group, index: k + 1 }));

  for (const group of groups) for (const index of group.loops) rings[index - 1].group = group.index;
  return groups;
}

const compareTotals = (a: string, b: string) => Number(a) - Number(b);

/**
 * Every simple loop of 2..maxLength steps inside one group, each once: a loop is
 * reported from its smallest account id and only through larger ids.
 */
export function simpleCycles(ids: string[], next: (id: string) => string[], maxLength: number, limit: number) {
  const inGroup = new Set(ids);
  const cycles: string[][] = [];
  for (const start of [...ids].sort()) {
    const path = [start];
    const onPath = new Set(path);
    const walk = (current: string): boolean => {
      for (const to of next(current)) {
        if (!inGroup.has(to)) continue;
        if (to === start && path.length >= 2) {
          cycles.push([...path]);
          if (cycles.length >= limit) return true;
        } else if (to > start && !onPath.has(to) && path.length < maxLength) {
          path.push(to); onPath.add(to);
          if (walk(to)) return true;
          path.pop(); onPath.delete(to);
        }
      }
      return false;
    };
    if (walk(start)) return { cycles, capped: true };
  }
  return { cycles, capped: false };
}

/** Tarjan's algorithm, iterative so a long chain of accounts cannot overflow the stack. */
export function stronglyConnected(ids: string[], next: (id: string) => string[]): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];

  for (const start of ids) {
    if (index.has(start)) continue;
    const work: { id: string; i: number }[] = [{ id: start, i: 0 }];
    index.set(start, counter); low.set(start, counter); counter += 1;
    stack.push(start); onStack.add(start);

    while (work.length) {
      const frame = work[work.length - 1];
      const children = next(frame.id);
      if (frame.i < children.length) {
        const child = children[frame.i];
        frame.i += 1;
        if (!index.has(child)) {
          index.set(child, counter); low.set(child, counter); counter += 1;
          stack.push(child); onStack.add(child);
          work.push({ id: child, i: 0 });
        } else if (onStack.has(child)) {
          low.set(frame.id, Math.min(low.get(frame.id)!, index.get(child)!));
        }
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1].id;
        low.set(parent, Math.min(low.get(parent)!, low.get(frame.id)!));
      }
      if (low.get(frame.id) === index.get(frame.id)) {
        const group: string[] = [];
        let member: string;
        do { member = stack.pop()!; onStack.delete(member); group.push(member); } while (member !== frame.id);
        result.push(group);
      }
    }
  }
  return result;
}

export type Period = 'day' | 'week' | 'month' | 'all';
const periodMs: Record<Exclude<Period, 'all'>, number> = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5 };

export function inPeriod(transactions: Transaction[], period: Period, now = Date.now()) {
  if (period === 'all') return transactions;
  const from = now - periodMs[period];
  return transactions.filter((t) => Date.parse(t.created_at) >= from);
}

/** Only the accounts in rings and the transfers that make the loops. */
export function ringsOnly(graph: TransferGraph): TransferGraph {
  const inRing = new Set(graph.nodes.filter((n) => n.ring !== null).map((n) => n.id));
  const ringEdges = new Set(graph.rings.flatMap((r) => r.edges));
  return {
    nodes: graph.nodes.filter((n) => inRing.has(n.id)),
    edges: graph.edges.filter((e) => ringEdges.has(e.id)),
    rings: graph.rings,
    groups: graph.groups,
    ringsCapped: graph.ringsCapped,
  };
}

/**
 * One person and the people around them: everyone within `hops` transfers in
 * either direction, the transfers among them and the rings fully inside.
 */
export function neighbourhood(graph: TransferGraph, centre: string, hops: 1 | 2): TransferGraph & { distance: Map<string, number> } {
  const around = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    if (!around.has(e.source)) around.set(e.source, new Set());
    if (!around.has(e.target)) around.set(e.target, new Set());
    around.get(e.source)!.add(e.target);
    around.get(e.target)!.add(e.source);
  }
  const distance = new Map<string, number>([[centre, 0]]);
  let frontier = [centre];
  for (let step = 1; step <= hops; step += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const other of around.get(id) ?? []) {
        if (!distance.has(other)) { distance.set(other, step); next.push(other); }
      }
    }
    frontier = next;
  }
  const inside = (id: string) => distance.has(id);
  return {
    nodes: graph.nodes.filter((n) => inside(n.id)),
    // At two hops, links between outer people are noise: keep only links that touch an inner person.
    edges: graph.edges.filter((e) => inside(e.source) && inside(e.target)
      && Math.min(distance.get(e.source)!, distance.get(e.target)!) < hops),
    rings: graph.rings.filter((r) => r.members.every(inside)),
    groups: graph.groups.filter((g) => g.loops.some((index) => graph.rings[index - 1].members.every(inside))),
    ringsCapped: graph.ringsCapped,
    distance,
  };
}

/** Leaves out transfers below the amount, so the big flows stand out. */
export function atLeast(transactions: Transaction[], minAmount: number) {
  return minAmount > 0 ? transactions.filter((t) => Number(t.amount.amount) >= minAmount) : transactions;
}
