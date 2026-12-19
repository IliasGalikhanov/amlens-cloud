import { useEffect, useMemo, useRef, useState } from 'react';
import type { Monitoring } from '../../shared/api/monitoring.ts';
import { ChartTooltipCard, type TooltipRow } from '../../shared/ui/charts/ChartTooltip.tsx';
import { ClusterRenderer } from './clusterRenderer.ts';
import { buildScene, CADDY, DATABASE, INTERNET, litPods, type ClusterScene, type Picked } from './clusterScene.ts';
import { formatRps, formatSeconds, formatShare, loadHealth, podState, serviceHealth, workloadNote, type Health } from './monitoring.ts';
import { HealthBadge } from './parts.tsx';

/** The living picture of the cluster. All its numbers are also in the tables of the page. */
export function Cluster3D({ data }: { data: Monitoring }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ClusterRenderer | null>(null);
  const [picked, setPicked] = useState<Picked>(null);
  const [hover, setHover] = useState<{ pod: string; x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const scene = useMemo(() => buildScene(data), [data]);
  const nodeOf = useMemo(() => new Map(data.kubernetes?.pods.map((p) => [p.name, p.node])), [data]);

  useEffect(() => {
    if (!host.current || failed) return;
    let renderer: ClusterRenderer;
    try {
      renderer = new ClusterRenderer(
        host.current, setPicked,
        (pod, x, y) => setHover(pod ? { pod, x, y } : null),
        () => setFailed(true),
      );
    } catch {
      setFailed(true);
      return;
    }
    view.current = renderer;
    return () => { view.current = null; renderer.dispose(); };
  }, [failed]);

  useEffect(() => { view.current?.update(scene); }, [scene, failed]);
  useEffect(() => { view.current?.highlight(picked, litPods(scene, picked, nodeOf)); }, [scene, picked, nodeOf, failed]);

  if (failed) {
    return (
      <p className="cluster3d__failed">
        Браузер не смог показать 3D. Те же данные есть в таблицах ниже.{' '}
        <button type="button" className="button button--quiet" onClick={() => setFailed(false)}>Попробовать снова</button>
      </p>
    );
  }

  const podHover = hover && data.kubernetes?.pods.find((p) => p.name === hover.pod);
  return (
    <div>
      <div className="cluster3d__view">
        <div ref={host} className="cluster3d__stage" role="group" aria-label={describe(scene)} />
        <div className="cluster3d__tools" role="group" aria-label="Камера">
          <button type="button" className="cluster3d__tool" aria-label="Повернуть влево" title="Повернуть влево" onClick={() => view.current?.turn(-Math.PI / 8)}>↺</button>
          <button type="button" className="cluster3d__tool" aria-label="Повернуть вправо" title="Повернуть вправо" onClick={() => view.current?.turn(Math.PI / 8)}>↻</button>
          <button type="button" className="cluster3d__tool" aria-label="Ближе" title="Ближе" onClick={() => view.current?.zoom(0.8)}>+</button>
          <button type="button" className="cluster3d__tool" aria-label="Дальше" title="Дальше" onClick={() => view.current?.zoom(1.25)}>−</button>
          <button type="button" className="cluster3d__tool cluster3d__tool--text" onClick={() => view.current?.reset()}>Вся схема</button>
        </div>
        {picked && <PickedCard data={data} scene={scene} picked={picked} onClose={() => setPicked(null)} />}
        {hover && podHover && (
          <div className="cluster3d__hover" style={{ left: hover.x, top: hover.y }}>
            <ChartTooltipCard title={podHover.name} rows={[{ label: 'Состояние', value: podState(podHover).label }, { label: 'Узел', value: podHover.node }]} />
          </div>
        )}
      </div>
      <ul className="cluster3d__legend" aria-label="Обозначения">
        <li><span className="cluster3d__key cluster3d__key--good" />работает</li>
        <li><span className="cluster3d__key cluster3d__key--warning" />требует внимания</li>
        <li><span className="cluster3d__key cluster3d__key--bad" />не работает</li>
        <li><span className="cluster3d__key cluster3d__key--unknown" />нет метрик</li>
        <li><span className="cluster3d__dot" />запросы: чем их больше, тем больше точек</li>
        {scene.platforms.length > 0 && <li>кубик — под, высота платформы — CPU узла</li>}
      </ul>
      <p className="cluster3d__hint">Потяните, чтобы повернуть. Ctrl и колесо меняют масштаб. Нажмите на сервис, узел или под, чтобы увидеть его цифры.</p>
    </div>
  );
}

function describe(scene: ClusterScene) {
  return `Схема кластера: ${scene.hubs.map((h) => h.title).join(', ')}; узлов ${scene.platforms.length}, подов ${scene.pods.length}. Цифры есть в таблицах ниже.`;
}

interface CardContent { title: string; state?: { health: Health; label: string }; rows: TooltipRow[]; note?: string }

function contentFor(data: Monitoring, scene: ClusterScene, picked: NonNullable<Picked>): CardContent | null {
  const k = data.kubernetes;
  if (picked.type === 'pod') {
    const pod = k?.pods.find((p) => p.name === picked.name);
    return pod ? {
      title: pod.name, state: podState(pod),
      rows: [{ label: 'Узел', value: pod.node }, { label: 'Перезапусков', value: pod.restarts }],
    } : null;
  }
  if (picked.type === 'node') {
    const node = k?.nodes.find((n) => n.name === picked.name);
    const busy = node ? loadHealth(node.cpu_ratio) : 'unknown';
    return node ? {
      title: node.name,
      state: !node.ready ? { health: 'bad', label: 'Недоступен' }
        : busy === 'bad' || busy === 'warning' ? { health: busy, label: 'Высокая нагрузка' } : { health: 'good', label: 'Готов' },
      rows: [
        { label: 'CPU', value: formatShare(node.cpu_ratio) }, { label: 'Память', value: formatShare(node.memory_ratio) },
        { label: 'Подов приложения', value: node.pods },
      ],
    } : null;
  }

  const workload = k?.workloads.find((w) => w.name === picked.id);
  const pods: TooltipRow[] = workload ? [{ label: 'Готово подов', value: `${workload.ready} из ${workload.desired}` }] : [];
  const note = workload && `Автомасштабирование: ${workloadNote(workload)}.`;
  const rps = (id: string) => formatRps(scene.flows.find((f) => f.id === id)?.rps ?? null);
  if (picked.id === INTERNET) {
    return { title: 'Интернет', rows: [{ label: 'Запросов к API в секунду', value: rps('in') }], note: 'Посчитано по метрикам сервисов, без страниц и картинок.' };
  }
  if (picked.id === CADDY) {
    return { title: 'Caddy', rows: [{ label: 'Запросов к API в секунду', value: rps('in') }, ...pods], note: note ?? 'Своих метрик Caddy не отдаёт.' };
  }
  if (picked.id === DATABASE) {
    return {
      title: 'PostgreSQL',
      rows: data.services.map((s) => ({ label: s.name, value: formatShare(s.db_pool_ratio) })),
      note: 'Сколько своих соединений занял каждый сервис. Метрики самой базы смотрите в Yandex Monitoring.',
    };
  }
  const service = data.services.find((s) => s.name === picked.id);
  return service ? {
    title: service.name, state: serviceHealth(service), note,
    rows: [
      { label: 'Запросов в секунду', value: formatRps(service.rps) }, { label: 'Ошибки 5xx', value: formatShare(service.error_ratio) },
      { label: 'Время ответа, p95', value: formatSeconds(service.p95_seconds) }, ...pods,
    ],
  } : null;
}

function PickedCard({ data, scene, picked, onClose }: { data: Monitoring; scene: ClusterScene; picked: NonNullable<Picked>; onClose: () => void }) {
  const content = contentFor(data, scene, picked);
  return (
    <aside className="cluster3d__card" aria-live="polite">
      <div className="cluster3d__card-head">
        <strong>{content?.title ?? ('name' in picked ? picked.name : picked.id)}</strong>
        <button type="button" className="cluster3d__close" aria-label="Закрыть" onClick={onClose}>×</button>
      </div>
      {content?.state && <div><HealthBadge {...content.state} /></div>}
      {content ? (
        <dl className="cluster3d__rows">
          {content.rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
        </dl>
      ) : <p className="muted">Его больше нет в кластере.</p>}
      {content?.note && <p className="cluster3d__note">{content.note}</p>}
    </aside>
  );
}
