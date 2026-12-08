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
 * circles in the order the money moves, so a loop looks like a loop. Accounts
 * that trade with ring accounts sit just outside those circles, next to the
 * people they deal with; the rest form their own small circles per group.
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

  const inRing = new Set(groups.flat());
  const placed = new Set(inRing);
  // Accounts that trade with a ring account are placed next to it later, not in a group of their own.
  const satellites = new Set(graph.nodes.filter((n) => !inRing.has(n.id) && [...(neighbours.get(n.id) ?? [])].some((m) => inRing.has(m))).map((n) => n.id));
  for (const node of graph.nodes) {
    if (placed.has(node.id) || satellites.has(node.id)) continue;
    // Accounts outside rings, grouped by who they trade with (ignoring ring accounts).
    const group: string[] = [];
    const queue = [node.id];
    placed.add(node.id);
    while (queue.length) {
      const id = queue.shift()!;
      group.push(id);
      for (const next of neighbours.get(id) ?? []) {
        if (!placed.has(next) && !satellites.has(next) && graph.nodes.some((n) => n.id === next && n.ring === null)) {
          placed.add(next);
          queue.push(next);
        }
      }
    }
    groups.push(flowOrder(group, out));
  }

  // Groups side by side in rows, each in a cell as wide as its circle. Rows are
  // about as wide as the whole picture is tall, so it fills the canvas instead of a thin strip.
  const GAP = 230; // room for the side labels and the satellites around a circle
  const radiusOf = (group: string[]) => (group.length === 1 ? 0 : Math.max(55, (group.length * 64) / (2 * Math.PI)));
  const totalWidth = groups.reduce((sum, g) => sum + radiusOf(g) * 2 + GAP, 0);
  const ROW_WIDTH = Math.max(...groups.map((g) => radiusOf(g) * 2), totalWidth / Math.max(1, Math.ceil(Math.sqrt(groups.length / 1.6))));
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  const centreOf = new Map<string, { x: number; y: number }>();
  for (const group of groups) {
    const radius = radiusOf(group);
    const size = radius * 2;
    if (x > 0 && x + size > ROW_WIDTH) { x = 0; y += rowHeight + GAP * 0.7; rowHeight = 0; }
    const cx = x + radius;
    const cy = y + radius;
    for (const id of group) centreOf.set(id, { x: cx, y: cy });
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

  placeSatellites([...satellites].sort(), neighbours, positions, centreOf);
  return positions;
}

/**
 * Puts each satellite outside the circle of the people it trades with, in the
 * direction away from that circle's centre, turning a little at a time until
 * it no longer sits on top of someone.
 */
function placeSatellites(
  ids: string[], neighbours: Map<string, Set<string>>, positions: Map<string, Point>, centreOf: Map<string, { x: number; y: number }>,
) {
  const MIN_GAP = 64;
  const DISTANCE = 110;
  let left = ids.filter((id) => !positions.has(id));
  while (left.length) {
    // Most connected first: they anchor the others.
    left.sort((a, b) => placedCount(b) - placedCount(a) || a.localeCompare(b));
    const id = left[0];
    const anchors = [...(neighbours.get(id) ?? [])].filter((m) => positions.has(m));
    const at = anchors.length
      ? { x: avg(anchors.map((m) => positions.get(m)!.x)), y: avg(anchors.map((m) => positions.get(m)!.y)) }
      : { x: 0, y: maxY() + 140 };
    const centre = anchors.length ? (centreOf.get(anchors[0]) ?? { x: at.x, y: at.y - 1 }) : { x: at.x, y: at.y - 1 };
    let angle = Math.atan2(at.y - centre.y, at.x - centre.x);
    if (!Number.isFinite(angle) || (at.x === centre.x && at.y === centre.y)) angle = Math.PI / 2;
    let spot = { x: at.x + DISTANCE * Math.cos(angle), y: at.y + DISTANCE * Math.sin(angle) };
    for (let turn = 1; turn < 24 && crowded(spot); turn += 1) {
      const step = Math.ceil(turn / 2) * (turn % 2 ? 1 : -1) * (Math.PI / 10);
      const reach = DISTANCE + 25 * Math.floor(turn / 6);
      spot = { x: at.x + reach * Math.cos(angle + step), y: at.y + reach * Math.sin(angle + step) };
    }
    const outward = Math.atan2(spot.y - at.y, spot.x - at.x);
    positions.set(id, { x: Math.round(spot.x), y: Math.round(spot.y), label: sideFor(outward) });
    centreOf.set(id, centre);
    left = left.slice(1);
  }

  function placedCount(id: string) { return [...(neighbours.get(id) ?? [])].filter((m) => positions.has(m)).length; }
  function crowded(spot: { x: number; y: number }) {
    for (const p of positions.values()) if (Math.hypot(p.x - spot.x, p.y - spot.y) < MIN_GAP) return true;
    return false;
  }
  function maxY() { return Math.max(0, ...[...positions.values()].map((p) => p.y)); }
}

const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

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

/**
 * Layout around one person: them in the middle, the people they deal with on a
 * circle around (members of a ring next to each other), the second step on an
 * outer circle, each placed towards the people it is linked to.
 */
export function layoutEgo(graph: TransferGraph, centre: string, distance: Map<string, number>): Map<string, Point> {
  const positions = new Map<string, Point>([[centre, { x: 0, y: 0, label: 'bottom' }]]);
  const out = new Map<string, string[]>();
  const links = new Map<string, string[]>();
  for (const edge of graph.edges) {
    out.set(edge.source, [...(out.get(edge.source) ?? []), edge.target]);
    links.set(edge.source, [...(links.get(edge.source) ?? []), edge.target]);
    links.set(edge.target, [...(links.get(edge.target) ?? []), edge.source]);
  }

  const first = graph.nodes.filter((n) => distance.get(n.id) === 1).map((n) => n.id);
  const ordered = flowOrder(first, out);
  const r1 = Math.max(170, (ordered.length * 78) / (2 * Math.PI));
  const angleOf = new Map<string, number>();
  ordered.forEach((id, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(ordered.length, 1);
    angleOf.set(id, angle);
    positions.set(id, { x: Math.round(r1 * Math.cos(angle)), y: Math.round(r1 * Math.sin(angle)), label: sideFor(angle) });
  });

  // Outer circle: each person goes towards the average direction of its inner links, then they are spread apart.
  const second = graph.nodes.filter((n) => distance.get(n.id) === 2).map((n) => {
    const inner = (links.get(n.id) ?? []).filter((id) => angleOf.has(id));
    const x = inner.reduce((sum, id) => sum + Math.cos(angleOf.get(id)!), 0);
    const y = inner.reduce((sum, id) => sum + Math.sin(angleOf.get(id)!), 0);
    return { id: n.id, want: Math.atan2(y, x) };
  }).sort((a, b) => a.want - b.want);
  const r2 = r1 + 170;
  const gap = Math.min(80 / r2, (2 * Math.PI) / Math.max(second.length, 1));
  let previous = -Infinity;
  for (const item of second) {
    const angle = Math.max(item.want, previous + gap);
    previous = angle;
    positions.set(item.id, { x: Math.round(r2 * Math.cos(angle)), y: Math.round(r2 * Math.sin(angle)), label: sideFor(angle) });
  }
  return positions;
}
