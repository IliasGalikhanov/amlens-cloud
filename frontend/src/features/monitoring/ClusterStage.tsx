import { useEffect, useMemo, useRef, useState } from 'react';
import type { Monitoring } from '../../shared/api/monitoring.ts';
import { ClusterRenderer, type Found } from './clusterRenderer.ts';
import { buildScene, CADDY, DATABASE, INTERNET, litPods, type ClusterScene, type Picked } from './clusterScene.ts';
import { formatRps, formatSeconds, formatShare, podState, poolPeak, serviceHealth, shortNode } from './monitoring.ts';

interface Props {
  data: Monitoring;
  picked: Picked;
  /** Must keep its identity between renders. */
  onPick: (picked: Picked) => void;
}

/** The pipes and the cluster with the camera buttons. All they show is also in the panel and in the tables below. */
export function ClusterStage({ data, picked, onPick }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ClusterRenderer | null>(null);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hover, setHover] = useState<{ found: NonNullable<Found>; x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const scene = useMemo(() => buildScene(data), [data]);
  const notes = useMemo(() => hubNotes(data, scene), [data, scene]);
  const nodeOf = useMemo(() => new Map(data.kubernetes?.pods.map((p) => [p.name, p.node])), [data]);

  useEffect(() => {
    if (!host.current || failed) return;
    let renderer: ClusterRenderer;
    try {
      renderer = new ClusterRenderer(host.current, {
        onPick,
        onHover: (found, x, y) => setHover(found ? { found, x, y } : null),
        onLost: () => setFailed(true),
      });
    } catch {
      setFailed(true);
      return;
    }
    view.current = renderer;
    return () => { view.current = null; renderer.dispose(); };
  }, [failed, onPick]);

  useEffect(() => { view.current?.update(scene, notes); }, [scene, notes, failed, onPick]);
  useEffect(() => { view.current?.highlight(picked, litPods(scene, picked, nodeOf)); }, [scene, picked, nodeOf, failed, onPick]);
  useEffect(() => { view.current?.play(playing); }, [playing, failed, onPick]);

  if (failed) {
    return (
      <div className="network__failed">
        <p>Браузер не смог показать 3D. Те же данные есть в панели и в таблицах ниже.</p>
        <button type="button" className="button" onClick={() => setFailed(false)}>Попробовать снова</button>
      </div>
    );
  }

  const tip = hover && tipFor(data, scene, hover.found);
  return (
    <>
      <div
        ref={host} className="network__stage" role="group"
        aria-label={`3D-схема: ${scene.hubs.map((h) => h.title).join(', ')}; узлов ${scene.platforms.length}, подов ${scene.pods.length}`}
      />
      {hover && tip && <div className="network__tip" style={{ left: hover.x, top: hover.y }}><strong>{tip.title}</strong><span>{tip.text}</span></div>}
      <div className="network__camera" role="group" aria-label="Камера">
        <button type="button" onClick={() => setPlaying((on) => !on)}>{playing ? 'Пауза' : 'Запустить'}</button>
        <button type="button" aria-label="Повернуть влево" title="Повернуть влево" onClick={() => view.current?.turn(-Math.PI / 6)}>↺</button>
        <button type="button" aria-label="Повернуть вправо" title="Повернуть вправо" onClick={() => view.current?.turn(Math.PI / 6)}>↻</button>
        <button type="button" aria-label="Ближе" title="Ближе" onClick={() => view.current?.zoom(0.75)}>+</button>
        <button type="button" aria-label="Дальше" title="Дальше" onClick={() => view.current?.zoom(1.33)}>−</button>
      </div>
    </>
  );
}

function hubNotes(data: Monitoring, scene: ClusterScene): Map<string, string> {
  const notes = new Map<string, string>();
  const incoming = scene.flows.find((f) => f.id === 'in')?.rps ?? null;
  if (incoming !== null) notes.set(INTERNET, `${formatRps(incoming)} в секунду`);
  const caddy = data.kubernetes?.workloads.find((w) => w.name === CADDY);
  if (caddy) notes.set(CADDY, `${caddy.ready} из ${caddy.desired}`);
  for (const s of data.services) {
    const state = serviceHealth(s);
    // A service that does not answer has no time of an answer to show.
    if (s.up === 0) notes.set(s.name, state.label.toLowerCase());
    else if (s.p95_seconds !== null) notes.set(s.name, formatSeconds(s.p95_seconds));
  }
  const pool = poolPeak(data.services);
  if (pool !== null) notes.set(DATABASE, `занято ${formatShare(pool)}`);
  return notes;
}

function tipFor(data: Monitoring, scene: ClusterScene, found: NonNullable<Found>): { title: string; text: string } | null {
  if (found.type === 'pipe') {
    const pipe = scene.flows.find((f) => f.id === found.id);
    const title = (id: string) => scene.hubs.find((h) => h.id === id)?.title ?? id;
    return pipe ? {
      title: `${title(pipe.from)} → ${title(pipe.to)}`,
      text: pipe.rps !== null ? `${formatRps(pipe.rps)} запросов в секунду` : pipe.to === DATABASE ? 'запросы к базе не измеряются' : 'нет данных',
    } : null;
  }
  // The data can be reloaded while the pointer stays where it was.
  if (found.type === 'pod') {
    const pod = data.kubernetes?.pods.find((p) => p.name === found.name);
    return pod ? { title: pod.name, text: podState(pod).label } : null;
  }
  if (found.type === 'node') {
    const node = data.kubernetes?.nodes.find((n) => n.name === found.name);
    return node ? { title: `Узел ${shortNode(node.name)}`, text: `CPU ${formatShare(node.cpu_ratio)}, память ${formatShare(node.memory_ratio)}` } : null;
  }
  const service = data.services.find((s) => s.name === found.id);
  return service ? { title: scene.hubs.find((h) => h.id === found.id)?.title ?? service.name, text: serviceHealth(service).label } : null;
}
