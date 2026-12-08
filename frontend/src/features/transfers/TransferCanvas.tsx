import cytoscape, { type Core, type ElementDefinition } from 'cytoscape';
import { useEffect, useRef } from 'react';
import type { Account } from '../../shared/api/types.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import type { TransferGraph } from './transferGraph.ts';
import type { Point } from './transferLayout.ts';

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

/** Colours come from the design tokens, so the canvas matches the rest of the console. */
function token(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const shortName = (account: Account | undefined, id: string) => {
  if (!account) return id.slice(0, 8);
  const [first, last] = account.holder_name.split(' ');
  return last ? `${first} ${last[0]}.` : first;
};

function elements(graph: TransferGraph, accounts: Map<string, Account>, positions: Map<string, Point>, focus: string | null): ElementDefinition[] {
  const maxCount = Math.max(1, ...graph.edges.map((e) => e.count));
  return [
    ...graph.nodes.map((node) => {
      const account = accounts.get(node.id);
      return {
        data: { id: node.id, label: shortName(account, node.id) },
        position: positions.get(node.id),
        classes: [
          node.ring ? 'in-ring' : '',
          node.id === focus ? 'focus' : '',
          account && account.status !== 'active' ? 'inactive' : '',
          `label-${positions.get(node.id)?.label ?? 'bottom'}`,
        ].join(' '),
      };
    }),
    ...graph.edges.map((edge) => ({
      data: {
        id: edge.id, source: edge.source, target: edge.target,
        width: 1 + 3 * Math.sqrt(edge.count / maxCount),
        label: edge.count > 1 ? `${edge.count}×` : '',
        title: formatMoney(edge.total, edge.currency),
      },
      classes: edge.status,
    })),
  ];
}

export function TransferCanvas({ graph, positions, focus, accounts, selection, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!container.current) return;
    const ink = token('--ink'); const ink3 = token('--ink-3'); const line = token('--line-strong');
    const accent = token('--accent'); const review = token('--review'); const decline = token('--decline');

    const instance = cytoscape({
      container: container.current,
      elements: elements(graph, accounts, positions, focus),
      minZoom: 0.2,
      maxZoom: 1.8,
      wheelSensitivity: 0.3,
      style: [
        { selector: 'node', style: {
          width: 14, height: 14, 'background-color': '#fff', 'border-width': 2, 'border-color': ink3,
          label: 'data(label)', 'font-family': token('--font-ui'), 'font-size': 10, color: ink,
          'text-valign': 'bottom', 'text-margin-y': 4,
        } },
        { selector: 'node.label-top', style: { 'text-valign': 'top', 'text-margin-y': -4 } },
        { selector: 'node.label-left', style: { 'text-valign': 'center', 'text-halign': 'left', 'text-margin-x': -6, 'text-margin-y': 0 } },
        { selector: 'node.label-right', style: { 'text-valign': 'center', 'text-halign': 'right', 'text-margin-x': 6, 'text-margin-y': 0 } },
        { selector: 'node.in-ring', style: { 'border-color': accent, 'background-color': token('--accent-wash') } },
        { selector: 'node.focus', style: { width: 26, height: 26, 'border-width': 3, 'border-color': ink, 'font-size': 12, 'font-weight': 700 } },
        { selector: 'node.inactive', style: { 'border-style': 'dashed', color: ink3 } },
        { selector: 'edge', style: {
          width: 'data(width)', 'line-color': line, 'target-arrow-color': line, 'target-arrow-shape': 'triangle',
          'arrow-scale': 0.8, 'curve-style': 'bezier', label: 'data(label)', 'font-size': 9, color: ink3,
          'text-background-color': '#fff', 'text-background-opacity': 1, 'text-background-padding': '1px',
        } },
        { selector: 'edge.review', style: { 'line-color': review, 'target-arrow-color': review } },
        { selector: 'edge.declined', style: { 'line-color': decline, 'target-arrow-color': decline, 'line-style': 'dashed' } },
        // A chosen ring: its loop drawn in the accent, everything else steps back.
        { selector: '.faded', style: { opacity: 0.15 } },
        { selector: 'edge.loop', style: { 'line-color': accent, 'target-arrow-color': accent, width: 3, 'z-index': 10, 'line-style': 'solid' } },
        { selector: 'node.loop', style: { 'border-color': accent, 'border-width': 3, 'background-color': token('--accent-wash') } },
        { selector: ':selected', style: { 'overlay-color': accent, 'overlay-opacity': 0.12, 'overlay-padding': 6 } },
        { selector: 'node:selected', style: { 'border-color': ink, 'border-width': 3 } },
        { selector: 'edge:selected', style: { 'line-color': ink, 'target-arrow-color': ink } },
      ],
      layout: { name: 'preset', fit: true, padding: 40 },
    });

    instance.on('tap', 'node', (event) => select.current({ type: 'account', id: event.target.id() }));
    instance.on('tap', 'edge', (event) => select.current({ type: 'edge', id: event.target.id() }));
    instance.on('tap', (event) => { if (event.target === instance) select.current(null); });
    cy.current = instance;
    return () => { instance.destroy(); cy.current = null; };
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
    if (element.nonempty()) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // A ring is brought close enough to read; an account or an arrow is just centred.
      const view = selection.type === 'ring' ? { fit: { eles: element, padding: 60 } } : { center: { eles: element } };
      instance.animate(view, { duration: reduced ? 0 : 200 });
    }
  }, [selection, graph]);

  return (
    <div
      ref={container}
      className="transfer-canvas"
      role="img"
      aria-label={`Схема переводов: ${graph.nodes.length} счетов, ${graph.edges.length} направлений, колец: ${graph.rings.length}. Список колец и данные выбранного счёта — справа.`}
    />
  );
}
