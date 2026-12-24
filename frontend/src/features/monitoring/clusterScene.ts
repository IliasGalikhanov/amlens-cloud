import type { Monitoring } from '../../shared/api/monitoring.ts';
import { formatShare, nodeHealth, podState, serviceHealth, serviceTitle, type Health } from './monitoring.ts';

// What the 3D picture of the cluster shows and where it stands, without three.js.
// Upper level: how requests travel, as pipes that are wider where there is more traffic. Lower level: the nodes as platforms with their pods.

export type HubId = string;

export interface Hub { id: HubId; title: string; health: Health; x: number; y: number; z: number }

/** rps is null where nobody measures the traffic: the line is drawn, nothing moves on it. */
export interface Flow { id: string; from: HubId; to: HubId; rps: number | null }

/** A link as it is drawn. Its health is that of the service it leads to: this is where requests get stuck. */
export interface Pipe extends Flow { radius: number; health: Health }

export interface PodBox { name: string; app: string; health: Health; x: number; y: number; z: number }

export interface Platform {
  name: string;
  ready: boolean;
  health: Health;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  /** The load in words, for the label. */
  note: string;
}

export interface ClusterScene { hubs: Hub[]; flows: Pipe[]; platforms: Platform[]; pods: PodBox[] }

export const INTERNET = 'internet';
export const CADDY = 'frontend';
export const DATABASE = 'postgresql';

const HUB_LEVEL = 8.5;
/** Without a cluster there is nothing under the pipes, so they lie lower. */
const HUB_LEVEL_ALONE = 2.5;
const POD_STEP = 1.5;
const PLATFORM_GAP = 2.5;
const MIN_COLUMNS = 3;

/** The Deployment a pod belongs to: the longest workload name its own name starts with. */
export function appOf(pod: string, apps: string[]): string {
  return apps.filter((app) => pod.startsWith(`${app}-`)).sort((a, b) => b.length - a.length)[0] ?? '';
}

/** Requests per second on every link. Caddy is the only way in, so what a service gets from outside is its total minus calls from other services. */
export function buildFlows(data: Pick<Monitoring, 'services' | 'calls'>): Flow[] {
  const inside = new Map<string, number>();
  for (const call of data.calls) inside.set(call.to, (inside.get(call.to) ?? 0) + call.rps);
  const entering = data.services.map((s) => ({
    name: s.name,
    // The two rates come from different counters, so a small negative rest is just noise.
    rps: s.rps === null ? null : Math.max(0, s.rps - (inside.get(s.name) ?? 0)),
  }));
  const known = entering.filter((e) => e.rps !== null);
  const names = new Set(data.services.map((s) => s.name));
  return [
    { id: 'in', from: INTERNET, to: CADDY, rps: known.length ? known.reduce((sum, e) => sum + (e.rps ?? 0), 0) : null },
    ...entering.map((e) => ({ id: `caddy>${e.name}`, from: CADDY, to: e.name, rps: e.rps })),
    ...data.calls.filter((c) => names.has(c.from) && names.has(c.to)).map((c) => ({ id: `${c.from}>${c.to}`, from: c.from, to: c.to, rps: c.rps })),
    ...data.services.map((s) => ({ id: `${s.name}>db`, from: s.name, to: DATABASE, rps: null })),
  ];
}

export function buildScene(data: Monitoring): ClusterScene {
  const k = data.kubernetes;
  const caddy = k?.workloads.find((w) => w.name === CADDY);
  const caddyHealth: Health = !caddy ? 'unknown' : caddy.ready === 0 ? 'bad' : caddy.ready < caddy.desired ? 'warning' : 'good';

  const level = k ? HUB_LEVEL : HUB_LEVEL_ALONE;
  const services = callersInside(data);
  const middle = (services.length - 1) / 2;
  const hubs: Hub[] = [
    { id: INTERNET, title: 'Интернет', health: 'unknown', x: -11.5, y: level, z: 0 },
    { id: CADDY, title: 'Вход', health: caddyHealth, x: -6, y: level, z: 0 },
    ...services.map((s, i) => ({
      id: s.name, title: serviceTitle(s.name), health: serviceHealth(s).health, x: 2.5, y: level, z: (i - middle) * 5,
    })),
    { id: DATABASE, title: 'База', health: 'unknown', x: 10, y: level, z: 0 },
  ];

  const platforms: Platform[] = [];
  const pods: PodBox[] = [];
  if (k) {
    const apps = k.workloads.map((w) => w.name);
    const onNode = k.nodes.map((node) => k.pods
      .filter((pod) => pod.node === node.name && pod.phase !== 'Succeeded')
      .map((pod) => ({ pod, app: appOf(pod.name, apps) }))
      .sort((a, b) => a.app.localeCompare(b.app) || a.pod.name.localeCompare(b.pod.name)));
    // Every platform has the same size, so their heights can be compared.
    const most = Math.max(1, ...onNode.map((list) => list.length));
    const columns = Math.max(MIN_COLUMNS, Math.ceil(Math.sqrt(most * 1.5)));
    const rows = Math.max(2, Math.ceil(most / columns));
    const width = columns * POD_STEP + 0.8;
    const depth = rows * POD_STEP + 0.8;

    // Nodes stand in a grid that stays roughly as wide as the upper level.
    const perRow = Math.max(1, Math.min(k.nodes.length, Math.floor(26 / (width + PLATFORM_GAP)) || 1));
    const lines = Math.ceil(k.nodes.length / perRow);
    k.nodes.forEach((node, i) => {
      const line = Math.floor(i / perRow);
      const inLine = Math.min(perRow, k.nodes.length - line * perRow);
      const x = ((i % perRow) - (inLine - 1) / 2) * (width + PLATFORM_GAP);
      const z = (line - (lines - 1) / 2) * (depth + PLATFORM_GAP);
      const height = 0.4 + 3 * Math.min(Math.max(node.cpu_ratio ?? 0, 0), 1);
      platforms.push({ name: node.name, ready: node.ready, health: nodeHealth(node).health, x, z, width, depth, height, note: node.ready ? node.cpu_ratio === null ? '' : `CPU ${formatShare(node.cpu_ratio)}` : 'недоступен' });
      onNode[i].forEach(({ pod, app }, n) => {
        pods.push({
          name: pod.name, app, // A pod that is only starting is an outline, not a problem yet.
          health: pod.phase === 'Pending' ? 'unknown' : podState(pod).health,
          x: x + ((n % columns) - (columns - 1) / 2) * POD_STEP,
          y: height + 0.55,
          z: z + (Math.floor(n / columns) - (rows - 1) / 2) * POD_STEP,
        });
      });
    });
  }
  const flows = buildFlows(data);
  const most = Math.max(0, ...flows.map((f) => f.rps ?? 0));
  const healthOf = new Map(data.services.map((s) => [s.name, serviceHealth(s).health]));
  return { hubs, flows: flows.map((f) => ({ ...f, radius: pipeRadius(f.rps, most), health: healthOf.get(f.to) ?? 'unknown' })), platforms, pods };
}

/** The services that call others stand in the middle: their pipes then lead to a neighbour and cross nobody. */
function callersInside({ services, calls }: Pick<Monitoring, 'services' | 'calls'>) {
  const made = (name: string) => calls.filter((c) => c.from === name).length;
  const row: Monitoring['services'] = [];
  [...services].sort((a, b) => made(b.name) - made(a.name) || a.name.localeCompare(b.name)).forEach((s, i) => {
    if (i % 2) row.push(s); else row.unshift(s);
  });
  return row;
}

/** Four times the traffic makes a pipe twice as wide; where nobody measures it the pipe is the thinnest. */
export function pipeRadius(rps: number | null, most: number): number {
  if (rps === null) return 0.1;
  return 0.18 + 0.42 * Math.sqrt(most > 0 ? Math.min(rps / most, 1) : 0);
}

/** Dots on a link: more traffic, more dots, but a storm must not turn into a solid line. */
export function dotsFor(rps: number | null): number {
  if (rps === null || rps <= 0) return 0;
  return Math.min(24, Math.max(1, Math.round(2 * Math.sqrt(rps))));
}

export type Picked = { type: 'hub'; id: HubId } | { type: 'node'; name: string } | { type: 'pod'; name: string } | null;

/** Pods to keep bright for what is picked; null means that all of them stay bright. */
export function litPods(scene: ClusterScene, picked: Picked, nodeOf: Map<string, string>): Set<string> | null {
  if (!picked) return null;
  if (picked.type === 'pod') return new Set([picked.name]);
  if (picked.type === 'node') return new Set(scene.pods.filter((p) => nodeOf.get(p.name) === picked.name).map((p) => p.name));
  const own = scene.pods.filter((p) => p.app === picked.id).map((p) => p.name);
  return own.length ? new Set(own) : null;
}
