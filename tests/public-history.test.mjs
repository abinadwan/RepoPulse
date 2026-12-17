import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPublic, validatePublic, projectPublic, mergePublic, assertRetained } from '../src/automation/public-history.mjs';

const date = '2026-01-02', today = '2026-01-03';
const approval = { pin: '42', label: 'Example/App', slug: 'example/app', publishFrom: date };
const row = (count = 0, state = 'available', observedAt = `${today}T01:00:00Z`) => ({
  observedAt, state, value: count === null ? null : { count, uniques: Math.min(1, count) },
});
function traffic(sample = row()) {
  return { schemaVersion: 1, datasetKind: 'public-traffic', repositories: {
    42: { label: approval.label, series: { views: { [date]: sample }, clones: {} } },
  } };
}
function source() {
  const repo = id => ({
    identity: { id, nodeId: 'internal', slug: `example/old-${id}`, private: id === '43', lastSeenAt: row().observedAt },
    health: {}, lastAssetSamples: {}, assetDiscontinuities: {},
    series: {
      views: { '2026-01-01': row(7), [date]: row(), [today]: row(3, 'partial') },
      clones: { [date]: row(null, 'unavailable') },
      metrics: { [today]: { ...row(), value: { stars: 1, subscribers: 2, forks: 3 } } },
      releases: {}, referrers: {}, paths: {},
    },
  });
  return { schemaVersion: 1, datasetKind: 'private', repositories: { 42: repo('42'), 43: repo('43'), 44: repo('44') } };
}

test('projection selects public pins rather than old names; keeps zero, partial, unavailable and gaps distinct', () => {
  const input = source();
  const projected = projectPublic(input, [approval, { ...approval, pin: '43', slug: 'example/other', label: 'Example/Other' }], today);
  const expected = traffic();
  expected.repositories[42].series.views[today] = row(3, 'partial');
  expected.repositories[42].series.clones[date] = row(null, 'unavailable');
  assert.deepEqual(projected, expected);
  input.repositories[42].series.views[date].value.count++;
  assert.deepEqual(projected, expected);
  assert.deepEqual(projectPublic(input, [{ ...approval, publishFrom: '2026-01-04' }], today), emptyPublic());
});

test('projection fails closed on ambiguous approvals and invalid source histories', () => {
  for (const approvals of [[approval, approval], [approval, { ...approval, pin: '43' }],
    [{ ...approval, label: 'Example/Replaced' }], [{ ...approval, publishFrom: '2026-02-30' }],
    [{ ...approval, pin: 42 }], [{ ...approval, enabled: false }]]) {
    assert.throws(() => projectPublic(source(), approvals, today));
  }
  assert.throws(() => projectPublic({ ...source(), datasetKind: 'synthetic' }, [approval], today));
  assert.throws(() => projectPublic(source(), [approval], '2026-02-29'));
});

test('public schema rejects hidden metadata, invalid pins and ambiguous labels at rest', () => {
  const history = traffic();
  assert.equal(validatePublic(history), history);
  for (const mutate of [
    h => { h.datasetKind = 'private'; }, h => { h.schemaVersion = 2; }, h => { h.internal = true; },
    (h, r) => { h.repositories['042'] = r; }, (h, r) => { h.repositories['9007199254740992'] = r; },
    (h, r) => { h.repositories[43] = { ...r, label: 'example/app' }; },
    (_, r) => { r.label = 'example/..'; }, (_, r) => { r.identity = {}; }, (_, r) => { r.series.paths = {}; },
    (_, r) => { delete r.series.views; }, (_, r) => { r.series.clones = []; },
    (_, r) => { r.series.views['2026-02-29'] = row(); }, (_, r) => { r.series.views[today] = row(); },
    (_, r) => { r.series.views['2026-01-04'] = row(1, 'partial'); },
    (_, r) => { r.series.views[date].error = 'internal'; }, (_, r) => { r.series.views[date].value.extra = 'internal'; },
  ]) {
    const bad = traffic(); mutate(bad, bad.repositories[42]); assert.throws(() => validatePublic(bad));
  }
});

test('public traffic requires valid instants, states, safe counts and explicit null for unavailable', () => {
  for (const sample of [row(1, 'available', '2026-01-03T24:00:00Z'), row(1, 'missing'), row(1, 'unavailable'),
    row(null), row(null, 'partial'), row(1.5), row(-1), row(Number.MAX_SAFE_INTEGER + 1),
    { ...row(), value: { count: 1, uniques: 2 } }, { ...row(), value: { count: 1, uniques: -1 } }]) {
    assert.throws(() => validatePublic(traffic(sample)));
  }
});

test('public merges retain old days and pins, prefer quality then time and allow approved renames', () => {
  const old = traffic(row(2, 'partial', `${today}T02:00:00Z`));
  const corrected = traffic(row(3));
  assert.deepEqual(mergePublic(old, corrected), corrected);
  assert.deepEqual(mergePublic(corrected, old), corrected);
  assert.deepEqual(mergePublic(corrected, emptyPublic()), corrected);
  assert.deepEqual(mergePublic(corrected, corrected), corrected);
  const latest = traffic(row(1, 'available', `${today}T03:00:00Z`));
  assert.deepEqual(mergePublic(corrected, latest), latest);
  assert.deepEqual(mergePublic(latest, corrected), latest);
  const next = traffic(); next.repositories[42].label = 'Example/New'; next.repositories[42].series.views = {};
  const merged = mergePublic(latest, next);
  assert.equal(merged.repositories[42].label, 'Example/New');
  assert.deepEqual(merged.repositories[42].series, latest.repositories[42].series);
  assertRetained(latest, merged);
  assert.throws(() => assertRetained(latest, next));
  assert.throws(() => assertRetained(latest, emptyPublic()));
  assert.throws(() => assertRetained(latest, corrected));
  assert.throws(() => assertRetained(corrected, old));
});

test('conflicting observations at equivalent instants cannot silently change state or totals', () => {
  for (const conflict of [row(1, 'available', `${today}T01:00:00.000Z`), row(0, 'partial')]) {
    assert.throws(() => mergePublic(traffic(), traffic(conflict)));
    assert.throws(() => assertRetained(traffic(), traffic(conflict)));
  }
});
