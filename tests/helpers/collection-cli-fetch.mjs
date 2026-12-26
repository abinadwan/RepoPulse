import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, options } from './git-fixture.mjs';
import { historicalEnvelope, historicalProducer, zip } from './historical-health-fixture.mjs';

const scenario = process.env.FIXTURE_SCENARIO;
const repository = process.env.GITHUB_REPOSITORY;
const base = '/repos/' + repository;
const repositoryId = Number(process.env.GITHUB_REPOSITORY_ID);
const db = fixture();
Object.assign(db.metadata, { id: repositoryId, full_name: repository });
db.seed(Buffer.from('{\n  "datasetKind": "public-traffic",\n  "repositories": {},\n  "schemaVersion": 1\n}\n'));
db.override = route => {
  if (route === 'GET /git/ref/heads/main') {
    return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: process.env.GITHUB_SHA } });
  }
  if (scenario === 'bad-readback' && route.startsWith('GET /git/blobs/') &&
      db.calls.some(call => call.route.startsWith('PATCH '))) return new Response('synthetic-invalid-readback');
};

const workflowId = 81, runId = 101, runAttempt = 2, jobId = 991;
const retainedArchive = zip(historicalEnvelope, 'internal-health.json', { deflate: true, streaming: true });
const retainedDigest = 'sha256:' + createHash('sha256').update(retainedArchive).digest('hex');
const historyAvailable = scenario === 'redirect-valid';
const requests = [];
const unexpected = [];
process.on('exit', () => writeFileSync(join(process.env.RUNNER_TEMP, 'requests.json'),
  JSON.stringify({ requests, unexpected })));

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input);
  const route = url.pathname + url.search;
  const method = init.method ?? 'GET';
  requests.push([method, url.hostname, url.pathname]);
  try {
    if (url.hostname === 'synthetic.blob.core.windows.net') {
      assert.equal(method, 'GET');
      assert.equal(route, '/archive?sig=synthetic');
      assert.equal([...new Headers(init.headers)].length, 0);
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal instanceof AbortSignal);
      return new Response(historyAvailable ? retainedArchive : new Uint8Array(65537));
    }
    assert.equal(url.origin, 'https://api.github.com');
    if (method === 'GET' && route.startsWith(base + '/actions/')) {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + process.env.GITHUB_TOKEN);
      if (route.includes('/artifacts?')) {
        if (scenario === 'list-unavailable') throw new Error('synthetic-private-error');
        return Response.json({ total_count: 1, artifacts: [{ id: 77, name: 'internal-health-42-1',
          expired: false, workflow_run: { id: 42, head_sha: historicalProducer.head_sha },
          size_in_bytes: retainedArchive.length, digest: retainedDigest,
          created_at: '2026-01-03T01:00:00.000Z' }] });
      }
      if (route.endsWith('/artifacts/77/zip')) {
        if (init.redirect === 'error') throw new Error('synthetic redirect refused');
        assert.equal(init.redirect, 'manual');
        const location = scenario === 'unsafe-redirect' ? 'https://unsafe.invalid/archive?sig=synthetic' :
          'https://synthetic.blob.core.windows.net/archive?sig=synthetic';
        return new Response(null, { status: 302, headers: { location } });
      }
      assert.equal(init.redirect, 'error');
      if (historyAvailable && [base + '/actions/runs/42', base + '/actions/runs/42/attempts/1'].includes(route)) {
        return Response.json(historicalProducer);
      }
      if (route === `${base}/actions/runs/${runId}/attempts/${runAttempt}`) {
        return Response.json({ id: runId, run_attempt: runAttempt, workflow_id: workflowId, repository: { id: repositoryId } });
      }
      if (route === `${base}/actions/workflows/${workflowId}`) {
        return Response.json({ id: workflowId, path: '.github/workflows/live-pages.yml' });
      }
      assert.equal(route, `${base}/actions/runs/${runId}/attempts/${runAttempt}/jobs?per_page=100&page=1`);
      return Response.json({ total_count: 1, jobs: [{ id: jobId, run_id: runId,
        run_attempt: scenario === 'wrong-attempt' ? 1 : runAttempt, name: 'collect' }] });
    }
    if (route === base || route.startsWith(base + '/git/')) {
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + process.env.GITHUB_TOKEN);
      return db.transport('https://api.github.com/repos/' + options.repository + route.slice(base.length),
        { ...init, method, headers: { ...init.headers, authorization: 'Bearer ' + options.token } });
    }
    assert.equal(method, 'GET');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + process.env.REPOPULSE_GITHUB_TOKEN);
    const target = '/repos/example/app';
    if (route === target) return Response.json({ id: 42, full_name: 'Example/App', private: false, visibility: 'public' });
    const metric = route === target + '/traffic/views?per=day' ? 'views' : 'clones';
    assert.equal(route, `${target}/traffic/${metric}?per=day`);
    if (scenario === 'partial-traffic' && metric === 'views') return new Response(null, { status: 404 });
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    return Response.json({ count: 2, uniques: 1,
      [metric]: [{ timestamp: yesterday + 'T00:00:00Z', count: 2, uniques: 1 }] });
  } catch (error) {
    if (error instanceof assert.AssertionError) unexpected.push([method, url.hostname, url.pathname]);
    throw error;
  }
};
