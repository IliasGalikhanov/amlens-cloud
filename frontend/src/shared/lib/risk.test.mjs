import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segmentsFor, zoneFor } from './risk.ts';

const policy = { review_at: 40, decline_at: 80, max_score: 100 };
const hit = (rule_id, score) => ({ rule_id, rule_name: rule_id, kind: 'velocity', score, detail: '' });

test('zones follow the thresholds inclusively', () => {
  assert.equal(zoneFor(0, policy), 'approve');
  assert.equal(zoneFor(39, policy), 'approve');
  assert.equal(zoneFor(40, policy), 'review');
  assert.equal(zoneFor(80, policy), 'decline');
});

test('rules are laid end to end, largest first', () => {
  const segments = segmentsFor([hit('night', 15), hit('cycle', 60)], 100);
  assert.deepEqual(segments.map((s) => [s.hit.rule_id, s.start, s.width]), [['cycle', 0, 60], ['night', 60, 15]]);
});

test('scores past the maximum are cut at the end of the scale', () => {
  const segments = segmentsFor([hit('cycle', 60), hit('ring', 50), hit('night', 15)], 100);
  assert.deepEqual(segments.map((s) => [s.hit.rule_id, s.start, s.width]), [['cycle', 0, 60], ['ring', 60, 40]]);
  assert.deepEqual(segmentsFor([], 100), []);
});
