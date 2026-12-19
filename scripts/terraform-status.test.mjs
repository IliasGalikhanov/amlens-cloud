import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countModules, driftFrom } from './terraform-status.mjs';

test('resources are counted per top-level module, data sources are not', () => {
  const list = [
    'data.yandex_client_config.current',
    'module.network.yandex_vpc_network.this',
    'module.network.yandex_vpc_subnet.private["ru-central1-a"]',
    'module.kubernetes.data.yandex_iam_policy_document.x',
    'module.kubernetes.yandex_kubernetes_cluster.this',
    'module.storage["data.x"].yandex_storage_bucket.this',
    'yandex_resourcemanager_folder_iam_member.ci',
    '',
  ].join('\r\n');
  assert.deepEqual(countModules(list), {
    total: 5,
    modules: [{ name: 'network', count: 2 }, { name: 'kubernetes', count: 1 }, { name: 'root', count: 1 }, { name: 'storage', count: 1 }],
  });
  assert.deepEqual(countModules(''), { total: 0, modules: [] });
});

test('plan exit codes', () => {
  assert.deepEqual([0, 2, 1, null].map(driftFrom), ['none', 'changes', 'unknown', 'unknown']);
});
