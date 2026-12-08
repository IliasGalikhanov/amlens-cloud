import type { TransferGraph } from './transferGraph.ts';

/** Where the name goes: outside the circle, away from the arrows inside it. */
export type LabelSide = 'top' | 'bottom' | 'left' | 'right';
export interface Point { x: number; y: number; label: LabelSide }

function sideFor(angle: number): LabelSide {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  if (Math.abs(dy) >= Math.abs(dx) * 0.8) return dy < 0 ? 'top' : 'bottom';
  return dx < 0 ? 'left' : 'right';
}

/**
 * Fixed positions instead of a force simulation: accounts in rings are drawn on
 * circles in the order the money moves, so a loop looks like a loop.
 * Accounts outside rings form their own small circles per connected group.
 * The result is the same on every load, so analysts can find things again.
 */
export function layoutTransfers(graph: TransferGraph): Map<string, Point> {
  const positions = new Map<string, Point>();
  const out = new Map<string, string[]>();
  const neighbours = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    out.set(edge.source, [...(out.get(edge.source) ?? []), edge.target]);
    if (!neighbours.has(edge.source)) neighbours.set(edge.source, new Set());
    if (!neighbours.has(edge.target)) neighbours.set(edge.target, new Set());
    neighbours.get(edge.source)!.add(edge.target);
    neighbours.get(edge.target)!.add(edge.source);
  }

  // Rings that share accounts are drawn on one circle.
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const p = parent.get(id) ?? id;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  };
  for (const ring of graph.rings) {
    for (const id of ring.members.slice(1)) parent.set(find(id), find(ring.members[0]));
  }
  const ringGroups = new Map<string, string[]>();
  for (const id of new Set(graph.rings.flatMap((r) => r.members))) {
    const root = find(id);
    ringGroups.set(root, [...(ringGroups.get(root) ?? []), id]);
  }
  const groups: string[][] = [...ringGroups.values()]
    .sort((a, b) => b.length - a.length)
    .map((members) => flowOrder(members, out));

  const placed = new Set(groups.flat());
  for (const node of graph.nodes) {
    if (placed.has(node.id)) continue;
    // Accounts outside rings, grouped by who they trade with (ignoring ring accounts).
    const group: string[] = [];
    const queue = [node.id];
    placed.add(node.id);
    while (queue.length) {
      const id = queue.shift()!;
      group.push(id);
      for (const next of neighbours.get(id) ?? []) {
        if (!placed.has(next) && graph.nodes.some((n) => n.id === next && n.ring === null)) {
          placed.add(next);
          queue.push(next);
        }
      }
    }
    groups.push(flowOrder(group, out));
  }

  // Groups side by side in rows, each in a cell as wide as its circle.
  const ROW_WIDTH = 900;
  const GAP = 230; // room for the side labels and the ring frames
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const group of groups) {
    const radius = group.length === 1 ? 0 : Math.max(55, (group.length * 64) / (2 * Math.PI));
    const size = radius * 2;
    if (x > 0 && x + size > ROW_WIDTH) { x = 0; y += rowHeight + GAP; rowHeight = 0; }
    const cx = x + radius;
    const cy = y + radius;
    group.forEach((id, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / group.length;
      positions.set(id, {
        x: Math.round(cx + radius * Math.cos(angle)),
        y: Math.round(cy + radius * Math.sin(angle)),
        label: group.length === 1 ? 'bottom' : sideFor(angle),
      });
    });
    x += size + GAP;
    rowHeight = Math.max(rowHeight, size);
  }
  return positions;
}

/** Orders accounts so that, where possible, each one sends to the next: arrows run round the circle. */
export function flowOrder(members: string[], out: Map<string, string[]>): string[] {
  const left = new Set(members);
  const order: string[] = [];
  let current: string | undefined = [...members].sort()[0];
  while (current) {
    order.push(current);
    left.delete(current);
    current = (out.get(current) ?? []).find((next) => left.has(next)) ?? [...left].sort()[0];
  }
  return order;
}
