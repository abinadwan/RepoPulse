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
import { dispatchFeed, verifyDelivery, githubRead } from '../src/automation/live-delivery.mjs';
import { buildLivePages, readLiveFeed, verifyPublicRepository } from '../src/automation/pages.mjs';

const updatedAt = '2026-01-04T02:00:00.000Z';
const day1 = '2026-01-02', day2 = '2026-01-04';
const now = () => Date.parse(updatedAt);
const target = (repo, id, enabled = true) => ({ owner: 'example', repo, expectedId: String(id), enabled });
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
    target('private', 3), target('internal', 4), target('inaccessible', 5), target('new', 6)
  ), {
    updatedAt,
    resolve: async (slug, id) => {
      visits.push(slug);
      if (id === '5') throw new ApiError('inaccessible', 404);
      const visibility = id === '3' ? 'private' : id === '4' ? 'internal' : 'public';
      return { ...meta(id === '1' ? 'new-name' : slug.split('/')[1], Number(id), visibility),
        token: 'fake-credential-marker', referrers: ['internal.example'] };
    }
  });
  assert.equal(visits.includes('example/disabled'), false);
  assert.doesNotMatch(json, /marker|disabled|inaccessible|old-name|internal|referrers|example\/private/);
  assert.deepEqual(JSON.parse(json).repositories, [
    { label: 'example/new-name', daily: [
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
    async () => meta('same-slug', 10),
    async () => ({ ...meta('same-slug', 1), private: true }),
    async () => ({ ...meta('same-slug', 1, 'private'), private: false }),
    async () => ({ ...meta('same-slug', 1), visibility: undefined }),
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
    updatedAt, resolve: async () => meta('live', 1)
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
  await buildLivePages(output, input, digest, { now, verifyPublic: async label => label === 'example/live' });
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

const request = {
  source: 'example/store', repositoryId: '10', runId: '11', attempt: '1', artifactId: '12', digest: 'a'.repeat(64)
};
const producer = {
  id: 11, workflow_id: 22, head_branch: 'main', head_sha: 'b'.repeat(40), run_started_at: updatedAt,
  repository: { id: 10 }, head_repository: { id: 10 }, run_attempt: 1,
  event: 'schedule', status: 'completed', conclusion: 'success'
};
const artifact = {
  id: 12, name: 'feed.json', size_in_bytes: 42, expired: false, created_at: updatedAt,
  digest: 'sha256:' + request.digest,
  workflow_run: { id: 11, repository_id: 10, head_repository_id: 10, head_branch: 'main', head_sha: producer.head_sha }
};
const routes = {
  '/repos/example/store': { id: 10, full_name: 'example/store', private: true, visibility: 'private', default_branch: 'main', archived: false },
  '/repos/example/store/actions/workflows/private-collection.yml': { id: 22, path: '.github/workflows/private-collection.yml', state: 'active' },
  '/repos/example/store/actions/runs/11': producer,
  '/repos/example/store/actions/workflows/22/runs?branch=main&status=success&per_page=1': { workflow_runs: [producer] },
  '/repos/example/store/actions/artifacts/12': artifact
};
function verify(replacements = {}, req = request) {
  return verifyDelivery(req, { read: async path => {
    assert.ok(Object.hasOwn(routes, path), path);
    return Object.hasOwn(replacements, path) ? replacements[path] : routes[path];
  }, sleep: async () => {}, now });
}

test('proof rejects unauthorized, failed, stale, concurrent superseded and corrupt artifact paths', async () => {
  await verify();
  await assert.rejects(verify({}, { ...request, runId: '$(uname)' }), /Invalid dispatch/);
  await assert.rejects(verify({ '/repos/example/store/actions/runs/11': { ...producer, conclusion: 'failure' } }), /did not succeed/);
  await assert.rejects(verify({ '/repos/example/store/actions/runs/11': { ...producer, head_branch: 'feature' } }), /producer run/);
  await assert.rejects(verify({
    '/repos/example/store/actions/workflows/22/runs?branch=main&status=success&per_page=1': {
      workflow_runs: [{ ...producer, id: 99 }]
    }
  }), /superseded/);
  await assert.rejects(verify({ '/repos/example/store/actions/artifacts/12': { ...artifact, digest: 'sha256:' + '0'.repeat(64) } }), /artifact/);
  await assert.rejects(verify({ '/repos/example/store/actions/artifacts/12': { ...artifact, name: 'history.json' } }), /artifact/);
});

test('dispatch passes only bounded numeric coordinates and digest on the fixed API origin', async () => {
  await dispatchFeed({ token: 'synthetic-token', ...request }, async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(options.redirect, 'error');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), {
      ref: 'main', inputs: { run_id: '11', run_attempt: '1', artifact_id: '12', feed_sha256: request.digest }
    });
    return new Response(null, { status: 204 });
  });
  await assert.rejects(dispatchFeed({ token: 'synthetic-token', ...request, digest: 'x'.repeat(65_536) },
    () => assert.fail('No dispatch on oversized input')), /Invalid/);
});

test('dispatch diagnostics never include credentials, transport errors or response bodies', async () => {
  const args = { token: 'synthetic-token', ...request };
  await assert.rejects(dispatchFeed(args, async () => new Response('private-marker', { status: 403 })),
    { message: 'Dispatch HTTP 403' });
  await assert.rejects(dispatchFeed(args, async () => { throw new Error('private-marker'); }),
    { message: 'Dispatch transport failed' });
  await assert.rejects(dispatchFeed({ ...args, token: 'invalid token' }, () => assert.fail()),
    { message: 'Invalid dispatch credential' });
});

test('anonymous metadata reads omit credentials and cannot read actions', async () => {
  await githubRead('/repos/example/project', null, async (url, options) => {
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(options.redirect, 'error');
    assert.equal(Object.hasOwn(options.headers, 'Authorization'), false);
    return Response.json({});
  });
  await assert.rejects(githubRead('/repos/example/project/actions/runs', null, () => assert.fail()), /Invalid API/);
});

test('Pages visibility requires authenticated fixed-origin metadata and explicit public identity', async () => {
  const token = 'synthetic-read-token';
  const check = (data, status = 200, headers = {}) => verifyPublicRepository('Example/Project', token, async (url, options) => {
    assert.equal(url.href, 'https://api.github.com/repos/example/project');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    return Response.json(data, { status, headers });
  });
  assert.equal(await check(meta('project', 1)), true);
  assert.equal(await check(meta('project', 1, 'private')), false);
  assert.equal(await check(meta('project', 1, 'internal')), false);
  assert.equal(await check({ ...meta('project', 1), private: true }), false);
  assert.equal(await check(meta('other-project', 2)), false);
  await assert.rejects(verifyPublicRepository('example/project', null, () => assert.fail()), /Invalid API request/);
  for (const status of [403, 429, 503]) {
    await assert.rejects(check({ message: 'sensitive-marker' }, status), { message: `Publication metadata HTTP ${status}` });
  }
  await assert.rejects(check({}, 403, { 'x-ratelimit-remaining': '0' }), { quotaExhausted: true });
  await assert.rejects(check({}, 403, { 'x-ratelimit-remaining': '12' }), { quotaExhausted: false });
});

test('normal Pages CI has no deployment while production gates by event, caller and concurrency', async () => {
  const [synthetic, live] = await Promise.all(['pages.yml', 'live-pages.yml'].map(file =>
    readFile(new URL('../.github/workflows/' + file, import.meta.url), 'utf8')));
  assert.doesNotMatch(synthetic, /deploy-pages|pages: write|id-token: write|upload-pages-artifact/);
  assert.match(live, /on:\s+workflow_dispatch:/);
  assert.doesNotMatch(live, /pull_request|buildSyntheticPages/);
  assert.match(live, /group: github-pages\s+cancel-in-progress: false/);
  assert.match(live, /REPOPULSE_PUBLISHER_ACTOR_ID/);
  assert.doesNotMatch(live, /PUBLIC_METADATA_TOKEN/);
  // A delayed approval or deploy-only retry cannot reuse the build job's checks.
  const deploy = live.split(/\n  deploy:\s/)[1];
  const build = live.split(/\n  build:\s/)[1].split(/\n  deploy:\s/)[0];
  for (const job of [build, deploy]) {
    assert.match(job, /env:\s+FEED_READ_TOKEN: \$\{\{ secrets\.REPOPULSE_FEED_READ_TOKEN \}\}\s+run: node src\/automation\/pages\.mjs /);
  }
  assert.ok(/name: github-pages[\s\S]*live-delivery\.mjs verify[\s\S]*actions\/download-artifact[\s\S]*pages\.mjs [\s\S]*live-delivery\.mjs verify[\s\S]*actions\/deploy-pages/.test(deploy));
  assert.ok(live.indexOf('live-delivery.mjs verify') < live.indexOf('actions/download-artifact'));
});
