import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from 'react-force-graph-2d';
import {
  buildGraphData, HoverCard, palette, stageLabel, useHighlight, useStageWidth, withAlpha,
  STAGE_HEIGHT, type CanvasProps, type GLink, type GNode,
} from './transferView.tsx';

type N = NodeObject<GNode>;
type L = LinkObject<GNode, GLink>;

export function TransferCanvas({ graph, positions, focus, accounts, selection, onSelect }: CanvasProps) {
  const fg = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const { wrap, width, pointer, trackPointer } = useStageWidth();
  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const [hoverLink, setHoverLink] = useState<string | null>(null);
  const fitted = useRef(false);
  const colors = useMemo(palette, []);

  // Graph data is rebuilt only when the graph itself changes, so hovering never restarts the physics.
  const data = useMemo(() => {
    fitted.current = false;
    return buildGraphData(graph, accounts, positions, focus) as { nodes: N[]; links: L[] };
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

  const highlight = useHighlight(graph, selection, hoverNode, hoverLink);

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
      onMouseMove={trackPointer}
      role="img"
      aria-label={stageLabel(graph)}
    >
      <ForceGraph2D<GNode, GLink>
        ref={fg}
        width={width}
        height={STAGE_HEIGHT}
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
