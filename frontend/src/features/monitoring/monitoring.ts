import type { ClusterNode, MetricLine, Monitoring, MonitoringRange, Pod, ServiceLoad, Workload } from '../../shared/api/monitoring.ts';

// Numbers and wording of the monitoring screen, without React.

export const rangeSeconds: Record<MonitoringRange, number> = { '15m': 900, '1h': 3600, '6h': 21_600, '24h': 86_400 };

const number = (digits: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits });

export function formatRps(value: number | null) {
  return value === null ? '—' : number(value < 10 ? 2 : value < 100 ? 1 : 0).format(value);
}

export function formatShare(value: number | null) {
  if (value === null) return '—';
  const percent = value * 100;
  // A handful of errors among many requests must not be shown as a clean zero.
  if (percent > 0 && percent < 0.01) return '<0,01 %';
  return `${number(percent < 1 ? 2 : percent < 10 ? 1 : 0).format(percent)} %`;
}

export function formatSeconds(value: number | null) {
  if (value === null) return '—';
  return value < 1 ? `${number(value < 0.01 ? 1 : 0).format(value * 1000)} мс` : `${number(2).format(value)} с`;
}

export function formatBytes(value: number | null) {
  if (value === null) return '—';
  const gib = value / 2 ** 30;
  return gib >= 1 ? `${number(1).format(gib)} ГиБ` : `${number(0).format(value / 2 ** 20)} МиБ`;
}

export function formatCores(value: number | null) {
  return value === null ? '—' : number(value < 1 ? 3 : 1).format(value);
}

/** One row per step of the window; a missing step is null, so the line shows a gap instead of a guess. */
export type ChartRow = { t: number } & Record<string, number | null>;

export function chartRows(lines: MetricLine[], data: Pick<Monitoring, 'generated_at' | 'range' | 'step_seconds'>): ChartRow[] {
  const step = data.step_seconds;
  const end = Math.floor(Date.parse(data.generated_at) / 1000 / step) * step;
  const values = lines.map((line) => ({ name: line.name, at: new Map(line.points.map((p) => [p.t, p.v])) }));
  const rows: ChartRow[] = [];
  for (let t = end - rangeSeconds[data.range]; t <= end; t += step) {
    const row: ChartRow = { t };
    for (const line of values) row[line.name] = line.at.get(t) ?? null;
    rows.push(row);
  }
  return rows;
}

/** Five equal steps from zero to a round number that covers the data. */
export function axisTicks(lines: MetricLine[], floor: number): number[] {
  const max = Math.max(floor, ...lines.flatMap((line) => line.points.map((p) => p.v)));
  const power = 10 ** Math.floor(Math.log10(max));
  const top = ([1, 2, 5, 10].find((n) => n * power >= max * (1 - 1e-9)) ?? 10) * power;
  return [0, 1, 2, 3, 4, 5].map((i) => Number(((top * i) / 5).toPrecision(6)));
}

/** A point without neighbours has no line to show it, so it needs a dot. */
export function isLonely(rows: ChartRow[], index: number, name: string) {
  return (rows[index]?.[name] ?? null) !== null && (rows[index - 1]?.[name] ?? null) === null && (rows[index + 1]?.[name] ?? null) === null;
}

export type Health = 'good' | 'warning' | 'bad' | 'unknown';

const titles: Record<string, string> = { 'accounts-service': 'Счета', 'transactions-service': 'Операции', 'scoring-service': 'Скоринг', frontend: 'Вход' };

/** What people call a service; the name from the cluster when there is no better one. */
export const serviceTitle = (name: string) => titles[name] ?? name;

/** Names of cloud nodes are long and differ only at the end. */
export const shortNode = (name: string) => (name.length > 16 ? `…${name.slice(-6)}` : name);

/** The limits match the alerts: 5xx over 1 %, answers slower than half a second. */
export function serviceHealth(s: ServiceLoad): { health: Health; label: string } {
  if (s.instances === 0) return { health: 'unknown', label: 'Нет данных' };
  if (s.up === 0) return { health: 'bad', label: 'Не отвечает' };
  if (s.error_ratio !== null && s.error_ratio > 0.01) return { health: 'bad', label: 'Много ошибок' };
  if (s.up < s.instances) return { health: 'warning', label: 'Отвечает частично' };
  if (s.p95_seconds !== null && s.p95_seconds > 0.5) return { health: 'warning', label: 'Отвечает медленно' };
  if (s.db_pool_ratio !== null && s.db_pool_ratio > 0.9) return { health: 'warning', label: 'Мало соединений с БД' };
  return { health: 'good', label: 'Работает' };
}

/** Load of a node: the alert fires at 80 % CPU. */
export function loadHealth(ratio: number | null): Health {
  if (ratio === null) return 'unknown';
  return ratio > 0.8 ? 'bad' : ratio > 0.6 ? 'warning' : 'good';
}

export function workloadNote(w: Workload): string {
  if (w.ready < w.desired) return 'ждёт готовности подов';
  if (w.max !== null && w.desired >= w.max) return 'достигнут максимум';
  if (w.min !== null && w.desired > w.min) return 'добавлены поды под нагрузку';
  return 'обычный режим';
}

const podLabels: Record<string, string> = { Running: 'Запущен', Pending: 'Ждёт запуска', Succeeded: 'Завершён', Failed: 'Упал', Unknown: 'Неизвестно' };

export function podState(pod: Pod): { health: Health; label: string } {
  if (pod.phase === 'Running') return pod.ready ? { health: 'good', label: 'Готов' } : { health: 'warning', label: 'Не готов' };
  if (pod.phase === 'Succeeded') return { health: 'unknown', label: podLabels.Succeeded };
  return { health: pod.phase === 'Failed' ? 'bad' : 'warning', label: podLabels[pod.phase] ?? 'Неизвестно' };
}

const order: Record<Health, number> = { bad: 0, warning: 1, unknown: 2, good: 3 };

/** Pods that need attention first. */
export function sortPods(pods: Pod[]) {
  return [...pods].sort((a, b) => order[podState(a).health] - order[podState(b).health] || a.name.localeCompare(b.name));
}

export function readyNodes(nodes: ClusterNode[]) {
  return nodes.filter((n) => n.ready).length;
}

/** Points of a step line in a 0..1 box, x by time and y from the bottom; gaps split it into parts. */
export function sparkPath(row: ChartRow[], name: string, max: number, stepped: boolean): string {
  if (row.length < 2 || max <= 0) return '';
  let path = '';
  let before: number | null = null;
  row.forEach((point, i) => {
    const value = point[name];
    if (value === null || value === undefined) { before = null; return; }
    const x = (i / (row.length - 1)).toFixed(4);
    const y = (1 - Math.min(value / max, 1)).toFixed(4);
    if (before === null) path += `M${x} ${y}`;
    else path += stepped ? `H${x}V${y}` : `L${x} ${y}`;
    before = value;
  });
  return path;
}

export function nodeHealth(node: ClusterNode): { health: Health; label: string } {
  if (!node.ready) return { health: 'bad', label: 'Недоступен' };
  // A busy node still works: only a lost one is really bad.
  return loadHealth(node.cpu_ratio) === 'bad' ? { health: 'warning', label: 'Высокая нагрузка' } : { health: 'good', label: 'Готов' };
}

/** The fullest pool of database connections among the services; null when nobody reports it. */
export function poolPeak(services: ServiceLoad[]): number | null {
  const known = services.flatMap((s) => s.db_pool_ratio ?? []);
  return known.length ? Math.max(...known) : null;
}

export interface Problem { type: 'hub' | 'node' | 'pod'; id: string; title: string; health: Health; label: string }

/** Everything that needs attention, the worst first. */
export function problems({ services, kubernetes }: Pick<Monitoring, 'services' | 'kubernetes'>): Problem[] {
  const found: Problem[] = [
    ...services.map((s) => ({ type: 'hub' as const, id: s.name, title: serviceTitle(s.name), ...serviceHealth(s) })),
    // The entrance has no metrics of its own, only its pods can tell that it is down.
    ...(kubernetes?.workloads ?? []).filter((w) => w.name === 'frontend' && w.ready < w.desired).map((w) => ({
      type: 'hub' as const, id: w.name, title: serviceTitle(w.name), health: w.ready === 0 ? 'bad' as const : 'warning' as const, label: `Готово подов: ${w.ready} из ${w.desired}`,
    })),
    ...(kubernetes?.nodes ?? []).map((n) => ({ type: 'node' as const, id: n.name, title: `Узел ${shortNode(n.name)}`, ...nodeHealth(n) })),
    ...(kubernetes?.pods ?? []).filter((p) => p.phase !== 'Succeeded').map((p) => ({ type: 'pod' as const, id: p.name, title: p.name, ...podState(p) })),
  ];
  return found.filter((p) => p.health !== 'good').sort((a, b) => order[a.health] - order[b.health]);
}
