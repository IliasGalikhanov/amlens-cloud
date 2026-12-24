import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appOf, buildFlows, buildScene, dotsFor, litPods, pipeRadius } from './clusterScene.ts';

const service = (name, rps) => ({
  name, up: 1, instances: 1, rps, error_ratio: 0, p95_seconds: 0.01, cpu_cores: 0.1, memory_bytes: 1, db_pool_ratio: 0,
});
const node = (name, cpu_ratio) => ({ name, ready: true, pods: 0, cpu_cores: 2, memory_bytes: 1, cpu_ratio, memory_ratio: 0.1 });
const pod = (name, at, over = {}) => ({ name, node: at, phase: 'Running', ready: true, restarts: 0, ...over });
const workload = (name) => ({ name, ready: 1, desired: 1, min: 2, max: 5, cpu_percent: 1, cpu_target_percent: 60 });

const data = {
  services: [service('accounts-service', 30), service('scoring-service', 10), service('transactions-service', 12)],
  calls: [{ from: 'transactions-service', to: 'accounts-service', rps: 8 }, { from: 'transactions-service', to: 'scoring-service', rps: 10.2 }],
  kubernetes: {
    nodes: [node('n1', 0.5), node('n2', null)],
    workloads: ['accounts-service', 'frontend', 'scoring-service', 'transactions-service'].map(workload),
    pods: [pod('accounts-service-a-1', 'n1'), pod('accounts-service-a-2', 'n2'), pod('frontend-b-1', 'n1'),
      pod('old-job', 'n1', { phase: 'Succeeded' }), pod('scoring-service-c-1', '', { phase: 'Pending', ready: false })],
    node_cpu: [], replicas: [],
  },
};

test('traffic from outside is the total minus calls between services, never below zero', () => {
  const flows = new Map(buildFlows(data).map((f) => [f.id, f.rps]));
  assert.equal(flows.get('caddy>accounts-service'), 22);
  assert.equal(flows.get('caddy>scoring-service'), 0);
  assert.equal(flows.get('caddy>transactions-service'), 12);
  assert.equal(flows.get('in'), 34);
  assert.equal(flows.get('transactions-service>accounts-service'), 8);
  assert.equal(flows.get('accounts-service>db'), null);
});

test('unknown traffic stays unknown', () => {
  const flows = buildFlows({ services: [service('accounts-service', null)], calls: [] });
  assert.deepEqual(flows.map((f) => f.rps), [null, null, null]);
});

test('pods stand on their node; finished and unscheduled pods are not drawn', () => {
  const scene = buildScene(data);
  assert.deepEqual(scene.pods.map((p) => p.name), ['accounts-service-a-1', 'frontend-b-1', 'accounts-service-a-2']);
  const [busy, idle] = scene.platforms;
  assert.ok(busy.height > idle.height);
  for (const box of scene.pods) {
    const home = scene.platforms.find((p) => p.name === (box.name === 'accounts-service-a-2' ? 'n2' : 'n1'));
    assert.ok(Math.abs(box.x - home.x) < home.width / 2 && Math.abs(box.z - home.z) < home.depth / 2 && box.y > home.height);
  }
  assert.equal(new Set(scene.pods.map((p) => `${p.x}/${p.z}`)).size, 3);
});

test('without a cluster only the way of requests is drawn', () => {
  const scene = buildScene({ ...data, kubernetes: null });
  assert.equal(scene.platforms.length + scene.pods.length, 0);
  assert.equal(scene.hubs.length, 6);
  assert.equal(scene.hubs.find((h) => h.id === 'frontend').health, 'unknown');
});

test('many nodes do not overlap', () => {
  const nodes = Array.from({ length: 9 }, (_, i) => node(`n${i}`, 0.1));
  const { platforms: p } = buildScene({ ...data, kubernetes: { ...data.kubernetes, nodes } });
  for (let a = 0; a < p.length; a += 1) for (let b = a + 1; b < p.length; b += 1) {
    assert.ok(Math.abs(p[a].x - p[b].x) >= p[a].width || Math.abs(p[a].z - p[b].z) >= p[a].depth);
  }
});

test('dots grow with traffic and have a limit; picked things light their pods', () => {
  assert.deepEqual([null, 0, 0.01, 25, 10_000].map(dotsFor), [0, 0, 1, 10, 24]);
  assert.equal(appOf('accounts-service-5bf-x', ['accounts', 'accounts-service']), 'accounts-service');
  assert.equal(appOf('other-1', ['accounts']), '');
  const scene = buildScene(data);
  const nodeOf = new Map(data.kubernetes.pods.map((p) => [p.name, p.node]));
  assert.equal(litPods(scene, null, nodeOf), null);
  assert.equal(litPods(scene, { type: 'hub', id: 'postgresql' }, nodeOf), null);
  assert.deepEqual([...litPods(scene, { type: 'hub', id: 'accounts-service' }, nodeOf)], ['accounts-service-a-1', 'accounts-service-a-2']);
  assert.deepEqual([...litPods(scene, { type: 'node', name: 'n2' }, nodeOf)], ['accounts-service-a-2']);
});

test('pipes: wider with traffic, thinnest when unknown, health of the service they lead to', () => {
  assert.ok(pipeRadius(null, 40) < pipeRadius(0, 40) && pipeRadius(0, 40) < pipeRadius(10, 40) && pipeRadius(10, 40) < pipeRadius(40, 40));
  assert.equal(pipeRadius(0, 0), pipeRadius(0, 40));
  const slow = { ...service('scoring-service', 10), p95_seconds: 0.9 };
  const { flows } = buildScene({ ...data, services: [data.services[0], slow, data.services[2]] });
  const health = new Map(flows.map((f) => [f.id, f.health]));
  assert.equal(health.get('transactions-service>scoring-service'), 'warning');
  assert.equal(health.get('caddy>accounts-service'), 'good');
  assert.equal(health.get('scoring-service>db'), 'unknown');
});

test('the service that calls the others stands between them', () => {
  const z = new Map(buildScene(data).hubs.map((h) => [h.id, h.z]));
  assert.equal(z.get('transactions-service'), 0);
  assert.equal(z.get('accounts-service') + z.get('scoring-service'), 0);
});
