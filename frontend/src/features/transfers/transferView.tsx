import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { Account, TransactionStatus } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';
import { transactionStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import { loopsCount } from './loopNames.ts';
import type { TransferGraph } from './transferGraph.ts';
import type { Point } from './transferLayout.ts';
import '../../shared/ui/charts/charts.css';

// What the flat and the 3D view of the transfers share: data, colours, highlight and the hover card.

export type Selection =
  | { type: 'account'; id: string }
  | { type: 'edge'; id: string }
  | { type: 'ring'; index: number }
  | { type: 'group'; index: number }
  | null;

export interface CanvasProps {
  graph: TransferGraph;
  /** Starting places for the simulation, so the picture does not jump on load. */
  positions: Map<string, Point>;
  /** The person the picture is built around: pinned to the middle. */
  focus: string | null;
  accounts: Map<string, Account>;
  selection: Selection;
  onSelect: (selection: Selection) => void;
}

export interface GNode { id: string; name: string; label: string; r: number; status: TransactionStatus; inGroup: boolean; inactive: boolean; x?: number; y?: number; fx?: number; fy?: number }
export interface GLink { id: string; source: string; target: string; width: number; status: TransactionStatus; curvature: number; inLoop: boolean }

export const STAGE_HEIGHT = 600;

export const stageLabel = (graph: TransferGraph) =>
  `Схема переводов: ${graph.nodes.length} счетов, ${graph.edges.length} направлений, ${loopsCount(graph.rings.length)}. Подробности о выбранном — под схемой.`;

/** Colours of the light canvas: calm greys, colour only where there is risk or a choice. */
export function palette() {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    background: '#FBFBFD',
    node: '#9AA3B5',
    review: token('--chart-review', '#F0A23B'),
    declined: token('--chart-decline', '#E2554D'),
    accent: token('--chart-accent', '#3D6FD6'),
    ink: token('--ink', '#1D1D1F'),
    ink3: token('--ink-3', '#6E6E73'),
    font: token('--font-ui', 'sans-serif'),
    link: 'rgba(60, 60, 67, 0.2)',
    linkReview: 'rgba(240, 162, 59, 0.75)',
    linkDeclined: 'rgba(226, 85, 77, 0.7)',
  };
}

const shortName = (account: Account | undefined, id: string) => {
  if (!account) return id.slice(0, 8);
  const [first, last] = account.holder_name.split(' ');
  return last ? `${first} ${last[0]}.` : first;
};

/** Light alpha for everything that is not in focus right now. */
export const withAlpha = (color: string, alpha: number) => {
  if (alpha >= 1) return color;
  if (color.startsWith('#')) {
    const n = parseInt(color.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return color.replace(/rgba\(([^)]+),\s*[\d.]+\)/, `rgba($1, ${alpha})`);
};

/** The width of the drawing and where the pointer is over it. */
export function useStageWidth() {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (!wrap.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(wrap.current);
    return () => observer.disconnect();
  }, []);
  const trackPointer = useCallback((event: MouseEvent) => {
    const box = wrap.current?.getBoundingClientRect();
    if (box) setPointer({ x: event.clientX - box.left, y: event.clientY - box.top });
  }, []);
  return { wrap, width, pointer, trackPointer };
}

export function buildGraphData(graph: TransferGraph, accounts: Map<string, Account>, positions: Map<string, Point>, focus: string | null) {
  const maxVolume = Math.max(1, ...graph.nodes.map((n) => n.volume));
  const maxTotal = Math.max(1, ...graph.edges.map((e) => Number(e.total)));
  const inLoop = new Set(graph.rings.flatMap((r) => r.edges));
  const pairs = new Set(graph.edges.map((e) => `${e.source}>${e.target}`));
  const nodes = graph.nodes.map((node): GNode => {
    const account = accounts.get(node.id);
    const start = positions.get(node.id);
    const pinned = node.id === focus;
    return {
      id: node.id,
      name: account?.holder_name ?? node.id.slice(0, 8),
      label: shortName(account, node.id),
      r: 3.5 + 8 * Math.sqrt(node.volume / maxVolume),
      status: node.status,
      inGroup: node.rings.length > 0,
      inactive: Boolean(account && account.status !== 'active'),
      x: start ? start.x * 0.55 : undefined,
      y: start ? start.y * 0.55 : undefined,
      ...(pinned ? { fx: 0, fy: 0 } : {}),
    };
  });
  const links = graph.edges.map((edge): GLink => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    width: 0.6 + 2.6 * Math.sqrt(Number(edge.total) / maxTotal),
    status: edge.status,
    // Transfers both ways between two people become two separate arcs.
    curvature: pairs.has(`${edge.target}>${edge.source}`) ? 0.22 : 0,
    inLoop: inLoop.has(edge.id),
  }));
  return { nodes, links };
}

export function useHighlight(graph: TransferGraph, selection: Selection, hoverNode: string | null, hoverLink: string | null) {
  // What stands out right now: the hovered person or arrow, otherwise the selection.
  return useMemo(() => {
    const nodes = new Set<string>();
    const links = new Set<string>();
    const around = (id: string) => {
      nodes.add(id);
      for (const e of graph.edges) {
        if (e.source === id || e.target === id) { links.add(e.id); nodes.add(e.source); nodes.add(e.target); }
      }
    };
    const loops = (indices: number[]) => {
      for (const index of indices) {
        const ring = graph.rings.find((r) => r.index === index);
        ring?.members.forEach((m) => nodes.add(m));
        ring?.edges.forEach((e) => links.add(e));
      }
    };
    if (hoverNode) around(hoverNode);
    else if (hoverLink) {
      const edge = graph.edges.find((e) => e.id === hoverLink);
      if (edge) { links.add(edge.id); nodes.add(edge.source); nodes.add(edge.target); }
    } else if (selection?.type === 'account') around(selection.id);
    else if (selection?.type === 'edge') {
      const edge = graph.edges.find((e) => e.id === selection.id);
      if (edge) { links.add(edge.id); nodes.add(edge.source); nodes.add(edge.target); }
    } else if (selection?.type === 'ring') loops([selection.index]);
    else if (selection?.type === 'group') loops(graph.groups.find((g) => g.index === selection.index)?.loops ?? []);
    const loopSelected = selection?.type === 'ring' || selection?.type === 'group';
    return { nodes, links, active: nodes.size > 0, loopSelected: loopSelected && !hoverNode && !hoverLink };
  }, [graph, hoverNode, hoverLink, selection]);
}

const statusTone: Record<TransactionStatus, string> = {
  approved: 'var(--chart-approve)', pending: 'var(--chart-review)', review: 'var(--chart-review)', declined: 'var(--chart-decline)',
};

/** What is under the pointer: a person's totals, or the transfers along one arrow. */
export function HoverCard({ nodeId, linkId, graph, accounts }: { nodeId: string | null; linkId: string | null; graph: TransferGraph; accounts: Map<string, Account> }) {
  const name = (id: string) => accounts.get(id)?.holder_name ?? id.slice(0, 8);
  if (nodeId) {
    const out = graph.edges.filter((e) => e.source === nodeId);
    const incoming = graph.edges.filter((e) => e.target === nodeId);
    const sum = (list: typeof out) => list.reduce((total, e) => total + Number(e.total), 0);
    const node = graph.nodes.find((n) => n.id === nodeId);
    const tenge = (value: number) => `${Math.round(value).toLocaleString('ru-RU')} ₸`;
    return (
      <ChartTooltipCard
        title={name(nodeId)}
        rows={[
          { color: 'var(--chart-accent)', label: `Отправил, ${out.length} ${plural(out.length, ['получателю', 'получателям', 'получателям'])}`, value: tenge(sum(out)) },
          { color: 'var(--chart-approve)', label: `Получил, от ${incoming.length}`, value: tenge(sum(incoming)) },
        ]}
        footer={node?.rings.length ? `Участвует в ${node.rings.length} ${plural(node.rings.length, ['круге', 'кругах', 'кругах'])}. Нажмите для подробностей` : 'Нажмите для подробностей'}
      />
    );
  }
  const edge = graph.edges.find((e) => e.id === linkId);
  if (!edge) return null;
  return (
    <ChartTooltipCard
      title={`${name(edge.source)} → ${name(edge.target)}`}
      rows={[
        { label: `${edge.count} ${plural(edge.count, ['перевод', 'перевода', 'переводов'])}`, value: formatMoney(edge.total, edge.currency) },
        { color: statusTone[edge.status], label: 'Худший статус', value: transactionStatusLabel[edge.status] },
      ]}
    />
  );
}
