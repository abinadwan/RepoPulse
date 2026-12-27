import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { executeEvidenceHandoff, packEvidence, evidenceFilename, validateEvidence } from '../src/automation/evidence-handoff.mjs';
import { validateHealthAttestation } from '../src/health/health-attestation.mjs';
import { validateHealthResult } from '../src/health/calculate.mjs';
import { acquireHistoricalHealth } from '../src/health/historical-artifacts.mjs';
import { readHistoricalArtifact } from '../src/health/historical-transport.mjs';
import { run as collect } from '../src/automation/run.mjs';
import { fixture as stateFixture, options as stateOptions } from './helpers/git-fixture.mjs';
import { projectPublicHealth } from '../src/health/public-projection.mjs';
import { zip } from './helpers/historical-health-fixture.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const now = () => Date.parse('2026-12-22T10:04:00.000Z');
const headSha = 'e'.repeat(40), revision = 'a'.repeat(40);
function fixture() {
  const feed = Buffer.from('{"synthetic":true}\n'), feedDigest = hash(feed);
  const identity = { repository: 'abinadwan/RepoPulse', repositoryId: 1489047638,
    workflowId: 451487303, runId: 101, attempt: 1, jobId: 991, jobName: 'collect' };
  const context = { ...identity, revision, headSha, feedDigest, feedArtifactId: 777 };
  const persistence = { ...identity, wrote: true, revision, readbackRevision: revision,
    persistedAt: '2026-12-22T10:00:00.000Z', readbackAt: '2026-12-22T10:00:01.000Z',
    producerRecorded: true, verified: false };
  const upload = { runId: 101, attempt: 1, artifactId: 777, feedDigest,
    archiveDigest: `sha256:${feedDigest}`, producerRecorded: true, verified: false };
  const bytes = packEvidence({ context, persistence, upload, corroboration: { ...upload, consistent: true } });
  const repository = { id: identity.repositoryId, full_name: identity.repository };
  const workflow = { id: identity.workflowId, path: '.github/workflows/live-pages.yml' };
  const run = { id: 101, workflow_id: workflow.id, repository, head_sha: headSha,
    path: workflow.path, head_branch: 'main', event: 'schedule', run_attempt: 1,
    status: 'in_progress', conclusion: null, created_at: '2026-12-22T09:59:00Z',
    run_started_at: '2026-12-22T09:59:00Z', updated_at: '2026-12-22T10:03:00Z' };
  const jobs = [{ id: 991, name: 'collect', run_id: 101, run_attempt: 1,
    status: 'completed', conclusion: 'success', started_at: '2026-12-22T09:59:00Z',
    completed_at: '2026-12-22T10:01:00Z', steps: [
      { name: 'Transfer only approved traffic within this run', conclusion: 'success',
        started_at: '2026-12-22T10:00:02Z', completed_at: '2026-12-22T10:00:20Z' },
      { name: 'Verify raw artifact digest', conclusion: 'success' }] },
  { id: 992, name: 'deploy', run_id: 101, run_attempt: 1, status: 'completed', conclusion: 'success',
    started_at: '2026-12-22T10:01:01Z', completed_at: '2026-12-22T10:02:00Z', steps: [
      { name: 'Deploy verified live site', conclusion: 'success', started_at: '2026-12-22T10:01:40Z',
        completed_at: '2026-12-22T10:01:55Z' }] },
  { id: 993, name: 'inspect-evidence', run_id: 101, run_attempt: 1, status: 'in_progress', conclusion: null,
    started_at: '2026-12-22T10:03:00Z', completed_at: null }];
  const artifact = { id: 888, name: evidenceFilename(101, 1), digest: `sha256:${hash(bytes)}`,
    expired: false, workflow_run: { id: 101 } };
  const artifacts = [{ id: 777, name: 'feed-101-1.json', digest: upload.archiveDigest,
    expired: false, created_at: '2026-12-22T10:00:10Z', workflow_run: { id: 101 } }, artifact];
  const deployments = [{ id: 800, environment: 'github-pages', ref: 'main', sha: headSha,
    task: 'deploy', created_at: '2026-12-22T10:01:35Z', payload: {} }];
  const jobURL = 'https://github.com/abinadwan/RepoPulse/actions/runs/101/job/992';
  const statuses = [{ state: 'success', created_at: '2026-12-22T10:01:59Z', log_url: jobURL,
    target_url: jobURL, environment_url: 'https://abinadwan.github.io/RepoPulse/' }];
  const env = { GITHUB_REPOSITORY: identity.repository, GITHUB_REPOSITORY_ID: String(identity.repositoryId),
    GITHUB_REF: 'refs/heads/main', WORKFLOW_ID: String(workflow.id), GITHUB_RUN_ID: '101',
    GITHUB_RUN_ATTEMPT: '1', COLLECTION_JOB_ID: '991', STATE_REVISION: revision, FEED_DIGEST: feedDigest,
    FEED_ARTIFACT_ID: '777', EVIDENCE_ARTIFACT_ID: '888', EVIDENCE_DIGEST: hash(bytes),
    GITHUB_SHA: headSha, GITHUB_TOKEN: 'synthetic-token' };
  const calls = [];
  const transport = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, 'error');
    if (url === 'https://abinadwan.github.io/RepoPulse/feed.json') {
      assert.equal(options.headers?.authorization, undefined);
      return new Response(feed, { headers: { 'content-type': 'application/json' } });
    }
    assert.equal(options.headers.authorization, 'Bearer synthetic-token');
    const path = url.replace('https://api.github.com/repos/abinadwan/RepoPulse', '');
    const data = path === `/contents/.github/workflows/live-pages.yml?ref=${headSha}` ?
      { path: workflow.path, type: 'file', sha: '241ad5ca58b6a35169e930418c01f7769931a330' } :
      path === '/actions/artifacts?per_page=100&page=1' ? { total_count: 0, artifacts: [] } :
      path === '' ? repository : path === `/actions/workflows/${workflow.id}` ? workflow :
      path.startsWith(`/actions/workflows/${workflow.id}/runs?`) ? { total_count: 1, workflow_runs: [run] } :
      path === '/actions/runs/101/attempts/1' ? run :
      path === '/actions/runs/101/attempts/1/jobs?per_page=100&page=1' ? { total_count: jobs.length, jobs } :
      path === '/actions/runs/101/artifacts?per_page=100&page=1' ? { total_count: artifacts.length, artifacts } :
      path === '/actions/artifacts/888' ? artifact :
      path === '/deployments?environment=github-pages&per_page=100&page=1' ? deployments :
      path === '/deployments/800/statuses?per_page=100&page=1' ? statuses : null;
    assert.notEqual(data, null, `Unexpected fixed route: ${path}`);
    return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
  };
  return { env, transport, calls, bytes, context, run, jobs };
}

test('publish-check writes both validated artifacts and next collection acquires the health ZIP', async () => {
  const f = fixture(), directory = await mkdtemp(join(tmpdir(), 'repopulse-publish-'));
  try {
    await mkdir(join(directory, 'evidence-input'));
    await writeFile(join(directory, 'evidence-input', evidenceFilename(101, 1)), f.bytes);
    assert.equal(validateEvidence(f.bytes, f.context).consistent, true);
    const diagnostics = [];
    let clock = now();
    const result = await executeEvidenceHandoff({ env: { ...f.env, RUNNER_TEMP: directory },
      stage: 'publish-check', now: () => clock, diagnostic: message => diagnostics.push(message),
      transport: (url, options) => {
        if (url === 'https://abinadwan.github.io/RepoPulse/feed.json') clock += 250;
        return f.transport(url, options);
      } });
    assert.equal(result.ok, true, JSON.stringify(diagnostics));
    assert.equal(result.inventory.reconciledListing, true);
    assert.equal(result.inventory.runs[0].attempts[0].startedAt, '2026-12-22T09:59:00.000Z');
    assert.equal(f.calls.filter(url => url.includes('/runs?')).length, 2);
    assert.equal(f.calls.filter(url => url.endsWith('/attempts/1')).length, 3);
    assert.equal(f.calls.filter(url => url.includes('/attempts/1/jobs?')).length, 3);
    assert.equal(result.internal.facts.collectionVerified, true);
    assert.equal(result.internal.facts.publicationVerified, true);
    assert.equal(result.internal.execution.active, true);
    assert.equal(result.internal.execution.pipeline, 'active');
    const text = await readFile(join(directory, 'internal-health.json'), 'utf8');
    const envelope = JSON.parse(text);
    assert.ok(validateHealthResult(envelope.health));
    assert.equal(envelope.schemaVersion, 2);
    assert.equal(envelope.facts.collection.completedAt, '2026-12-22T10:01:00.000Z');
    assert.equal(envelope.facts.publication.completedAt, '2026-12-22T10:02:00.000Z');
    assert.equal(envelope.health.freshness.status, 'fresh');
    assert.equal(envelope.health.rates.active, 1);
    assert.equal(envelope.health.served.ageHours, 0);
    assert.equal(envelope.health.latest.pipeline, 'unknown');
    assert.deepEqual(envelope.health.rates, { active: 1, collection: null, deployment: null, pipeline: null });
    const proof = JSON.parse(await readFile(join(directory, 'prospective-publication.json'), 'utf8'));
    assert.deepEqual(proof, result.verdict);
    assert.equal(proof.servedDigestVerified, true);
    assert.equal(proof.provenance.artifactId, 777);
    assert.equal(proof.provenance.deploymentId, 800);
    const archive = zip(text, 'internal-health.json', { deflate: true, streaming: true });
    const metadata = { id: 999, name: 'internal-health-101-1', expired: false,
      digest: `sha256:${hash(archive)}`, size_in_bytes: archive.length,
      created_at: '2026-12-22T10:05:00Z', workflow_run: { id: 101, head_sha: headSha } };
    const historicalCalls = [];
    const acquired = await acquireHistoricalHealth({ currentRunId: 102,
      now: () => Date.parse('2026-12-23T10:00:00Z'),
      transport: route => readHistoricalArtifact(route, 'synthetic-token', AbortSignal.timeout(10000), async (url, options) => {
        const route = new URL(url).pathname + new URL(url).search;
        historicalCalls.push(route);
        if (String(url) === 'https://artifact.blob.core.windows.net/archive?fixture=only') {
          assert.equal(options.headers, undefined);
          assert.equal(options.redirect, 'error');
          return new Response(archive);
        }
        assert.equal(options.headers.authorization, 'Bearer synthetic-token');
        if (route.endsWith('/actions/artifacts?per_page=100&page=1')) return Response.json({ total_count: 1, artifacts: [metadata] });
        if (route.endsWith('/actions/artifacts/999/zip')) {
          assert.equal(options.redirect, 'manual');
          return new Response(null, { status: 302, headers: { location: 'https://artifact.blob.core.windows.net/archive?fixture=only' } });
        }
        if (route.includes('/contents/.github/workflows/live-pages.yml?ref=')) {
          return Response.json({ type: 'file', path: '.github/workflows/live-pages.yml', sha: '241ad5ca58b6a35169e930418c01f7769931a330' });
        }
        if (route.endsWith('/attempts/1/jobs?per_page=100&page=1')) {
          const jobs = f.jobs.map(job => job.name !== 'inspect-evidence' ? job : {
            ...job, status: 'completed', conclusion: 'success', completed_at: '2026-12-22T10:04:30Z',
            steps: [{ name: 'Independently inspect publication after deployment', conclusion: 'success',
              started_at: '2026-12-22T10:03:55Z', completed_at: '2026-12-22T10:04:25Z' }]
          });
          assert.equal(validateHealthAttestation({ envelope, jobs, artifactCreatedAt: metadata.created_at,
            event: 'schedule' }), true);
          const wrong = { ...envelope, facts: { ...envelope.facts,
            publication: { ...envelope.facts.publication, servedAt: '2026-12-22T10:01:59.000Z' } } };
          assert.equal(validateHealthAttestation({ envelope: wrong, jobs,
            artifactCreatedAt: metadata.created_at, event: 'schedule' }), false);
          return Response.json({ jobs, total_count: jobs.length });
        }
        assert.ok(route.endsWith('/actions/runs/101') || route.endsWith('/actions/runs/101/attempts/1'));
        const created_at = route.endsWith('/attempts/1') ? '2026-12-22T09:59:01Z' : f.run.created_at;
        return Response.json({ ...f.run, created_at, status: 'completed', conclusion: 'success' });
      }) });
    assert.equal(acquired.state, 'accepted');
    assert.deepEqual(acquired.health, { ...envelope.health, lastSuccessfulCollectionAt: '2026-12-22T10:01:00.000Z',
      lastSuccessfulDeploymentAt: '2026-12-22T10:02:00.000Z' });
    assert.equal(historicalCalls.length, 7);
    const db = stateFixture(), store = db.store();
    const nextTime = '2026-12-23T10:00:00.000Z';
    const config = { schemaVersion: 1, repositories: [
      { owner: 'example', repo: 'project', expectedId: '42', enabled: true, publishFrom: '2026-12-22' }
    ] };
    await store.save({ schemaVersion: 1, datasetKind: 'public-traffic', repositories: {} }, null);
    const next = await collect({ ...stateOptions, mode: 'collect', config, store,
      token: 'synthetic-read', now: () => Date.parse(nextTime), historicalHealth: acquired,
      transport: async url => new URL(url).pathname === '/repos/example/project' ?
        Response.json({ id: 42, full_name: 'example/project', private: false, visibility: 'public' }) :
        Response.json({ count: 0, uniques: 0, [new URL(url).pathname.split('/').at(-1)]: [] })
    });
    assert.deepEqual(JSON.parse(next.json).health, projectPublicHealth({ health: acquired.health, asOf: nextTime, historicalFacts: acquired.facts }));
    const publicHealth = JSON.parse(next.json).health;
    assert.equal(publicHealth.latest.pipeline, 'unknown');
    assert.equal(publicHealth.lastSuccessfulCollectionAt, '2026-12-22T10:01:00.000Z');
    assert.equal(publicHealth.lastSuccessfulDeploymentAt, '2026-12-22T10:02:00.000Z');
    assert.equal(publicHealth.freshness, 'fresh');
    assert.deepEqual(publicHealth.rates, { collection: null, deployment: null, pipeline: null });
    assert.deepEqual(diagnostics, []);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('publication execution emits only an allowlisted failure stage', async () => {
  const messages = [];
  const result = await executeEvidenceHandoff({ env: { GITHUB_REPOSITORY: 'private-secret' },
    stage: 'publish-check', diagnostic: message => messages.push(message) });
  assert.deepEqual(result, { ok: false, stage: 'scope', code: 'stage_failed' });
  assert.deepEqual(messages, ['Evidence handoff failed: scope (stage_failed)']);
});
