import { http } from './http.ts';

// GET /api/v1/monitoring/overview (accounts-service, administrators only).
// A null number means "no data", which is not the same as zero.

export type MonitoringRange = '15m' | '1h' | '6h' | '24h';

export interface MetricPoint { t: number; v: number }
export interface MetricLine { name: string; points: MetricPoint[] }

export interface ServiceLoad {
  name: string;
  up: number;
  instances: number;
  rps: number | null;
  error_ratio: number | null;
  p95_seconds: number | null;
  cpu_cores: number | null;
  memory_bytes: number | null;
  db_pool_ratio: number | null;
}

/** How often one service calls another. */
export interface ServiceCall { from: string; to: string; rps: number }

export interface ClusterNode {
  name: string;
  ready: boolean;
  pods: number;
  cpu_cores: number;
  memory_bytes: number;
  cpu_ratio: number | null;
  memory_ratio: number | null;
}

export interface Workload {
  name: string;
  ready: number;
  desired: number;
  min: number | null;
  max: number | null;
  cpu_percent: number | null;
  cpu_target_percent: number | null;
}

export interface Pod { name: string; node: string; phase: string; ready: boolean; restarts: number }

export interface KubernetesState {
  nodes: ClusterNode[];
  workloads: Workload[];
  pods: Pod[];
  node_cpu: MetricLine[];
  replicas: MetricLine[];
}

export interface TerraformState {
  environment: string;
  checked_at: string;
  revision?: string;
  terraform_version?: string;
  drift: 'none' | 'changes' | 'unknown';
  total: number;
  modules: { name: string; count: number }[];
}

export interface Monitoring {
  generated_at: string;
  range: MonitoringRange;
  step_seconds: number;
  status: 'ok' | 'disabled' | 'unreachable';
  partial: boolean;
  grafana_url?: string;
  rps: number | null;
  error_ratio: number | null;
  p95_seconds: number | null;
  services: ServiceLoad[];
  calls: ServiceCall[];
  traffic: MetricLine[];
  errors: MetricLine[];
  latency: MetricLine[];
  kubernetes: KubernetesState | null;
  terraform: TerraformState | null;
}

export const monitoringApi = {
  overview: (range: MonitoringRange, signal?: AbortSignal) => http.get<Monitoring>('/api/v1/monitoring/overview', { range }, signal),
};
