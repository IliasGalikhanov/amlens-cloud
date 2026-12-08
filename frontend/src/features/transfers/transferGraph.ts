import type { Transaction, TransactionStatus } from '../../shared/api/types.ts';
import { sumAmounts } from '../../shared/lib/money.ts';

/**
 * The money-movement graph built from transfers: accounts are nodes, all
 * transfers from one account to another are one directed edge. A ring is a
 * strongly connected group of at least two accounts: inside it money can go
 * round and come back. That is what the transfer_cycle and fraud_ring rules
 * of scoring-service look for.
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
  ring: number | null;
  sent: number;
  received: number;
}

export interface Ring {
  /** 1-based number for people. */
  index: number;
  members: string[];
  transfers: number;
  total: string;
  currency: string;
}

export interface TransferGraph {
  nodes: TransferNode[];
  edges: TransferEdge[];
  rings: Ring[];
}

const severity: Record<TransactionStatus, number> = { approved: 0, pending: 1, review: 2, declined: 3 };

export function buildTransferGraph(transactions: Transaction[]): TransferGraph {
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
    if (!n) { n = { id, ring: null, sent: 0, received: 0 }; nodes.set(id, n); }
    return n;
  };
  for (const edge of edges.values()) {
    node(edge.source).sent += edge.count;
    node(edge.target).received += edge.count;
  }

  const adjacency = new Map<string, string[]>();
  for (const edge of edges.values()) adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]);

  const groups = stronglyConnected([...nodes.keys()], (id) => adjacency.get(id) ?? [])
    .filter((group) => group.length >= 2)
    .sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));

  const rings: Ring[] = groups.map((members, i) => {
    const inside = new Set(members);
    const ringEdges = [...edges.values()].filter((e) => inside.has(e.source) && inside.has(e.target));
    for (const id of members) nodes.get(id)!.ring = i + 1;
    return {
      index: i + 1,
      members: [...members].sort(),
      transfers: ringEdges.reduce((sum, e) => sum + e.count, 0),
      total: sumAmounts(ringEdges.map((e) => e.total)),
      currency: ringEdges[0]?.currency ?? '',
    };
  });

  return { nodes: [...nodes.values()], edges: [...edges.values()], rings };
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

/** Only the accounts in rings and the transfers among them. */
export function ringsOnly(graph: TransferGraph): TransferGraph {
  const inRing = new Set(graph.nodes.filter((n) => n.ring !== null).map((n) => n.id));
  return {
    nodes: graph.nodes.filter((n) => inRing.has(n.id)),
    edges: graph.edges.filter((e) => inRing.has(e.source) && inRing.has(e.target)),
    rings: graph.rings,
  };
}
