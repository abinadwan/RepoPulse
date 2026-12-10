import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyHistory, mergeCollection } from '../src/history/history.mjs';
import { preparePublicFeed, buildPublicFeed } from '../src/history/public-feed.mjs';

const observedAt = '2026-01-04T00:00:00.000Z';
const history = mergeCollection(emptyHistory('private'), { schemaVersion: 1, results: [{ expectedId: '42', identity: { id: '42', slug: 'example/private', private: true, nodeId: 'fixture' }, operations: { views: { attemptedAt: observedAt, observedAt, lastSuccessAt: observedAt, outcome: 'available', error: null, value: [{ date: '2026-01-02', state: 'available', value: { count: 3, uniques: 2 } }, { date: '2026-01-04', state: 'partial', value: { count: 4, uniques: 1 } }] } } }] });
const selection = [{ id: '42', label: 'Approved demo', start: '2026-01-01', end: '2026-01-05' }];

test('publication projects only approved fields and binds approval to exact bytes', () => {
  const { digest } = preparePublicFeed(history, selection);
  assert.throws(() => buildPublicFeed(history, selection), /not approved/);
  assert.throws(() => buildPublicFeed(history, [{ ...selection[0], end: '2026-01-06' }], digest), /not approved/);
  const other = structuredClone(history);
  other.repositories['43'] = structuredClone(other.repositories['42']);
  other.repositories['43'].identity.id = '43';
  assert.throws(() => buildPublicFeed(other, [{ ...selection[0], id: '43' }], digest), /not approved/);
  assert.throws(() => preparePublicFeed(history, Array(1)), /Invalid publication selection/);
  assert.throws(() => buildPublicFeed(history, [{ ...selection[0], label: 'Different label' }], digest), /not approved/);
  assert.deepEqual(JSON.parse(buildPublicFeed(history, selection, digest)), { schemaVersion: 1, datasetKind: 'approved-public', repositories: [{ label: 'Approved demo', daily: [{ date: '2026-01-02', views: 3, clones: null }] }] });
});
