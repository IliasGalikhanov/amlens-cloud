import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  axisTicks, chartRows, formatBytes, formatRps, formatSeconds, formatShare, isLonely, loadHealth, podState, serviceHealth, sortPods, sparkPath, workloadNote,
  problems,
} from './monitoring.ts';
import { can } from '../auth/permissions.ts';

const service = (over = {}) => ({
  name: 'accounts-service', up: 2, instances: 2, rps: 1, error_ratio: 0, p95_seconds: 0.02, cpu_cores: 0.01, memory_bytes: 1, db_pool_ratio: 0.1, ...over,
});

test('only administrators see the screen', () => {
  assert.deepEqual(['admin', 'analyst', undefined].map((role) => can(role, 'viewMonitoring')), [true, false, false]);
});

test('no data is a dash, never a zero; rare errors are not rounded to zero', () => {
  assert.deepEqual([formatRps(null), formatShare(null), formatSeconds(null), formatBytes(null)], ['—', '—', '—', '—']);
  assert.equal(formatShare(0), '0 %');
  assert.equal(formatShare(0.00002), '<0,01 %');
  assert.equal(formatShare(0.0125), '1,3 %');
  assert.equal(formatSeconds(0.0425), '43 мс');
  assert.equal(formatSeconds(1.5), '1,5 с');
  assert.equal(formatBytes(3 * 2 ** 30), '3 ГиБ');
  assert.equal(formatBytes(50 * 2 ** 20), '50 МиБ');
});

test('chart rows cover the whole window and keep gaps', () => {
  const data = { generated_at: '1970-01-01T01:00:07Z', range: '15m', step_seconds: 15 };
  const rows = chartRows([{ name: 'a', points: [{ t: 3600, v: 5 }, { t: 3585, v: 0 }] }], data);
  assert.equal(rows.length, 61);
  assert.equal(rows[0].t, 2700);
  assert.deepEqual(rows.slice(-3), [{ t: 3570, a: null }, { t: 3585, a: 0 }, { t: 3600, a: 5 }]);
});

test('axis ends at a round number, lone points are found', () => {
  const line = (...v) => [{ name: 'a', points: v.map((x, t) => ({ t, v: x })) }];
  assert.deepEqual(axisTicks(line(51.7), 1), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(axisTicks(line(0.004), 0.05), [0, 0.01, 0.02, 0.03, 0.04, 0.05]);
  assert.deepEqual(axisTicks([], 1), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  const rows = [{ t: 0, a: 1 }, { t: 1, a: null }, { t: 2, a: 3 }, { t: 3, a: 3 }];
  assert.deepEqual([0, 1, 2, 3].map((i) => isLonely(rows, i, 'a')), [true, false, false, false]);
});

test('service health: the worst fact wins', () => {
  assert.equal(serviceHealth(service()).health, 'good');
  assert.equal(serviceHealth(service({ up: 0 })).label, 'Не отвечает');
  assert.equal(serviceHealth(service({ up: 1 })).health, 'warning');
  assert.equal(serviceHealth(service({ up: 1, error_ratio: 0.02 })).health, 'bad');
  assert.equal(serviceHealth(service({ p95_seconds: 0.9 })).health, 'warning');
  assert.equal(serviceHealth(service({ rps: null, error_ratio: null, p95_seconds: null, db_pool_ratio: null })).health, 'good');
  assert.deepEqual([null, 0.1, 0.7, 0.9].map(loadHealth), ['unknown', 'good', 'warning', 'bad']);
});

test('workloads and pods in words, broken pods first', () => {
  const w = { name: 'x', ready: 2, desired: 2, min: 2, max: 5, cpu_percent: 10, cpu_target_percent: 60 };
  assert.equal(workloadNote(w), 'обычный режим');
  assert.equal(workloadNote({ ...w, ready: 2, desired: 4 }), 'ждёт готовности подов');
  assert.equal(workloadNote({ ...w, ready: 4, desired: 4 }), 'добавлены поды под нагрузку');
  assert.equal(workloadNote({ ...w, ready: 5, desired: 5 }), 'достигнут максимум');
  const pod = (name, phase, ready) => ({ name, node: 'n', phase, ready, restarts: 0 });
  assert.deepEqual(sortPods([pod('a', 'Running', true), pod('b', 'Pending', false), pod('c', 'Failed', false)]).map((p) => p.name), ['c', 'b', 'a']);
  assert.equal(podState(pod('a', 'Running', false)).label, 'Не готов');
});

test('spark lines break at gaps', () => {
  const rows = [{ t: 0, a: 1 }, { t: 1, a: 2 }, { t: 2, a: null }, { t: 3, a: 2 }, { t: 4, a: 4 }];
  assert.equal(sparkPath(rows, 'a', 4, true), 'M0.0000 0.7500H0.2500V0.5000M0.7500 0.5000H1.0000V0.0000');
  assert.equal(sparkPath(rows, 'missing', 4, true), '');
  assert.equal(sparkPath(rows, 'a', 0, true), '');
});

test('problems: the worst first, finished pods and healthy things are left out', () => {
  const service = (name, over) => ({ name, up: 2, instances: 2, rps: 1, error_ratio: 0, p95_seconds: 0.1, cpu_cores: 1, memory_bytes: 1, db_pool_ratio: 0.1, ...over });
  const node = (name, over) => ({ name, ready: true, pods: 1, cpu_cores: 2, memory_bytes: 1, cpu_ratio: 0.2, memory_ratio: 0.2, ...over });
  const pod = (name, phase, ready) => ({ name, node: 'n', phase, ready, restarts: 0 });
  const found = problems({
    services: [service('accounts-service', {}), service('scoring-service', { p95_seconds: 0.8 })],
    kubernetes: { workloads: [], nodes: [node('n', {}), node('cl1abcdefghijklmnop-ypuh', { ready: false })], pods: [pod('a', 'Running', true), pod('b', 'Pending', false), pod('job', 'Succeeded', false)] },
  });
  assert.deepEqual(found.map((p) => [p.type, p.title, p.health]), [['node', 'Узел …p-ypuh', 'bad'], ['hub', 'Скоринг', 'warning'], ['pod', 'b', 'warning']]);
  assert.deepEqual(problems({ services: [service('accounts-service', {})], kubernetes: null }), []);
});
