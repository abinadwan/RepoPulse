import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError } from '../src/github/client.mjs';
import { emptyPublic } from '../src/automation/public-history.mjs';
import { validateLiveFeed } from '../src/history/live-feed-schema.mjs';
import { exportLiveFeed, liveFeedBytes } from '../src/automation/export-live-feed.mjs';
import { buildLivePages, readLiveFeed } from '../src/automation/pages.mjs';
import { projectPublicHealth } from '../src/health/public-projection.mjs';

const updatedAt = '2026-01-04T02:00:00.000Z';
const day1 = '2026-01-02', day2 = '2026-01-04';
const now = () => Date.parse(updatedAt);
const target = (repo, id, enabled = true) => ({ owner: 'example', repo, expectedId: String(id), enabled, publishFrom: day1 });
const configuration = (...repositories) => ({ schemaVersion: 1, repositories });
const meta = (name, id, visibility = 'public') => ({ id, full_name: 'example/' + name, visibility, private: visibility !== 'public' });

const history = emptyPublic();
const observation = (count, uniques, state='available') => ({ observedAt:updatedAt, state, value:{count,uniques} });
history.repositories['1'] = { label:'example/old-name', series:{
  views:{[day1]:observation(12,7), [day2]:observation(9,2,'partial')},
  clones:{[day1]:observation(0,0)}
} };

test('current metadata, configuration and pinned identities govern publication and historical totals', async () => {
  const visits = [];
  const json = await exportLiveFeed(history, configuration(
    target('old-name', 1), target('disabled', 2, false),
    target('private', 3), target('internal', 4), target('new', 6)
  ), {
    updatedAt,
    resolve: async (slug, id) => {
      visits.push(slug);
      const visibility = id === '3' ? 'private' : id === '4' ? 'internal' : 'public';
      return { ...meta(slug.split('/')[1], Number(id), visibility),
        token: 'fake-credential-marker', referrers: ['internal.example'] };
    }
  });
  assert.equal(visits.includes('example/disabled'), false);
  assert.doesNotMatch(json, /marker|disabled|inaccessible|internal|referrers|example\/private/);
  assert.deepEqual(JSON.parse(json).repositories, [
    { label: 'example/old-name', eligibleStart: day1, daily: [
      { date: day1, views: 12, uniqueViews: 7, viewsState: 'available', clones: 0, uniqueClones: 0, clonesState: 'available' },
      { date: day2, views: null, uniqueViews: null, viewsState: 'partial', clones: null, uniqueClones: null, clonesState: 'missing' }
    ] },
    { label: 'example/new', eligibleStart: day1, daily: [] }
  ]);
  const revoked = await exportLiveFeed(history, configuration(target('old-name', 1)), {
    updatedAt, resolve: async () => meta('old-name', 1, 'private')
  });
  assert.deepEqual(JSON.parse(revoked).repositories, []);
});

test('approved health projection is carried without internal evidence or traffic changes', async () => {
  const health = { overall: 'degraded', freshness: 'stale', latest: { collection: 'success', deployment: 'unknown', pipeline: 'unknown' },
    rates: { collection: { successful: 1, eligible: 2 }, deployment: null, pipeline: null },
    lastSuccessfulCollectionAt: '2026-01-04T01:00:00.000Z', lastSuccessfulDeploymentAt: null };
  const json = await exportLiveFeed(history, configuration(target('old-name', 1)), { updatedAt,
    health, resolve: async () => meta('old-name', 1) });
  const value = JSON.parse(json);
  assert.deepEqual(value.health, health);
  assert.equal(/evidence|token|runId|repositoryId/i.test(json), false);
  assert.equal(value.repositories[0].daily[0].views, 12);
});

test('automatic collection fallback is conservative when no post-deployment evidence exists', () => {
  const projected = projectPublicHealth({ health: {
    latest: { collection: 'success', deployment: 'unknown', pipeline: 'unknown' },
    freshness: { status: 'fresh' }, lastSuccessfulCollectionAt: updatedAt,
    lastSuccessfulDeploymentAt: null, rates: { collection: null, deployment: null, pipeline: null }
  } });
  assert.equal(projected.overall, 'unknown');
  assert.equal(projected.latest.deployment, 'unknown');
  assert.equal(projected.rates.collection, null);
});

test('qualified health rejects future status observation and unsupported rate provenance', () => {
  const feed = { schemaVersion: 2, datasetKind: 'approved-public', updatedAt,
    repositories: [], health: { overall: 'unknown', freshness: 'fresh',
      lastSuccessfulCollectionAt: null, lastSuccessfulDeploymentAt: null,
      latest: { collection: 'success', deployment: 'unknown', pipeline: 'unknown' },
      rates: { collection: null, deployment: null, pipeline: null },
      statusObservedAt: '2027-01-01T00:00:00.000Z', rateWindow: null, lastVerified: null } };
  assert.throws(() => validateLiveFeed(feed));
  assert.throws(() => validateLiveFeed({ ...feed, health: { ...feed.health,
    statusObservedAt: null, rateWindow: { start: '2025-12-03T00:00:00.000Z',
      end: '2026-01-02T00:00:00.000Z', calculatedAt: '2026-01-02T00:00:01.000Z' } } }));
  assert.throws(() => validateLiveFeed({ ...feed, health: { ...feed.health,
    statusObservedAt: null, lastVerified: { collection: 'unknown', deployment: 'unknown',
      pipeline: 'unknown', observedAt: '2026-01-04T01:00:00.000Z' } } }));
  assert.throws(() => validateLiveFeed({ ...feed, health: { ...feed.health,
    statusObservedAt: null, lastVerified: { collection: 'success', deployment: 'success',
      pipeline: 'success', observedAt: '2026-01-02T00:00:00.000Z' } } }));
});

test('identity mismatch, unknown visibility, malformed configuration and infrastructure failures abort', async () => {
  const cfg = configuration(target('old-name', 1));
  for (const resolve of [
    async () => meta('old-name', 10),
    async () => meta('renamed', 1),
    async () => { throw new ApiError('inaccessible', 404); },
    async () => ({ ...meta('old-name', 1), private: true }),
    async () => ({ ...meta('old-name', 1, 'private'), private: false }),
    async () => ({ ...meta('old-name', 1), visibility: undefined }),
    async () => { throw new ApiError('transient', 503); }
  ]) await assert.rejects(exportLiveFeed(history, cfg, { updatedAt, resolve }));
  await assert.rejects(exportLiveFeed(history, { schemaVersion: 2 }, { updatedAt, resolve: async () => meta('x', 1) }));
});

test('live files require current schema, checksum, exact inventory, visibility and bounded size', async t => {
  const root = await mkdtemp(join(tmpdir(), 'repopulse-live-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = join(root, 'in'), output = join(root, 'out');
  await mkdir(input);
  const file = join(input, 'feed.json');
  const json = await exportLiveFeed(history, configuration(target('old-name', 1)), {
    updatedAt, resolve: async () => meta('old-name', 1)
  });
  const hash = value => createHash('sha256').update(value).digest('hex');
  const digest = hash(json);
  const duplicate = '{"repositories":"excluded-marker",' + json.slice(1);
  await writeFile(file, duplicate);
  await assert.rejects(readLiveFeed(input, hash(duplicate), { now }), /canonical/);
  await writeFile(file, json);
  await assert.rejects(buildLivePages(output, input, digest, { now, verifyPublic: async () => false }), /visibility/);
  await assert.rejects(readLiveFeed(input, '0'.repeat(64), { now }), /integrity/);
  await assert.rejects(readLiveFeed(input, digest, { now: () => now() + 49 * 3600 * 1000 }), /freshness/);
  await buildLivePages(output, input, digest, { now, verifyPublic: async label => label === 'example/old-name' });
  assert.deepEqual((await readdir(output)).sort(), ['LICENSE', 'feed.json', 'index.html', 'traffic-analytics.mjs']);
  assert.deepEqual(await readFile(join(output, 'traffic-analytics.mjs')), await readFile(new URL('../dashboard/traffic-analytics.mjs', import.meta.url)));
  assert.equal(await readFile(join(output, 'feed.json'), 'utf8'), json);
  assert.match(await readFile(join(output, 'index.html'), 'utf8'), /function validateLiveFeed\(feed\)/);
  const alias = join(root, 'alias');
  await link(file, alias);
  await assert.rejects(readLiveFeed(input, digest, { now }), /Invalid live feed file/);
  await rm(alias);
  await writeFile(join(input, 'extra'), '');
  await assert.rejects(readLiveFeed(input, digest, { now }), /Unexpected/);
  await rm(join(input, 'extra'));
  for (const change of [
    feed => { feed.datasetKind = 'synthetic'; },
    feed => { feed.repositories[0].privateId = '1'; },
    feed => { feed.repositories[0].label = 'https://example.com'; },
    feed => { feed.repositories[0].daily[0].uniqueViews = 99; },
    feed => { feed.repositories[0].daily[1].views = 1; }
  ]) {
    const value = JSON.parse(json);
    change(value);
    assert.throws(() => validateLiveFeed(value), /Invalid/);
    const bytes = JSON.stringify(value);
    await writeFile(file, bytes);
    await assert.rejects(readLiveFeed(input, hash(bytes), { now }), /Invalid/);
  }
  await writeFile(file, Buffer.alloc(liveFeedBytes + 1));
  await assert.rejects(readLiveFeed(input, digest, { now }), /Invalid live feed file/);
});
