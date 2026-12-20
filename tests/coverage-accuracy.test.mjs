import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { exportLiveFeed } from '../src/automation/export-live-feed.mjs';
import { emptyPublic } from '../src/automation/public-history.mjs';
import { validateLiveFeed } from '../src/history/live-feed-schema.mjs';

const source = await readFile(new URL('../dashboard/index.html', import.meta.url), 'utf8');
const script = source.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'dashboard module exists');
// Evaluate the tested pure dashboard calculation from the same module, without a browser or private data.
function dashboardCoverage(rows, start, end, eligibleStart, eligibleEnd) {
  const fn = script.match(/function coverageForRange\([\s\S]*?\n}\r?\n/);
  assert.ok(fn, 'dashboard exposes the approved coverage calculation');
  return Function(fn[0] + '; return coverageForRange')()(rows, start, end, eligibleStart, eligibleEnd);
}

const days = [
  { date: '2026-01-02', views: 10, clones: 5, uniqueViews: 4, uniqueClones: 2 },
  { date: '2026-01-03', views: 0, clones: 0, uniqueViews: 0, uniqueClones: 0 },
  { date: '2026-01-04', views: null, clones: null, uniqueViews: null, uniqueClones: null }
];

test('both-null days do not count as measured and zero does', () => {
  assert.deepEqual(dashboardCoverage(days, '2026-01-02', '2026-01-04', '2026-01-01', '2026-01-04'),
    { days: 3, views: 2, clones: 2, uniqueViews: 2, uniqueClones: 2 });
});

test('full selected UTC interval includes sparse edges, partial metrics and filters', () => {
  const mixed = [{ date: '2026-01-02', views: 4, clones: null, uniqueViews: 2, uniqueClones: null },
    { date: '2026-01-04', views: null, clones: 7, uniqueViews: null, uniqueClones: 3 }];
  assert.deepEqual(dashboardCoverage(mixed, '2026-01-01', '2026-01-05', '2026-01-01', '2026-01-05'),
    { days: 5, views: 1, clones: 1, uniqueViews: 1, uniqueClones: 1 });
  assert.deepEqual(dashboardCoverage(mixed, '2025-12-30', '2026-01-08', '2026-01-02', '2026-01-05'),
    { days: 4, views: 1, clones: 1, uniqueViews: 1, uniqueClones: 1 });
  assert.deepEqual(dashboardCoverage([], '2026-01-02', '2026-01-04', '2026-01-01', '2026-01-05'),
    { days: 3, views: 0, clones: 0, uniqueViews: 0, uniqueClones: 0 });
  assert.deepEqual(dashboardCoverage([days[1]], '2026-01-03', '2026-01-03', '2026-01-01', '2026-01-05'),
    { days: 1, views: 1, clones: 1, uniqueViews: 1, uniqueClones: 1 });
});

test('unknown publication boundary never yields invented coverage', () => {
  assert.equal(dashboardCoverage(days, '', '', null, '2026-01-04'), null);
  assert.equal(dashboardCoverage(days, '', '', '2026-01-02', null), null);
});

test('repository selection keeps independent metric coverage', () => {
  const other = [{ date: '2026-01-03', views: null, clones: 0, uniqueViews: null, uniqueClones: 0 }];
  assert.deepEqual(dashboardCoverage(other, '2026-01-02', '2026-01-04', '2026-01-02', '2026-01-04'),
    { days: 3, views: 0, clones: 1, uniqueViews: 0, uniqueClones: 1 });
  assert.equal(dashboardCoverage(other, '2026-01-01', '2026-01-01', '2026-01-02', '2026-01-04'), null);
});

test('chart note, KPI and comparison all consume the same per-metric fraction', () => {
  assert.match(source, /number\.format\(coverage\[key\]\) \+ ' \/ ' \+ number\.format\(coverage\.days\)/);
  assert.match(source, /coverage\[metrics\[0\]\]/);
  assert.match(source, /coverage\[metrics\[1\]\]/);
  assert.match(source, /repository\?\.eligibleStart/);
  assert.match(source, /coverageUnknown/);
  assert.match(source, /Measured days \/ eligible UTC days/);
  assert.match(source, /أيام القياس \/ الأيام المؤهلة بتوقيت UTC/);
  assert.match(source, /'uniqueViews', 'uniqueClones'/);
});

test('public eligible start is validated and projected from approved synthetic cutoff', async () => {
  const history = emptyPublic();
  const observedAt = '2026-01-04T03:00:00.000Z';
  history.repositories['42'] = { label: 'example/app', series: {
    views: { '2026-01-02': { state: 'available', observedAt, value: { count: 0, uniques: 0 } } },
    clones: {}
  } };
  const configuration = { schemaVersion: 1, repositories: [{ owner: 'example', repo: 'app', expectedId: '42', enabled: true, publishFrom: '2026-01-02' }] };
  const json = await exportLiveFeed(history, configuration, { updatedAt: observedAt,
    resolve: async () => ({ id: 42, full_name: 'example/app', visibility: 'public', private: false }) });
  const feed = validateLiveFeed(JSON.parse(json));
  assert.equal(feed.repositories[0].eligibleStart, '2026-01-02');
  assert.equal(feed.repositories[0].daily[0].views, 0);
  assert.equal(feed.repositories[0].daily[0].clones, null);
  assert.deepEqual(Object.keys(feed.repositories[0].daily[0]).sort(),
    ['clones', 'clonesState', 'date', 'uniqueClones', 'uniqueViews', 'views', 'viewsState']);
  const legacy = JSON.parse(json);
  delete legacy.repositories[0].eligibleStart;
  assert.doesNotThrow(() => validateLiveFeed(legacy));
  for (const bad of ['2026-01-03', '2026-01-05', 'invalid']) {
    const copy = JSON.parse(json);
    copy.repositories[0].eligibleStart = bad;
    assert.throws(() => validateLiveFeed(copy), /Invalid/);
  }
});
