import cytoscape, { type Core, type ElementDefinition } from 'cytoscape';
import { useEffect, useRef, useState } from 'react';
import type { Account, TransactionStatus } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';
import { transactionStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { ChartTooltipCard } from '../../shared/ui/charts/ChartTooltip.tsx';
import { initials } from './person/personStats.ts';
import type { TransferGraph } from './transferGraph.ts';
import type { Point } from './transferLayout.ts';
import '../../shared/ui/charts/charts.css';

export type Selection = { type: 'account'; id: string } | { type: 'edge'; id: string } | { type: 'ring'; index: number } | null;

interface Props {
  graph: TransferGraph;
  /** Where each account goes; the page picks the whole-graph or the around-one-person layout. */
  positions: Map<string, Point>;
  /** The person the picture is built around, drawn larger. */
  focus: string | null;
  accounts: Map<string, Account>;
  selection: Selection;
  onSelect: (selection: Selection) => void;
}

type Hover = { x: number; y: number; kind: 'node' | 'edge'; id: string } | null;

/** Colours come from the design tokens, so the canvas matches the rest of the console. */
function token(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const shortName = (account: Account | undefined, id: string) => {
  if (!account) return id.slice(0, 8);
  const [first, last] = account.holder_name.split(' ');
  return last ? `${first} ${last[0]}.` : first;
};

/** An avatar like Apple Contacts: initials on a soft grey disc, as an SVG the canvas can paint. */
function avatar(text: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="#A3B1C9"/><stop offset="1" stop-color="#6B7B98"/></linearGradient></defs>`
    + `<circle cx="32" cy="32" r="32" fill="url(#g)"/><text x="32" y="33" text-anchor="middle" dominant-baseline="central" `
    + `font-family="-apple-system, Segoe UI, Arial, sans-serif" font-size="24" font-weight="600" fill="#fff">${text}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function elements(graph: TransferGraph, accounts: Map<string, Account>, positions: Map<string, Point>, focus: string | null): ElementDefinition[] {
  const maxVolume = Math.max(1, ...graph.nodes.map((n) => n.volume));
  const maxTotal = Math.max(1, ...graph.edges.map((e) => Number(e.total)));
  return [
    ...graph.nodes.map((node) => {
      const account = accounts.get(node.id);
      // Area follows the money: a person who moves twice as much gets a disc of twice the area.
      const size = 24 + 22 * Math.sqrt(node.volume / maxVolume);
      return {
        data: { id: node.id, label: shortName(account, node.id), size, image: avatar(initials(account?.holder_name)) },
        position: positions.get(node.id),
        classes: [
          `risk-${node.status}`,
          node.ring ? 'in-ring' : '',
          node.id === focus ? 'focus' : '',
          account && account.status !== 'active' ? 'inactive' : '',
          `label-${positions.get(node.id)?.label ?? 'bottom'}`,
        ].join(' '),
      };
    }),
    ...graph.edges.map((edge) => ({
      data: { id: edge.id, source: edge.source, target: edge.target, width: 1.5 + 5.5 * Math.sqrt(Number(edge.total) / maxTotal) },
      classes: edge.status,
    })),
  ];
}

export function TransferCanvas({ graph, positions, focus, accounts, selection, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  const [hover, setHover] = useState<Hover>(null);

  useEffect(() => {
    if (!container.current) return;
    const ink = token('--ink'); const ink3 = token('--ink-3'); const line = '#C7C7CC';
    const accent = token('--accent'); const approve = token('--chart-approve');
    const review = token('--chart-review'); const decline = token('--chart-decline');

    const instance = cytoscape({
      container: container.current,
      elements: elements(graph, accounts, positions, focus),
      minZoom: 0.2,
      maxZoom: 1.8,
      wheelSensitivity: 0.3,
      style: [
        { selector: 'node', style: {
          width: 'data(size)', height: 'data(size)', 'background-image': 'data(image)', 'background-fit': 'cover',
          'background-color': '#8E9BB3', 'border-width': 3, 'border-color': approve,
          label: 'data(label)', 'font-family': token('--font-ui'), 'font-size': 11, 'font-weight': 500, color: ink,
          'text-valign': 'bottom', 'text-margin-y': 5,
          'text-background-color': '#fff', 'text-background-opacity': 0.85, 'text-background-padding': '2px', 'text-background-shape': 'roundrectangle',
        } },
        { selector: 'node.risk-review, node.risk-pending', style: { 'border-color': review } },
        { selector: 'node.risk-declined', style: { 'border-color': decline } },
        { selector: 'node.label-top', style: { 'text-valign': 'top', 'text-margin-y': -5 } },
        { selector: 'node.label-left', style: { 'text-valign': 'center', 'text-halign': 'left', 'text-margin-x': -7, 'text-margin-y': 0 } },
        { selector: 'node.label-right', style: { 'text-valign': 'center', 'text-halign': 'right', 'text-margin-x': 7, 'text-margin-y': 0 } },
        { selector: 'node.focus', style: { 'font-size': 13, 'font-weight': 700, 'underlay-color': accent, 'underlay-opacity': 0.12, 'underlay-padding': 10, 'underlay-shape': 'ellipse' } },
        { selector: 'node.inactive', style: { 'border-style': 'dashed', color: ink3 } },
        { selector: 'edge', style: {
          width: 'data(width)', 'line-color': line, 'target-arrow-color': line, 'target-arrow-shape': 'triangle',
          'arrow-scale': 0.9, 'curve-style': 'bezier', 'control-point-step-size': 36, opacity: 0.9,
        } },
        { selector: 'edge.review, edge.pending', style: { 'line-color': review, 'target-arrow-color': review } },
        { selector: 'edge.declined', style: { 'line-color': decline, 'target-arrow-color': decline, 'line-style': 'dashed', 'line-dash-pattern': [6, 4] } },
        // Hover: the person or transfer and its direct links stay, the rest steps back.
        { selector: '.dim', style: { opacity: 0.12 } },
        // A chosen ring: its loop drawn in the accent, everything else steps back.
        { selector: '.faded', style: { opacity: 0.12 } },
        { selector: 'edge.loop', style: { 'line-color': accent, 'target-arrow-color': accent, width: 4, 'z-index': 10, 'line-style': 'solid', opacity: 1 } },
        { selector: 'node.loop', style: { 'border-color': accent, 'border-width': 4 } },
        { selector: 'node:selected', style: { 'border-color': ink, 'border-width': 4, 'overlay-opacity': 0 } },
        { selector: 'edge:selected', style: { 'line-color': ink, 'target-arrow-color': ink, opacity: 1, 'overlay-opacity': 0 } },
      ],
      layout: { name: 'preset', fit: true, padding: 48 },
    });

    instance.on('tap', 'node', (event) => select.current({ type: 'account', id: event.target.id() }));
    instance.on('tap', 'edge', (event) => select.current({ type: 'edge', id: event.target.id() }));
    instance.on('tap', (event) => { if (event.target === instance) select.current(null); });

    instance.on('mouseover', 'node', (event) => {
      const node = event.target;
      instance.elements().difference(node.closedNeighborhood()).addClass('dim');
      const at = node.renderedPosition();
      setHover({ x: at.x, y: at.y - node.renderedHeight() / 2, kind: 'node', id: node.id() });
    });
    instance.on('mouseover', 'edge', (event) => {
      const edge = event.target;
      instance.elements().difference(edge.union(edge.connectedNodes())).addClass('dim');
      const at = edge.renderedMidpoint();
      setHover({ x: at.x, y: at.y, kind: 'edge', id: edge.id() });
    });
    instance.on('mouseout', 'node, edge', () => { instance.elements().removeClass('dim'); setHover(null); });
    instance.on('viewport', () => setHover(null));

    cy.current = instance;
    // The picture is rebuilt (another person, period or filter): whatever was hovered is gone.
    return () => { instance.destroy(); cy.current = null; setHover(null); };
  }, [graph, accounts, positions, focus]);

  // Keep the canvas highlight in step with a selection made in the side lists.
  useEffect(() => {
    const instance = cy.current;
    if (!instance) return;
    instance.elements().unselect().removeClass('faded loop');
    if (!selection) return;
    let element;
    if (selection.type === 'ring') {
      const ring = graph.rings.find((r) => r.index === selection.index);
      if (!ring) return;
      const ids = new Set([...ring.members, ...ring.edges]);
      element = instance.elements().filter((e) => ids.has(e.id()));
      element.addClass('loop');
      instance.elements().difference(element).addClass('faded');
    } else {
      element = instance.getElementById(selection.id);
      if (element.nonempty()) element.select();
    }
    if (element.nonempty() && selection.type !== 'account') {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // A ring is brought close enough to read; an arrow is just centred.
      const view = selection.type === 'ring' ? { fit: { eles: element, padding: 70 } } : { center: { eles: element } };
      instance.animate(view, { duration: reduced ? 0 : 200 });
    }
  }, [selection, graph]);

  return (
    <div className="transfer-canvas-wrap">
      <div
        ref={container}
        className="transfer-canvas"
        role="img"
        aria-label={`Схема переводов: ${graph.nodes.length} счетов, ${graph.edges.length} направлений, колец: ${graph.rings.length}. Список колец и данные выбранного счёта — справа.`}
      />
      {hover && <HoverCard hover={hover} graph={graph} accounts={accounts} />}
    </div>
  );
}

const statusTone: Record<TransactionStatus, string> = {
  approved: 'var(--chart-approve)', pending: 'var(--chart-review)', review: 'var(--chart-review)', declined: 'var(--chart-decline)',
};

/** What is under the pointer: a person's totals, or the transfers along one arrow. */
function HoverCard({ hover, graph, accounts }: { hover: NonNullable<Hover>; graph: TransferGraph; accounts: Map<string, Account> }) {
  const name = (id: string) => accounts.get(id)?.holder_name ?? id.slice(0, 8);
  let card;
  if (hover.kind === 'node') {
    const out = graph.edges.filter((e) => e.source === hover.id);
    const incoming = graph.edges.filter((e) => e.target === hover.id);
    const sum = (list: typeof out) => list.reduce((total, e) => total + Number(e.total), 0);
    const node = graph.nodes.find((n) => n.id === hover.id);
    const tenge = (value: number) => `${Math.round(value).toLocaleString('ru-RU')} ₸`;
    card = (
      <ChartTooltipCard
        title={name(hover.id)}
        rows={[
          { color: 'var(--chart-accent)', label: `Отправил, ${out.length} ${plural(out.length, ['получателю', 'получателям', 'получателям'])}`, value: tenge(sum(out)) },
          { color: 'var(--chart-approve)', label: `Получил, от ${incoming.length}`, value: tenge(sum(incoming)) },
        ]}
        footer={node?.rings.length ? `В ${node.rings.length} ${plural(node.rings.length, ['кольце', 'кольцах', 'кольцах'])}. Нажмите для подробностей` : 'Нажмите для подробностей'}
      />
    );
  } else {
    const edge = graph.edges.find((e) => e.id === hover.id);
    if (!edge) return null;
    card = (
      <ChartTooltipCard
        title={`${name(edge.source)} → ${name(edge.target)}`}
        rows={[
          { label: `${edge.count} ${plural(edge.count, ['перевод', 'перевода', 'переводов'])}`, value: formatMoney(edge.total, edge.currency) },
          { color: statusTone[edge.status], label: 'Худший статус', value: transactionStatusLabel[edge.status] },
        ]}
      />
    );
  }
  return <div className="canvas-hover" style={{ left: hover.x, top: hover.y }}>{card}</div>;
}
