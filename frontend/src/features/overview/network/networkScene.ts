import type { Transaction, TransactionStatus } from '../../../shared/api/types.ts';
import { layoutTransfers } from '../../transfers/transferLayout.ts';
import type { TransferGraph } from '../../transfers/transferGraph.ts';

/**
 * What the 3D network on the overview shows, as plain numbers: accounts are
 * balls, transfers are arcs between them, and every operation is a dot near its
 * account. The higher the risk score, the further the dot stands from the
 * account, so unusual operations are seen as outliers.
 * No three.js here: the picture can be tested without a browser.
 */

export interface NetAccount {
  id: string;
  name: string;
  x: number; y: number; z: number;
  radius: number;
  /** The most serious status among the account's transfers. */
  status: TransactionStatus;
  operations: number;
}

export interface NetOperation {
  id: string;
  accountId: string;
  status: TransactionStatus;
  x: number; y: number; z: number;
  size: number;
}

export interface NetFlow {
  id: string;
  from: string;
  to: string;
  status: TransactionStatus;
  count: number;
  /** The transfer is part of a loop that brings money back to the sender. */
  loop: boolean;
}

export interface NetworkScene { accounts: NetAccount[]; operations: NetOperation[]; flows: NetFlow[] }

/** What is picked in the network. */
export type NetPick = { type: 'account'; id: string } | { type: 'operation'; id: string } | { type: 'group'; index: number } | null;

const SCALE = 1 / 6;
const DEPTH = 16;
const CLOSER = 0.56;
const NEAR = 1.1;
const FAR = 7;

/** A steady number in [0, 1) from an id: the same picture on every load. */
export function steady(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

export function buildNetwork(items: Transaction[], graph: TransferGraph, name: (id: string) => string): NetworkScene {
  const byAccount = new Map<string, Transaction[]>();
  for (const t of items) {
    const own = byAccount.get(t.account_id);
    if (own) own.push(t); else byAccount.set(t.account_id, [t]);
  }

  const flat = layoutTransfers(graph);
  const places = [...flat.values()];
  const middle = (axis: 'x' | 'y') => (places.length ? (Math.min(...places.map((p) => p[axis])) + Math.max(...places.map((p) => p[axis]))) / 2 : 0);
  const cx = middle('x');
  const cy = middle('y');
  const status = new Map(graph.nodes.map((n) => [n.id, n.status]));

  // The flat layout leaves wide gaps for its labels. In space every group of loops moves
  // closer to the others, to its own height, and leans its own way.
  const hubs = graph.groups.map((g, i) => {
    const own = g.members.flatMap((id) => flat.get(id) ?? []);
    const mean = (axis: 'x' | 'y') => own.reduce((sum, p) => sum + p[axis], 0) / Math.max(1, own.length);
    return { x: mean('x'), y: mean('y'), lift: ((i % 3) - 1) * DEPTH * 0.45, lean: (i % 2 ? -1 : 1) * (0.35 + 0.35 * steady(g.hub)) };
  });
  const at = new Map<string, { x: number; y: number; z: number }>();
  for (const [id, p] of flat) {
    const hub = hubs.length ? hubs.reduce((a, b) => (Math.hypot(p.x - b.x, p.y - b.y) < Math.hypot(p.x - a.x, p.y - a.y) ? b : a)) : null;
    if (!hub) { at.set(id, { x: (p.x - cx) * SCALE, y: (steady(id) - 0.5) * DEPTH, z: (p.y - cy) * SCALE }); continue; }
    const dx = (p.x - hub.x) * SCALE;
    const dz = (p.y - hub.y) * SCALE;
    at.set(id, {
      x: (hub.x - cx) * SCALE * CLOSER + dx * Math.cos(hub.lean),
      y: hub.lift + dx * Math.sin(hub.lean) + (steady(id) - 0.5) * 5,
      z: (hub.y - cy) * SCALE * CLOSER + dz,
    });
  }

  // Accounts without transfers stand around the ones that have them.
  const alone = [...byAccount.keys()].filter((id) => !at.has(id)).sort();
  const edge = Math.max(0, ...[...at.values()].map((p) => Math.hypot(p.x, p.z)));
  const reach = Math.max(edge ? edge + 5 : 0, (alone.length * 14) / (2 * Math.PI));
  alone.forEach((id, i) => {
    const angle = (2 * Math.PI * i) / alone.length;
    at.set(id, { x: reach * Math.cos(angle), y: (steady(id) - 0.5) * DEPTH, z: reach * Math.sin(angle) });
  });

  const accounts: NetAccount[] = [...at].map(([id, p]) => {
    const operations = byAccount.get(id)?.length ?? 0;
    return { id, name: name(id), ...p, radius: 1 + Math.min(1.5, Math.sqrt(operations) * 0.17), status: status.get(id) ?? 'approved', operations };
  });

  const operations: NetOperation[] = [];
  for (const account of accounts) {
    for (const t of byAccount.get(account.id) ?? []) {
      // An even spread over a sphere, taken from the operation's own id.
      const height = 1 - 2 * steady(t.id);
      const angle = 2 * Math.PI * steady(`${t.id}/turn`);
      const flatPart = Math.sqrt(1 - height * height);
      const score = Math.min(100, Math.max(0, t.risk_score ?? 0));
      const distance = account.radius + NEAR + 0.5 * steady(`${t.id}/far`) + (score / 100) * FAR;
      operations.push({
        id: t.id, accountId: account.id, status: t.status,
        x: account.x + distance * flatPart * Math.cos(angle),
        y: account.y + distance * height,
        z: account.z + distance * flatPart * Math.sin(angle),
        size: 0.11 + Math.min(0.26, Math.log10(1 + Number(t.amount.amount)) * 0.037),
      });
    }
  }

  const looped = new Set(graph.rings.flatMap((r) => r.edges));
  const flows = graph.edges.map((e): NetFlow => ({ id: e.id, from: e.source, to: e.target, status: e.status, count: e.count, loop: looped.has(e.id) }));
  return { accounts, operations, flows };
}

export interface Lit { accounts: Set<string>; operations: Set<string>; flows: Set<string> }

/** Everything that stays bright while something is picked; null when nothing is, or it is not in the picture. */
export function litBy(pick: NetPick, scene: NetworkScene, graph: TransferGraph): Lit | null {
  if (!pick) return null;
  if (pick.type === 'operation') {
    const operation = scene.operations.find((o) => o.id === pick.id);
    if (!operation) return null;
    const flow = graph.edges.find((e) => e.transactions.some((t) => t.id === pick.id));
    return {
      accounts: new Set(flow ? [flow.source, flow.target] : [operation.accountId]),
      operations: new Set([pick.id]),
      flows: new Set(flow ? [flow.id] : []),
    };
  }
  if (pick.type === 'account') {
    if (!scene.accounts.some((a) => a.id === pick.id)) return null;
    const flows = scene.flows.filter((f) => f.from === pick.id || f.to === pick.id);
    return {
      accounts: new Set([pick.id, ...flows.flatMap((f) => [f.from, f.to])]),
      operations: new Set(scene.operations.filter((o) => o.accountId === pick.id).map((o) => o.id)),
      flows: new Set(flows.map((f) => f.id)),
    };
  }
  const group = graph.groups.find((g) => g.index === pick.index);
  if (!group) return null;
  const flows = new Set(graph.rings.filter((r) => r.group === group.index).flatMap((r) => r.edges));
  return {
    accounts: new Set(group.members),
    operations: new Set(graph.edges.filter((e) => flows.has(e.id)).flatMap((e) => e.transactions.map((t) => t.id))),
    flows,
  };
}
