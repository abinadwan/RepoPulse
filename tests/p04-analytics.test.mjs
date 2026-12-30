import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeTraffic } from '../dashboard/traffic-analytics.mjs';

const feb26 = '2024-02-26';
const feb27 = '2024-02-27';
const feb28 = '2024-02-28';
const feb29 = '2024-02-29';
const mar01 = '2024-03-01';
const mar02 = '2024-03-02';
const leapWindow = { start: feb29, end: mar02 };

function row(date, views, clones, uniqueViews, uniqueClones, cloneState = 'missing') {
  return { date, views, clones, uniqueViews, uniqueClones,
    viewsState: views === null ? 'missing' : 'available',
    clonesState: clones === null ? cloneState : 'available' };
}

function live(repositories, updatedAt = `${mar02}T00:30:00.000Z`) {
  return { schemaVersion: 2, datasetKind: 'synthetic', updatedAt, repositories };
}

function repository(label, daily, eligibleStart = feb26) {
  return { label, eligibleStart, daily };
}

const noDelta = ({ comparison: { absolute, percent } }) => {
  assert.equal(absolute, null);
  assert.equal(percent, null);
};

const comparisonAmounts = ({ previousTotal, absolute, percent }) => ({ previousTotal, absolute, percent });

test('equal inclusive UTC windows cross leap day and compare all four metric sums', () => {
  const feed = live([repository('example/alpha', [
    row(feb26, 1, 0, 1, 0), row(feb27, 2, 0, 1, 0), row(feb28, 2, 0, 1, 0),
    row(feb29, 5, 0, 3, 0), row(mar01, 0, 2, 0, 1), row(mar02, 5, 4, 3, 2),
  ])]);
  const { period, previousPeriod, repositories, overview } = analyzeTraffic(feed, leapWindow);
  assert.deepEqual(period, { start: feb29, end: mar02, days: 3 });
  assert.deepEqual(previousPeriod, { start: feb26, end: feb28, days: 3 });
  const [{ label, metrics }] = repositories;
  assert.equal(label, 'example/alpha');
  const { observedCells, eligibleCells, availability, comparison, ...views } = metrics.views;
  assert.deepEqual({ ...views, comparison: comparisonAmounts(comparison) }, {
    total: 10n, measuredDays: 3, eligibleDays: 3, average: 10 / 3,
    peak: { value: 5n, dates: [feb29, mar02] },
    comparison: { previousTotal: 5n, absolute: 5n, percent: 100 },
    daily: [{ date: feb29, value: 5 }, { date: mar01, value: 0 }, { date: mar02, value: 5 }],
  });
  assert.deepEqual({ observedCells, eligibleCells, availability },
    { observedCells: 3, eligibleCells: 3, availability: 'complete' });
  assert.deepEqual(comparison, { previousTotal: 5n, absolute: 5n, percent: 100,
    previousMeasuredDays: 3, previousEligibleDays: 3, previousObservedCells: 3, previousEligibleCells: 3 });
  assert.deepEqual(comparisonAmounts(metrics.clones.comparison), { previousTotal: 0n, absolute: 6n, percent: null });
  assert.equal(metrics.uniqueViews.total, 6n);
  assert.deepEqual(comparisonAmounts(metrics.uniqueViews.comparison), { previousTotal: 3n, absolute: 3n, percent: 100 });
  assert.equal(metrics.uniqueClones.total, 3n);
  assert.equal(metrics.uniqueClones.average, 1);
  assert.deepEqual(comparisonAmounts(metrics.uniqueClones.comparison), { previousTotal: 0n, absolute: 3n, percent: null });
  assert.equal(overview.metrics.views.total, 10n);
  assert.deepEqual(overview.metrics.views.peak, { value: 5n, dates: [feb29, mar02] });
});

test('sparse rows, partial dimensions and explicit zeros stay distinct in the overview', () => {
  const feed = live([
    repository('example/a', [row(feb28, 7, 3, 6, 2), row(feb29, 0, 0, 0, 0), row(mar01, 90, 1, 30, 1), row(mar02, 5, 4, 2, 2)]),
    repository('example/b', [row(feb29, 2, null, 1, null, 'partial'), row(mar02, 1, null, 1, null)]),
  ]);
  const { repositories, overview: { metrics }, rankings } = analyzeTraffic(feed, leapWindow);
  const sparse = repositories.find(({ label }) => label === 'example/b').metrics;
  assert.deepEqual(sparse.views.daily, [
    { date: feb29, value: 2 }, { date: mar01, value: null }, { date: mar02, value: 1 },
  ]);
  assert.equal(sparse.views.measuredDays, 2);
  assert.equal(sparse.views.eligibleDays, 3);
  assert.equal(sparse.views.average, 1.5);
  assert.equal(sparse.clones.measuredDays, 0);
  assert.equal(sparse.clones.availability, 'unavailable');
  assert.equal(sparse.clones.average, null);
  assert.equal(sparse.clones.peak, null);
  assert.equal(metrics.views.total, 98n);
  assert.equal(metrics.views.eligibleDays, 3);
  assert.equal(metrics.views.measuredDays, 2);
  assert.equal(metrics.views.observedCells, 5);
  assert.equal(metrics.views.eligibleCells, 6);
  assert.equal(metrics.views.availability, 'partial');
  assert.equal(metrics.views.average, 4);
  assert.deepEqual(metrics.views.peak, { value: 6n, dates: [mar02] });
  assert.equal(metrics.clones.total, 5n);
  assert.equal(metrics.clones.measuredDays, 0);
  assert.equal(metrics.clones.average, null);
  assert.equal(metrics.clones.peak, null);
  assert.equal(metrics.uniqueViews.total, 34n);
  assert.equal(metrics.uniqueViews.average, 2);
  assert.deepEqual(metrics.uniqueViews.peak, { value: 3n, dates: [mar02] });
  noDelta(metrics.views);
  assert.deepEqual(repositories.find(({ label }) => label === 'example/a').metrics.views.comparison,
    { previousTotal: 7n, absolute: null, percent: null,
      previousMeasuredDays: 1, previousEligibleDays: 3, previousObservedCells: 1, previousEligibleCells: 3 });
  assert.deepEqual(rankings.views, [{ label: 'example/a', total: 95n }]);
  assert.deepEqual(rankings.clones, [{ label: 'example/a', total: 5n }]);
});

test('comparison and ranking decline a window clipped by disclosure or publication dates', () => {
  const feed = live([repository('example/recent', [
    row(feb29, 0, 0, 0, 0), row(mar01, 0, 0, 0, 0),
  ], feb29)], `${mar01}T17:12:00.000Z`);
  const clipped = analyzeTraffic(feed, { start: feb28, end: mar02 });
  const metric = clipped.repositories[0].metrics.views;
  assert.equal(metric.eligibleDays, 2);
  assert.equal(metric.measuredDays, 2);
  assert.equal(metric.total, 0n);
  assert.equal(metric.average, 0);
  assert.deepEqual(metric.peak, { value: 0n, dates: [feb29, mar01] });
  noDelta(metric);
  assert.deepEqual(clipped.rankings.views, []);
  assert.deepEqual(clipped.rankings.clones, []);

  const complete = analyzeTraffic(feed, { start: feb29, end: mar01 });
  noDelta(complete.repositories[0].metrics.views);
  assert.deepEqual(complete.rankings.views, [{ label: 'example/recent', total: 0n }]);
});

test('legacy feeds keep observed totals without inventing coverage, unique data or rankings', () => {
  const feed = { schemaVersion: 1, datasetKind: 'synthetic', repositories: [{
    label: 'legacy/example', daily: [
      { date: feb28, views: 5, clones: 2 }, { date: feb29, views: 7, clones: 0 },
    ],
  }] };
  const { repositories: [{ metrics }], overview, rankings } = analyzeTraffic(feed, { start: feb29, end: feb29 });
  assert.equal(metrics.views.total, 7n);
  assert.equal(metrics.clones.total, 0n);
  assert.equal(metrics.views.measuredDays, 1);
  assert.equal(metrics.views.availability, 'unknown');
  assert.equal(metrics.views.comparison.previousMeasuredDays, 1);
  assert.equal(metrics.views.comparison.previousEligibleDays, null);
  assert.equal(metrics.uniqueViews.measuredDays, 0);
  for (const key of ['views', 'clones', 'uniqueViews', 'uniqueClones']) {
    assert.equal(metrics[key].eligibleDays, null);
    assert.equal(overview.metrics[key].eligibleDays, null);
    noDelta(metrics[key]);
    noDelta(overview.metrics[key]);
  }
  assert.deepEqual(rankings, { views: [], clones: [] });
});

test('rankings sort descending per metric, resolving equal totals in case-sensitive ASCII order', () => {
  const feed = live([
    repository('example/a', [row(feb29, 2, 9, 1, 2)]),
    repository('example/B', [row(feb29, 2, 9, 1, 2)]),
    repository('example/z', [row(feb29, 3, 0, 1, 0)]),
  ]);
  const { rankings } = analyzeTraffic(feed, { start: feb29, end: feb29 });
  assert.deepEqual(rankings.views, [
    { label: 'example/z', total: 3n }, { label: 'example/B', total: 2n }, { label: 'example/a', total: 2n },
  ]);
  assert.deepEqual(rankings.clones, [
    { label: 'example/B', total: 9n }, { label: 'example/a', total: 9n }, { label: 'example/z', total: 0n },
  ]);
});
