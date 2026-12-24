import type { KubernetesState, Monitoring } from '../../shared/api/monitoring.ts';
import { chartRows, formatBytes, formatCores, formatShare, podState, readyNodes, serviceTitle, sortPods, workloadNote } from './monitoring.ts';
import { HealthBadge, Meter, Spark } from './parts.tsx';

const peak = (lines: KubernetesState['node_cpu'], name: string) =>
  Math.max(0, ...(lines.find((line) => line.name === name)?.points.map((p) => p.v) ?? []));

/** Nodes, autoscaling and pods of the cluster the application runs in. */
export function KubernetesSection({ data, kubernetes: k }: { data: Monitoring; kubernetes: KubernetesState }) {
  const cpu = chartRows(k.node_cpu, data);
  const replicas = chartRows(k.replicas, data);

  return (
    <>
      <section className="section" aria-labelledby="nodes-title">
        <h2 id="nodes-title">Узлы Kubernetes: готовы {readyNodes(k.nodes)} из {k.nodes.length}</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Узел</th><th>Состояние</th><th>CPU сейчас</th><th>CPU за период</th><th>Память</th><th className="num">Подов приложения</th></tr>
            </thead>
            <tbody>
              {k.nodes.map((node) => (
                <tr key={node.name}>
                  <td>
                    <span className="monitoring__name">{node.name}</span>
                    <div className="monitoring__sub">{formatCores(node.cpu_cores)} vCPU · {formatBytes(node.memory_bytes)}</div>
                  </td>
                  <td><HealthBadge health={node.ready ? 'good' : 'bad'} label={node.ready ? 'Готов' : 'Недоступен'} /></td>
                  <td><Meter ratio={node.cpu_ratio} label="CPU" /></td>
                  <td><Spark rows={cpu} name={node.name} max={1} label={`Максимум CPU за период: ${formatShare(peak(k.node_cpu, node.name))}`} /></td>
                  <td><Meter ratio={node.memory_ratio} label="Память" /></td>
                  <td className="num">{node.pods}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="workloads-title">
        <h2 id="workloads-title">Автомасштабирование</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Приложение</th><th>Готово подов</th><th>Подов за период</th><th>Границы HPA</th><th>CPU, % от запроса</th><th>Что происходит</th></tr>
            </thead>
            <tbody>
              {k.workloads.map((w) => {
                const most = Math.max(w.max ?? 0, peak(k.replicas, w.name), w.desired);
                return (
                  <tr key={w.name}>
                    <td><span className="monitoring__name">{serviceTitle(w.name)}</span>{serviceTitle(w.name) !== w.name && <div className="monitoring__sub">{w.name}</div>}</td>
                    <td><strong>{w.ready}</strong> из {w.desired}</td>
                    <td><Spark rows={replicas} name={w.name} max={most} stepped label={`Больше всего подов за период: ${peak(k.replicas, w.name)}`} /></td>
                    <td>{w.min === null || w.max === null ? <span className="muted">без HPA</span> : `${w.min}–${w.max}`}</td>
                    <td>
                      {w.cpu_percent === null ? <span className="muted">нет данных</span> : `${Math.round(w.cpu_percent)} %`}
                      {w.cpu_target_percent !== null && <span className="muted"> при цели {Math.round(w.cpu_target_percent)} %</span>}
                    </td>
                    <td>{workloadNote(w)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="pods-title">
        <h2 id="pods-title">Поды</h2>
        <div className="table-wrap">
          <table className="table monitoring__pods">
            <thead><tr><th>Под</th><th>Состояние</th><th>Узел</th><th className="num">Перезапусков</th></tr></thead>
            <tbody>
              {sortPods(k.pods).map((pod) => (
                <tr key={pod.name}>
                  <td className="monitoring__name">{pod.name}</td>
                  <td><HealthBadge {...podState(pod)} /></td>
                  <td>{pod.node || <span className="muted">ещё не назначен</span>}</td>
                  <td className="num">{pod.restarts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
