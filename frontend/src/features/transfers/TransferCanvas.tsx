import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from 'react-force-graph-2d';
import type { Account, TransactionStatus } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';
import { transactionStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import { loopsCount } from './loopNames.ts';
import type { TransferGraph } from './transferGraph.ts';
import type { Point } from './transferLayout.ts';
import '../../shared/ui/charts/charts.css';

export type Selection =
  | { type: 'account'; id: string }
  | { type: 'edge'; id: string }
  | { type: 'ring'; index: number }
  | { type: 'group'; index: number }
  | null;

interface Props {
  graph: TransferGraph;
  /** Starting places for the simulation, so the picture does not jump on load. */
  positions: Map<string, Point>;
  /** The person the picture is built around: pinned to the middle. */
  focus: string | null;
  accounts: Map<string, Account>;
  selection: Selection;
  onSelect: (selection: Selection) => void;
}

interface GNode { id: string; name: string; label: string; r: number; status: TransactionStatus; inGroup: boolean; inactive: boolean }
interface GLink { id: string; source: string; target: string; width: number; status: TransactionStatus; curvature: number; inLoop: boolean }
type N = NodeObject<GNode>;
type L = LinkObject<GNode, GLink>;

const HEIGHT = 600;

/** Colours of the light canvas: calm greys, colour only where there is risk or a choice. */
function palette() {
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
const withAlpha = (color: string, alpha: number) => {
  if (alpha >= 1) return color;
  if (color.startsWith('#')) {
    const n = parseInt(color.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return color.replace(/rgba\(([^)]+),\s*[\d.]+\)/, `rgba($1, ${alpha})`);
};

export function TransferCanvas({ graph, positions, focus, accounts, selection, onSelect }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const fg = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const [width, setWidth] = useState(800);
  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const [hoverLink, setHoverLink] = useState<string | null>(null);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const fitted = useRef(false);
  const colors = useMemo(palette, []);

  useEffect(() => {
    if (!wrap.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(wrap.current);
    return () => observer.disconnect();
  }, []);

  // Graph data is rebuilt only when the graph itself changes, so hovering never restarts the physics.
  const data = useMemo(() => {
    fitted.current = false;
    const maxVolume = Math.max(1, ...graph.nodes.map((n) => n.volume));
    const maxTotal = Math.max(1, ...graph.edges.map((e) => Number(e.total)));
    const inLoop = new Set(graph.rings.flatMap((r) => r.edges));
    const pairs = new Set(graph.edges.map((e) => `${e.source}>${e.target}`));
    const nodes: N[] = graph.nodes.map((node) => {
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
    const links: L[] = graph.edges.map((edge) => ({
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
  }, [graph, accounts, positions, focus]);

  useEffect(() => {
    const force = fg.current;
    if (!force) return;
    force.d3Force('charge')?.strength(-120);
    force.d3Force('link')?.distance(60);
    // Gentle pull to the middle, as in Obsidian: separate groups float near each other instead of drifting apart.
    let nodes: N[] = [];
    const gravity = Object.assign((alpha: number) => {
      for (const node of nodes) {
        node.vx = (node.vx ?? 0) - (node.x ?? 0) * 0.045 * alpha;
        node.vy = (node.vy ?? 0) - (node.y ?? 0) * 0.045 * alpha;
      }
    }, { initialize: (all: N[]) => { nodes = all; } });
    force.d3Force('gravity', gravity);
    force.d3ReheatSimulation();
  }, [data]);

  // What stands out right now: the hovered person or arrow, otherwise the selection.
  const highlight = useMemo(() => {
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

  // A chosen circle or group is brought into view.
  useEffect(() => {
    const force = fg.current;
    if (!force || !highlight.loopSelected) return;
    force.zoomToFit(500, 110, (node) => highlight.nodes.has(String(node.id)));
    // A small group would fill the screen with giant dots: stop at a comfortable closeness.
    const settle = window.setTimeout(() => { if (force.zoom() > 2.6) force.zoom(2.6, 250); }, 520);
    return () => window.clearTimeout(settle);
  }, [highlight]);

  const drawNode = useCallback((node: N, ctx: CanvasRenderingContext2D, scale: number) => {
    const id = String(node.id);
    const dim = highlight.active && !highlight.nodes.has(id) ? 0.18 : 1;
    const r = node.r;
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const fill = node.status === 'declined' ? colors.declined : node.status === 'review' || node.status === 'pending' ? colors.review : colors.node;

    // Soft glow under risky people and under whatever is in focus.
    if (dim === 1 && (node.status !== 'approved' || highlight.nodes.has(id))) {
      ctx.beginPath();
      ctx.arc(x, y, r + 5, 0, 2 * Math.PI);
      ctx.fillStyle = withAlpha(highlight.loopSelected && highlight.nodes.has(id) ? colors.accent : fill, 0.16);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = withAlpha(fill, dim);
    ctx.fill();
    if (node.inGroup || id === focus || node.inactive) {
      ctx.lineWidth = (id === focus ? 2.5 : 1.5) / Math.max(scale, 0.6);
      ctx.strokeStyle = withAlpha(id === focus ? colors.ink : node.inactive ? colors.ink3 : colors.accent, dim);
      ctx.setLineDash(node.inactive ? [2, 2] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Names appear as you zoom in, and always for people that matter at this moment.
    const show = scale >= 1.3 || id === focus || id === hoverNode || (highlight.active && highlight.nodes.has(id)) || r >= 9;
    if (!show) return;
    const size = 12 / scale;
    ctx.font = `${id === focus || id === hoverNode ? 600 : 500} ${size}px ${colors.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = withAlpha('#FBFBFD', dim);
    ctx.strokeText(node.label, x, y + r + 3 / scale);
    ctx.fillStyle = withAlpha(colors.ink, dim);
    ctx.fillText(node.label, x, y + r + 3 / scale);
  }, [colors, focus, highlight, hoverNode]);

  const linkColor = useCallback((link: L) => {
    const dim = highlight.active && !highlight.links.has(link.id) ? 0.15 : 1;
    if (highlight.loopSelected && highlight.links.has(link.id)) return colors.accent;
    const base = link.status === 'declined' ? colors.linkDeclined : link.status === 'review' || link.status === 'pending' ? colors.linkReview : colors.link;
    return dim < 1 ? withAlpha(base, 0.05) : highlight.active ? base.replace(/[\d.]+\)$/, '0.85)') : base;
  }, [colors, highlight]);

  // Money that matters moves: loops, risky transfers and the links of whoever is chosen.
  const particles = useCallback((link: L) => {
    if (highlight.active) return highlight.links.has(link.id) ? 3 : 0;
    return link.inLoop || link.status !== 'approved' ? 2 : 0;
  }, [highlight]);

  const particleColor = useCallback((link: L) => (
    highlight.loopSelected && highlight.links.has(link.id) ? colors.accent
      : link.status === 'declined' ? colors.declined : link.status === 'approved' ? colors.accent : colors.review
  ), [colors, highlight]);

  return (
    <div
      ref={wrap}
      className="transfer-canvas-wrap"
      onMouseMove={(event) => {
        const box = wrap.current?.getBoundingClientRect();
        if (box) setPointer({ x: event.clientX - box.left, y: event.clientY - box.top });
      }}
      role="img"
      aria-label={`Схема переводов: ${graph.nodes.length} счетов, ${graph.edges.length} направлений, ${loopsCount(graph.rings.length)}. Подробности о выбранном — справа.`}
    >
      <ForceGraph2D<GNode, GLink>
        ref={fg}
        width={width}
        height={HEIGHT}
        graphData={data}
        backgroundColor={colors.background}
        nodeRelSize={1}
        nodeVal={(node) => node.r * node.r}
        nodeCanvasObject={drawNode}
        nodePointerAreaPaint={(node, color, ctx) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(node.x ?? 0, node.y ?? 0, node.r + 4, 0, 2 * Math.PI);
          ctx.fill();
        }}
        linkColor={linkColor}
        linkWidth={(link) => (highlight.links.has(link.id) ? link.width + 0.8 : link.width)}
        linkCurvature="curvature"
        linkDirectionalArrowLength={(link) => (highlight.active && !highlight.links.has(link.id) ? 0 : 3.5)}
        linkDirectionalArrowRelPos={0.92}
        linkDirectionalArrowColor={linkColor}
        linkDirectionalParticles={particles}
        linkDirectionalParticleWidth={2.6}
        linkDirectionalParticleSpeed={0.006}
        linkDirectionalParticleColor={particleColor}
        linkHoverPrecision={6}
        cooldownTicks={140}
        d3VelocityDecay={0.32}
        minZoom={0.3}
        maxZoom={6}
        onEngineStop={() => {
          if (!fitted.current && !highlight.loopSelected) { fitted.current = true; fg.current?.zoomToFit(500, 60); }
        }}
        onNodeHover={(node) => { setHoverNode(node ? String(node.id) : null); setHoverLink(null); }}
        onLinkHover={(link) => { setHoverLink(link ? String(link.id) : null); }}
        onNodeClick={(node) => onSelect({ type: 'account', id: String(node.id) })}
        onLinkClick={(link) => onSelect({ type: 'edge', id: String(link.id) })}
        onBackgroundClick={() => onSelect(null)}
        onNodeDragEnd={(node) => { node.fx = node.x; node.fy = node.y; }}
      />
      {(hoverNode || hoverLink) && (
        <div className="canvas-hover" style={{ left: pointer.x, top: pointer.y }}>
          <HoverCard nodeId={hoverNode} linkId={hoverLink} graph={graph} accounts={accounts} />
        </div>
      )}
      <p className="transfer-canvas__hint">Колесо — масштаб, перетаскивание — двигать. Узел можно отвести мышью, он останется на месте.</p>
    </div>
  );
}

const statusTone: Record<TransactionStatus, string> = {
  approved: 'var(--chart-approve)', pending: 'var(--chart-review)', review: 'var(--chart-review)', declined: 'var(--chart-decline)',
};

/** What is under the pointer: a person's totals, or the transfers along one arrow. */
function HoverCard({ nodeId, linkId, graph, accounts }: { nodeId: string | null; linkId: string | null; graph: TransferGraph; accounts: Map<string, Account> }) {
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
