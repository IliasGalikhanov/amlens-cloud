import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph3D, { type ForceGraphMethods } from 'react-force-graph-3d';
import * as THREE from 'three';
import {
  buildGraphData, HoverCard, palette, stageLabel, useHighlight, useStageWidth, withAlpha,
  STAGE_HEIGHT, type CanvasProps, type GLink, type GNode,
} from './transferView.tsx';

type N = GNode & { x?: number; y?: number; z?: number; vx?: number; vy?: number; vz?: number; fx?: number; fy?: number; fz?: number };
interface Drawn { group: THREE.Group; ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>; label: THREE.Sprite; ring?: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial> }

/** A steady depth from the id, so the same people stand in the same places on every load. */
function depthOf(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return ((hash >>> 0) % 1000) / 1000 - 0.5;
}

function textSprite(text: string, ink: string, background: string, font: string) {
  const size = 44;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `600 ${size}px ${font}`;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 16;
  canvas.height = size + 20;
  ctx.font = `600 ${size}px ${font}`;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 8;
  ctx.strokeStyle = background;
  ctx.strokeText(text, 8, canvas.height / 2);
  ctx.fillStyle = ink;
  ctx.fillText(text, 8, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }));
  // A name is readable even when another ball stands in front of it.
  sprite.renderOrder = 10;
  sprite.scale.set((canvas.width / canvas.height) * 8, 8, 1);
  return sprite;
}

function release({ ball, label, ring }: Drawn) {
  ball.geometry.dispose();
  ball.material.dispose();
  label.material.map?.dispose();
  label.material.dispose();
  ring?.geometry.dispose();
  ring?.material.dispose();
}

/** The same graph as TransferCanvas with room to breathe: loops that cross on paper come apart in depth. */
export function TransferCanvas3D({ graph, positions, focus, accounts, selection, onSelect }: CanvasProps) {
  const fg = useRef<ForceGraphMethods<N, GLink> | undefined>(undefined);
  const { wrap, width, pointer, trackPointer } = useStageWidth();
  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const [hoverLink, setHoverLink] = useState<string | null>(null);
  const colors = useMemo(palette, []);
  const highlight = useHighlight(graph, selection, hoverNode, hoverLink);
  const fitted = useRef(false);
  const still = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  const data = useMemo(() => {
    fitted.current = false;
    const { nodes, links } = buildGraphData(graph, accounts, positions, focus);
    return {
      nodes: nodes.map((node): N => ({ ...node, y: node.y === undefined ? undefined : -node.y, z: depthOf(node.id) * 160, ...(node.id === focus ? { fx: 0, fy: 0, fz: 0 } : {}) })),
      links,
    };
  }, [graph, accounts, positions, focus]);

  // One object per person, made once; a highlight only changes its colours.
  const drawn = useMemo(() => new Map(data.nodes.map((node): [string, Drawn] => {
    const group = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(node.r, 24, 16), new THREE.MeshStandardMaterial({ roughness: 0.5, transparent: true }));
    const label = textSprite(node.label, colors.ink, colors.background, colors.font);
    label.position.y = -node.r - 5;
    group.add(ball, label);
    let ring: Drawn['ring'];
    if (node.inGroup || node.id === focus) {
      ring = new THREE.Mesh(
        new THREE.TorusGeometry(node.r + 2, node.id === focus ? 0.7 : 0.4, 8, 40),
        new THREE.MeshBasicMaterial({ color: node.id === focus ? colors.ink : colors.accent, transparent: true }),
      );
      // The ring always faces the viewer, as a halo, whichever way the picture is turned.
      ring.onBeforeRender = function turn(_renderer, _scene, camera) { this.quaternion.copy(camera.quaternion); this.updateMatrixWorld(); };
      group.add(ring);
    }
    return [node.id, { group, ball, label, ring }];
  })), [data, focus, colors]);
  useEffect(() => () => drawn.forEach(release), [drawn]);

  useEffect(() => {
    for (const node of data.nodes) {
      const item = drawn.get(node.id);
      if (!item) continue;
      const lit = !highlight.active || highlight.nodes.has(node.id);
      item.ball.material.color.set(node.status === 'declined' ? colors.declined : node.status === 'approved' ? colors.node : colors.review);
      // A blocked or closed account is half transparent, as the dashed outline in the flat view.
      item.ball.material.opacity = (lit ? 1 : 0.15) * (node.inactive ? 0.5 : 1);
      if (item.ring) item.ring.material.opacity = lit ? 1 : 0.1;
      // Names of everyone at once would hide the picture: show those that matter now.
      item.label.visible = highlight.active ? lit : node.r >= 6 || node.inGroup || node.id === focus;
    }
  }, [data, drawn, highlight, colors, focus]);

  useEffect(() => {
    const force = fg.current;
    if (!force) return;
    force.d3Force('charge')?.strength(-120);
    force.d3Force('link')?.distance(60);
    let nodes: N[] = [];
    // The same gentle pull to the middle as in the flat view.
    force.d3Force('gravity', Object.assign((alpha: number) => {
      for (const node of nodes) {
        node.vx = (node.vx ?? 0) - (node.x ?? 0) * 0.045 * alpha;
        node.vy = (node.vy ?? 0) - (node.y ?? 0) * 0.045 * alpha;
        node.vz = (node.vz ?? 0) - (node.z ?? 0) * 0.045 * alpha;
      }
    }, { initialize: (all: N[]) => { nodes = all; } }));
    force.d3ReheatSimulation();
  }, [data]);

  const fit = useCallback((filter?: (node: N) => boolean) => { fg.current?.zoomToFit(still ? 0 : 500, 40, filter); }, [still]);
  useEffect(() => {
    if (highlight.loopSelected) fit((node) => highlight.nodes.has(node.id));
  }, [highlight, fit]);

  const linkColor = useCallback((link: GLink) => {
    const lit = highlight.links.has(link.id);
    if (highlight.loopSelected && lit) return colors.accent;
    const base = link.status === 'declined' ? colors.declined : link.status === 'approved' ? '#7C8598' : colors.review;
    return withAlpha(base, highlight.active ? (lit ? 1 : 0.06) : link.status === 'approved' ? 0.45 : 0.85);
  }, [colors, highlight]);
  const particles = useCallback((link: GLink) => {
    if (still) return 0;
    if (highlight.active) return highlight.links.has(link.id) ? 3 : 0;
    return link.inLoop || link.status !== 'approved' ? 2 : 0;
  }, [highlight, still]);
  const particleColor = useCallback((link: GLink) => (
    highlight.loopSelected && highlight.links.has(link.id) ? colors.accent
      : link.status === 'declined' ? colors.declined : link.status === 'approved' ? colors.accent : colors.review
  ), [colors, highlight]);

  return (
    <div ref={wrap} className="transfer-canvas-wrap" onMouseMove={trackPointer} role="img" aria-label={stageLabel(graph)}>
      <ForceGraph3D<GNode, GLink>
        ref={fg}
        width={width}
        height={STAGE_HEIGHT}
        controlType="orbit"
        graphData={data}
        backgroundColor={colors.background}
        showNavInfo={false}
        nodeThreeObject={(node: N) => drawn.get(node.id)?.group ?? new THREE.Group()}
        linkColor={linkColor}
        linkOpacity={1}
        linkWidth={(link) => (highlight.links.has(link.id) ? link.width + 0.6 : link.width * 0.6)}
        linkCurvature="curvature"
        linkDirectionalArrowLength={(link) => (highlight.active && !highlight.links.has(link.id) ? 0 : 5)}
        linkDirectionalArrowRelPos={0.9}
        linkDirectionalArrowColor={linkColor}
        linkDirectionalParticles={particles}
        linkDirectionalParticleWidth={2.4}
        linkDirectionalParticleSpeed={0.006}
        linkDirectionalParticleColor={particleColor}
        warmupTicks={still ? 140 : 0}
        cooldownTicks={still ? 0 : 140}
        d3VelocityDecay={0.32}
        onEngineStop={() => { if (!fitted.current && !highlight.loopSelected) { fitted.current = true; fit(); } }}
        onNodeHover={(node) => { setHoverNode(node ? String(node.id) : null); setHoverLink(null); }}
        onLinkHover={(link) => { setHoverLink(link ? String(link.id) : null); }}
        onNodeClick={(node) => onSelect({ type: 'account', id: String(node.id) })}
        onLinkClick={(link) => onSelect({ type: 'edge', id: String(link.id) })}
        onBackgroundClick={() => onSelect(null)}
        onNodeDragEnd={(node) => { node.fx = node.x; node.fy = node.y; node.fz = node.z; }}
      />
      {(hoverNode || hoverLink) && (
        <div className="canvas-hover" style={{ left: pointer.x, top: pointer.y }}>
          <HoverCard nodeId={hoverNode} linkId={hoverLink} graph={graph} accounts={accounts} />
        </div>
      )}
      <button type="button" className="button transfer-canvas__fit" onClick={() => fit()}>Вся схема в кадре</button>
      <p className="transfer-canvas__hint">Потяните фон, чтобы повернуть. Колесо — масштаб, правая кнопка — сдвиг.</p>
    </div>
  );
}
