import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, options } from './helpers/git-fixture.mjs';
import { run } from '../src/automation/run.mjs';
import { runMigration } from '../src/automation/migrate.mjs';
import { emptyHistory } from '../src/history/history.mjs';

const observedAt = '2026-01-04T01:00:00.000Z';
const now = () => Date.parse(observedAt);
const date = '2026-01-02', earlier = '2026-01-01';
const config = { schemaVersion: 1, repositories: [
  { owner: 'example', repo: 'project', expectedId: '42', enabled: true, publishFrom: date }
] };
const meta = { id: 42, full_name: 'example/project', private: false, visibility: 'public', node_id: 'excluded-marker' };
const row = { observedAt, state: 'available', value: { count: 0, uniques: 0 } };
const expected = { schemaVersion: 1, datasetKind: 'public-traffic', repositories: {
  42: { label: 'example/project', series: { views: { [date]: row }, clones: {} } }
} };

function api(token, traffic = false) {
  return async (url, init) => {
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(init.headers.Authorization, `Bearer ${token}`);
    assert.equal(init.redirect, traffic ? 'manual' : 'error');
    const path = new URL(url).pathname;
    if (path === '/repos/example/project') return Response.json(meta);
    assert.ok(traffic, 'Migration may read metadata only');
    if (path === '/repos/example/project/traffic/clones') return Response.json({ count: 0, uniques: 0, clones: [] });
    assert.equal(path, '/repos/example/project/traffic/views');
    return Response.json({ count: 7, uniques: 3, views: [
      { timestamp: `${earlier}T00:00:00Z`, count: 7, uniques: 3 },
      { timestamp: `${date}T00:00:00Z`, count: 0, uniques: 0 }
    ] });
  };
}

test('clean installation writes approved JSON and restores it across independent runs', async () => {
  const db = fixture();
  const invoke = mode => run({ ...options, mode, config, now, store: db.store(), transport: api('synthetic-read', true), token: 'synthetic-read' });
  await assert.rejects(invoke('collect'));
  assert.equal(db.blobs.size, 0);
  await invoke('initialize');
  const first = await invoke('collect');
  assert.deepEqual(await db.store().load(), { history: expected, revision: first.revision });
  assert.equal((await invoke('collect')).digest, first.digest);
  assert.equal(db.commits.size, 2);
  assert.equal(db.blobs.size, 2);
  for (const bytes of db.blobs.values()) assert.doesNotMatch(bytes.toString(), /excluded-marker|2026-01-01|synthetic-read/);
});

test('partial collector emits producer readback before withholding publication', async () => {
  const db = fixture(), observations = [];
  await run({ ...options, mode: 'initialize', config, now, store: db.store(),
    transport: api('synthetic-read', true), token: 'synthetic-read' });
  const failedTraffic = async (url, init) => {
    if (new URL(url).pathname.endsWith('/traffic/clones')) return new Response(null, { status: 503 });
    return api('synthetic-read', true)(url, init);
  };
  await assert.rejects(run({ ...options, mode: 'collect', config, now, store: db.store(),
    transport: failedTraffic, token: 'synthetic-read', onPersistence: x => observations.push(x) }));
  assert.equal(observations.length, 1);
  assert.equal(observations[0].revision, db.head);
  assert.equal(observations[0].readbackRevision, db.head);
  assert.equal(observations[0].verified, false);
});

test('legacy dry run and verified public JSON import replay without new Git writes', async () => {
  const db = fixture(), reports = [];
  const legacy = emptyHistory('private');
  legacy.repositories[42] = {
    identity: { id: '42', slug: 'example/old-project', nodeId: 'excluded-marker', private: false, lastSeenAt: observedAt },
    series: { metrics: {}, views: { [date]: row, [earlier]: row }, clones: {}, referrers: {}, paths: {}, releases: {} },
    health: {}, lastAssetSamples: {}, assetDiscontinuities: {}
  };
  const migrate = args => runMigration({
    args, now, env: { GITHUB_REPOSITORY: options.repository, GITHUB_REPOSITORY_ID: options.repositoryId, GITHUB_TOKEN: options.token },
    transport: api(options.token), storageFactory: overrides => db.store(overrides),
    read: async path => Buffer.from(JSON.stringify(path === 'snapshot' ? legacy : config)),
    output: text => reports.push(JSON.parse(text)), report: text => assert.fail(text)
  });
  const files = ['snapshot', 'approval'];
  assert.equal(await migrate(files), 0);
  assert.equal(db.calls.length, 0);
  assert.equal(await migrate([...files, '--apply']), 0);
  assert.deepEqual((await db.store().load()).history, expected);
  assert.equal(await migrate([...files, '--apply']), 0);
  assert.deepEqual(reports.map(report => report.status), ['dry_run', 'imported', 'already_imported']);
  assert.doesNotMatch(JSON.stringify(reports), /example|excluded-marker|2026-01-02/);
  assert.equal(db.commits.size, 1);
  assert.equal(db.blobs.size, 1);
  assert.doesNotMatch([...db.blobs.values()][0].toString(), /excluded-marker|old-project|2026-01-01/);
});
