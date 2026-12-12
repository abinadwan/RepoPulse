import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateTraffic, assetDelta, latestObservation } from '../src/history/analytics.mjs';
import { emptyHistory, mergeCollection, validateHistory } from '../src/history/history.mjs';

const identity = { id: '42', nodeId: 'fixture', slug: 'example/project', private: false };
const at = (day, hour = '01') => `2026-01-${day}T${hour}:00:00.000Z`;
const result = (op, value, time, outcome = 'available') => ({ schemaVersion: 1, results: [{ expectedId: '42', identity, operations: {
  [op]: { attemptedAt: time, observedAt: outcome === 'unavailable' ? null : time, lastSuccessAt: outcome === 'available' ? time : null,
    outcome, value, error: outcome === 'available' ? null : { kind: 'incomplete', httpStatus: null, retryable: false } },
} }] });
const traffic = (date, uniques, state = 'available') => ({ date, state, value: { count: uniques + 1, uniques } });
const releases = downloads => ({ releases: [{ id: '7', nodeId: 'fixture', tag: 'v1', name: null, prerelease: false, publishedAt: at('01'), assetsState: 'available', assets: downloads === null ? [] : [{ id: '8', nodeId: 'fixture', name: 'demo.zip', downloads }] }] });

test('merges overlapping daily rows idempotently and reports UTC coverage without partial totals', () => {
  const first = result('views', [traffic('2026-01-01', 2)], at('02'));
  const next = result('views', [traffic('2026-01-01', 2), traffic('2026-01-02', 3), traffic('2026-01-03', 1, 'partial')], at('03'));
  let history = mergeCollection(emptyHistory('synthetic'), first);
  history = mergeCollection(history, next);
  assert.deepEqual(mergeCollection(history, next), history);
  const repo = history.repositories['42'];
  assert.equal(Object.keys(repo.series.views).length, 3);
  assert.deepEqual(aggregateTraffic(repo.series.views, '2026-01-01', '2026-01-05', 'month'), [{ start: '2026-01-01', end: '2026-01-05', expectedDays: 4, observedDays: 2, partialDays: 1, count: 7, sumOfDailyUniques: 5 }]);
});

test('does not overwrite good evidence after a failure or partial observation', () => {
  let history = mergeCollection(emptyHistory('synthetic'), result('views', [traffic('2026-01-01', 2)], at('02')));
  history = mergeCollection(history, result('views', [traffic('2026-01-01', 1, 'partial')], at('03')));
  history = mergeCollection(history, result('views', null, at('04'), 'unavailable'));
  const repo = history.repositories['42'];
  assert.equal(repo.series.views['2026-01-01'].value.uniques, 2);
  assert.equal(repo.health.views.lastSuccessAt, at('03'));
  assert.equal(repo.health.views.outcome, 'unavailable');
});

test('records durable asset discontinuities through same-day omission and replay', () => {
  const inputs = [result('releases', releases(100), at('01')), result('releases', releases(150), at('02')), result('releases', releases(null), at('02', '02')), result('releases', releases(120), at('02', '03'))];
  const history = inputs.reduce(mergeCollection, emptyHistory('synthetic'));
  assert.deepEqual(mergeCollection(history, inputs[1]), history);
  const repo = history.repositories['42'];
  assert.deepEqual(repo.assetDiscontinuities['8'], [at('02', '03')]);
  assert.equal(repo.lastAssetSamples['8'].downloads, 120);
  assert.equal(assetDelta(repo, '8', repo.series.releases['2026-01-01'], repo.series.releases['2026-01-02']), null);
});

test('suppresses deltas crossing late evidence of a reset', () => {
  const history = [result('releases', releases(100), at('01')), result('releases', releases(120), at('03')), result('releases', releases(10), at('02'))].reduce(mergeCollection, emptyHistory('synthetic'));
  const repo = history.repositories['42'];
  assert.equal(assetDelta(repo, '8', repo.series.releases['2026-01-01'], repo.series.releases['2026-01-03']), null);
});

test('retains reset evidence when a late sample loses the daily upsert', () => {
  const history = [result('releases', releases(100), at('01')), result('releases', releases(120), at('02', '03')), result('releases', releases(10), at('02', '02'))].reduce(mergeCollection, emptyHistory('synthetic'));
  const repo = history.repositories['42'];
  assert.deepEqual(repo.assetDiscontinuities['8'], [at('02', '02')]);
  assert.equal(repo.lastAssetSamples['8'].downloads, 120);
  assert.equal(assetDelta(repo, '8', repo.series.releases['2026-01-01'], repo.series.releases['2026-01-02']), null);
});

test('withholds deltas across discarded late intraday evidence', () => {
  const history = [result('releases', releases(100), at('01')), result('releases', releases(160), at('02', '03')), result('releases', releases(150), at('02')), result('releases', releases(130), at('02', '02'))].reduce(mergeCollection, emptyHistory('synthetic'));
  const repo = history.repositories['42'];
  assert.deepEqual(repo.assetDiscontinuities['8'], [at('02', '02')]);
  assert.equal(assetDelta(repo, '8', repo.series.releases['2026-01-01'], repo.series.releases['2026-01-02']), null);
});

test('replaying a superseded identical observation leaves a valid delta intact', () => {
  const earlier = result('releases', releases(150), at('02'));
  const history = [result('releases', releases(100), at('01')), earlier, result('releases', releases(160), at('02', '03'))].reduce(mergeCollection, emptyHistory('synthetic'));
  assert.deepEqual(mergeCollection(history, earlier), history);
  const repo = history.repositories['42'];
  assert.equal(assetDelta(repo, '8', repo.series.releases['2026-01-01'], repo.series.releases['2026-01-02']).downloads, 60);
});

test('seeds old v1 release history and repairs known reset markers on update', () => {
  const rows = [result('releases', releases(100), at('01')), result('releases', releases(10), at('02')), result('releases', releases(120), at('03'))];
  const legacy = rows.reduce(mergeCollection, emptyHistory('synthetic'));
  delete legacy.repositories['42'].assetEvidence;
  for (const markers of [[], ['2026-01-02T01:00:00Z']]) {
    legacy.repositories['42'].assetDiscontinuities['8'] = markers;
    const updated = mergeCollection(validateHistory(legacy), result('releases', releases(130), at('04'))).repositories['42'];
    assert.equal(updated.assetEvidence['8'].length, 4);
    assert.deepEqual(updated.assetDiscontinuities['8'], [markers[0] ?? at('02')]);
  }
});

test('rejects evidence conflicting with or omitting a daily snapshot', () => {
  const rows = [result('releases', releases(100), at('01')), result('releases', releases(120), at('02'))];
  const history = rows.reduce(mergeCollection, emptyHistory('synthetic'));
  const evidence = history.repositories['42'].assetEvidence['8'];
  evidence[0].downloads = 90;
  assert.throws(() => validateHistory(history));
  evidence.shift();
  assert.throws(() => validateHistory(history));
});

test('rejects a stored asset without its durable baseline', () => {
  const history = mergeCollection(emptyHistory('synthetic'), result('releases', releases(100), at('01')));
  history.repositories['42'].lastAssetSamples = {};
  assert.throws(() => validateHistory(history));
});

test('rejects aggregation ranges exceeding the supported bound', () => {
  assert.throws(() => aggregateTraffic({}, '2000-01-01', '2026-01-01'), RangeError);
});

test('clips weekly bins at UTC Monday and keeps only the latest ranking snapshot', () => {
  const buckets = aggregateTraffic({}, '2026-01-04', '2026-01-13', 'week');
  assert.deepEqual(buckets.map(x => [x.start, x.end, x.expectedDays, x.count]), [
    ['2026-01-04', '2026-01-05', 1, null], ['2026-01-05', '2026-01-12', 7, null], ['2026-01-12', '2026-01-13', 1, null],
  ]);
  const ranking = count => ({ windowDays: 14, items: [{ label: 'example.net', count, uniques: count }] });
  const history = [result('referrers', ranking(2), at('02')), result('referrers', ranking(3), at('03'))].reduce(mergeCollection, emptyHistory('synthetic'));
  assert.deepEqual(latestObservation(history.repositories['42'].series.referrers, '2026-01-02', '2026-01-04').value, ranking(3));
});

test('rejects a finalized traffic row for the observation day', () => {
  assert.throws(() => mergeCollection(emptyHistory('synthetic'), result('views', [traffic('2026-01-03', 2)], at('03'))));
});

test('rejects unsupported versions, unsafe counts and conflicting observations', () => {
  assert.throws(() => validateHistory({ ...emptyHistory('synthetic'), schemaVersion: 2 }));
  const first = result('views', [traffic('2026-01-01', 2)], at('02'));
  const history = mergeCollection(emptyHistory('synthetic'), first);
  assert.throws(() => mergeCollection(history, result('views', [traffic('2026-01-01', 3)], at('02'))));
  assert.throws(() => mergeCollection(history, result('views', [traffic('2026-01-01', Number.MAX_SAFE_INTEGER)], at('03'))));
});
