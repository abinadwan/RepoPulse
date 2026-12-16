import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError } from '../src/github/client.mjs';
import { emptyHistory, mergeCollection } from '../src/history/history.mjs';
import { validateLiveFeed } from '../src/history/live-feed-schema.mjs';
import { exportLiveFeed, liveFeedBytes } from '../src/automation/export-live-feed.mjs';
import { buildLivePages, readLiveFeed } from '../src/automation/pages.mjs';

const updatedAt = '2026-01-04T02:00:00.000Z';
const day1 = '2026-01-02', day2 = '2026-01-04';
const now = () => Date.parse(updatedAt);
const target = (repo, id, enabled = true) => ({ owner: 'example', repo, expectedId: String(id), enabled, publishFrom: day1 });
const configuration = (...repositories) => ({ schemaVersion: 1, repositories });
const meta = (name, id, visibility = 'public') => ({ id, full_name: 'example/' + name, visibility, private: visibility !== 'public' });

const history = mergeCollection(emptyHistory('synthetic'), { schemaVersion: 1, results: [{
  expectedId: '1', identity: { id: '1', slug: 'example/old-name', private: true, nodeId: 'marker-internal' },
  operations: {
    views: {
      attemptedAt: updatedAt, observedAt: updatedAt, lastSuccessAt: updatedAt, outcome: 'available', error: null,
      value: [
        { date: day1, state: 'available', value: { count: 12, uniques: 7 } },
        { date: day2, state: 'partial', value: { count: 9, uniques: 2 } },
      ]
    },
    clones: {
      attemptedAt: updatedAt, observedAt: updatedAt, lastSuccessAt: updatedAt, outcome: 'available', error: null,
      value: [{ date: day1, state: 'available', value: { count: 0, uniques: 0 } }]
    }
  }
}] });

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
    { label: 'example/old-name', daily: [
      { date: day1, views: 12, uniqueViews: 7, viewsState: 'available', clones: 0, uniqueClones: 0, clonesState: 'available' },
      { date: day2, views: null, uniqueViews: null, viewsState: 'partial', clones: null, uniqueClones: null, clonesState: 'missing' }
    ] },
    { label: 'example/new', daily: [] }
  ]);
  const revoked = await exportLiveFeed(history, configuration(target('old-name', 1)), {
    updatedAt, resolve: async () => meta('old-name', 1, 'private')
  });
  assert.deepEqual(JSON.parse(revoked).repositories, []);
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
  assert.deepEqual((await readdir(output)).sort(), ['LICENSE', 'feed.json', 'index.html']);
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
