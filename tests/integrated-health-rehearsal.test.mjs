import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { acquireOperationalInventory } from '../src/health/operational-inventory.mjs';
import { calculateOperationalHealth } from '../src/health/operational-integration.mjs';
import { matchHistoricalFacts } from '../src/health/operational-history.mjs';
import { acquireHistoricalHealth } from '../src/health/historical-artifacts.mjs';
import { projectPublicHealth } from '../src/health/public-projection.mjs';
import { validateHealthResult } from '../src/health/calculate.mjs';
import { validateHealthAttestation } from '../src/health/health-attestation.mjs';
import { validateLiveFeed } from '../src/history/live-feed-schema.mjs';
import { run as collect } from '../src/automation/run.mjs';
import { fixture as stateFixture, options as stateOptions } from './helpers/git-fixture.mjs';
import { zip } from './helpers/historical-health-fixture.mjs';

// Synthetic identities and traffic only. The offset between the two observations
// follows the independently observed manual -> scheduled production sequence;
// these fixtures do not assert any actual production traffic or rate denominator.
const repoId = 1489047638, workflowId = 451487303, head = 'e'.repeat(40);
const revision = 'a'.repeat(40), feedDigest = 'b'.repeat(64);
const manual = { id: 101, attempt: 2, created: '2026-12-26T21:24:34.000Z',
  start: '2026-12-26T21:27:14.000Z', collectEnd: '2026-12-26T21:27:49.000Z',
  deployStart: '2026-12-26T21:27:53.000Z', deployEnd: '2026-12-26T21:28:21.000Z',
  end: '2026-12-26T21:28:48.000Z', collectionJob: 991, deploymentJob: 992 };
const scheduled = { id: 102, attempt: 1, created: '2026-12-27T09:02:44.000Z',
  start: '2026-12-27T09:02:49.000Z', collectEnd: '2026-12-27T09:03:25.000Z',
  deployStart: '2026-12-27T09:03:28.000Z', deployEnd: '2026-12-27T09:03:52.000Z',
  end: '2026-12-27T09:04:25.000Z', collectionJob: 993, deploymentJob: 994 };
const cutoff = '2026-12-27T09:04:06.254Z', observedEnd = '2026-12-27T09:04:19.195Z';
const evaluated = '2026-12-27T09:04:20.531Z'; // observed 1.336-second calculation gap
const sha = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const job = (run, name, status = 'completed') => ({ id: name === 'collect' ? run.collectionJob : run.deploymentJob,
  name, run_id: run.id, run_attempt: run.attempt, status,
  conclusion: status === 'completed' ? 'success' : null,
  started_at: name === 'collect' ? run.start : run.deployStart,
  completed_at: status === 'completed' ? name === 'collect' ? run.collectEnd : run.deployEnd : null });
const run = (r, status = 'completed') => ({ id: r.id, workflow_id: workflowId,
  repository: { id: repoId, full_name: 'abinadwan/RepoPulse' }, head_sha: head,
  path: '.github/workflows/live-pages.yml', head_branch: 'main', event: 'schedule',
  created_at: r.created, run_started_at: r.start, updated_at: status === 'completed' ? r.end : observedEnd,
  run_attempt: r.attempt, status, conclusion: status === 'completed' ? 'success' : null });
const context = r => ({ repository: 'abinadwan/RepoPulse', repositoryId: repoId, workflowId,
  runId: r.id, attempt: r.attempt, jobId: r.collectionJob, collectionJobId: r.collectionJob,
  headSha: head, revision, feedDigest, feedArtifactId: 777, deploymentId: 800 });
const record = r => ({ repository: 'abinadwan/RepoPulse', repositoryId: repoId, workflowId,
  runId: r.id, attempt: r.attempt, jobName: 'collect', jobId: r.collectionJob,
  wrote: true, persistedAt: new Date(Date.parse(r.collectEnd) - 10000).toISOString(),
  readbackAt: new Date(Date.parse(r.collectEnd) - 9000).toISOString(),
  revision, readbackRevision: revision, producerRecorded: true, verified: false });
const publication = r => ({ publicationVerified: true, servedDigestVerified: true, provenance: {
  source: 'authenticated-actions-metadata-and-served-bytes', repositoryId: repoId, workflowId,
  runId: r.id, attempt: r.attempt, collectionJobId: r.collectionJob, artifactId: 777,
  deploymentId: 800, deploymentJobId: r.deploymentJob, feedDigest,
  servedAt: new Date(Date.parse(r.deployEnd) + 1000).toISOString() } });

async function inventory(complete = true) {
  if (!complete) return { complete: false, reconciledListing: false, atomicSnapshot: false,
    evaluationAt: cutoff, cutoffAt: cutoff, windowStart: new Date(Date.parse(cutoff) - 30 * 86400000).toISOString(), runs: [] };
  const listed = [run(manual), run(scheduled, 'in_progress')];
  const requests = [];
  const result = await acquireOperationalInventory({ token: 'synthetic-token', workflowId, evaluationAt: cutoff,
    transport: async route => {
      requests.push(route);
      const id = Number(route.match(/\/actions\/runs\/(\d+)/)?.[1]);
      const r = id === manual.id ? manual : scheduled;
      const item = id === manual.id ? listed[0] : listed[1];
      const firstManualAttempt = id === manual.id && route.includes('/attempts/1');
      if (route.includes('/actions/workflows/') && route.includes('/runs?'))
        return { status: 200, data: { total_count: 2, workflow_runs: listed } };
      if (route.includes('/contents/.github/workflows/')) return { status: 200,
        data: { type: 'file', path: '.github/workflows/live-pages.yml', sha: '241ad5ca58b6a35169e930418c01f7769931a330' } };
      if (route.includes('/jobs?')) {
        const jobs = firstManualAttempt ? ['collect', 'deploy'].map(name => ({ ...job(r, name),
          id: name === 'collect' ? 989 : 990, run_attempt: 1, conclusion: 'skipped',
          started_at: null, completed_at: null })) : [job(r, 'collect'), job(r, 'deploy')];
        return { status: 200, data: { total_count: jobs.length, jobs } };
      }
      if (route.includes('/attempts/')) return { status: 200, data: { ...item,
        run_attempt: Number(route.match(/\/attempts\/(\d+)/)?.[1]),
        created_at: r.attempt === 2 && route.includes('/attempts/2') ? r.start : r.created,
        ...(firstManualAttempt && { run_started_at: manual.created,
          updated_at: '2026-12-26T21:24:40Z', status: 'completed', conclusion: 'success' }) } };
      throw Error(`Unexpected route ${route}`);
    } });
  assert.equal(requests.filter(route => route.includes('/runs?')).length, 2);
  assert.equal(result.atomicSnapshot, false);
  return result;
}

test('producer-to-consumer rehearsal retains original rates and attempt attribution', async () => {
  const history = await inventory();
  const jobs = [job(manual, 'collect'), job(manual, 'deploy'), { id: 995,
    name: 'inspect-evidence', run_id: manual.id, run_attempt: manual.attempt, status: 'in_progress',
    conclusion: null, started_at: '2026-12-26T21:28:23.000Z', completed_at: null }];
  const producer = calculateOperationalHealth({ context: context(manual), evidence: { persistence: record(manual) },
    metadata: { repository: run(manual).repository, workflow: { id: workflowId, path: '.github/workflows/live-pages.yml' },
      run: run(manual, 'in_progress'), jobs }, handoff: { accepted: true }, publication: publication(manual),
    evaluationAt: '2026-12-26T21:28:44.317Z' });
  assert.equal(producer.facts.collectionVerified, true);
  assert.equal(producer.facts.publicationVerified, true);
  // The first producer is a retained pre-correction v2 envelope: preserve its
  // original facts while exercising the reader's compatibility path.
  const { windowEnd: _legacyWindowEnd, ...legacyHealth } = producer.health;
  legacyHealth.windowStart = new Date(Date.parse(legacyHealth.asOf) - 30 * 86400000).toISOString();
  const envelope = { schemaVersion: 2, purpose: 'verified-operational-health',
    context: { repository: 'abinadwan/RepoPulse', repositoryId: repoId, workflowId,
      runId: manual.id, attempt: manual.attempt, headSha: head },
    observation: { startedAt: '2026-12-26T21:28:33.170Z', endedAt: '2026-12-26T21:28:43.609Z' },
    facts: { collection: { jobId: manual.collectionJob, revision, wrote: true,
      persistedAt: record(manual).persistedAt, readbackAt: record(manual).readbackAt,
      completedAt: manual.collectEnd, manualMode: null },
    publication: { jobId: manual.deploymentJob, deploymentId: 800, artifactId: 777,
      collectionJobId: manual.collectionJob, feedDigest, completedAt: manual.deployEnd,
      servedAt: '2026-12-26T21:28:44.317Z', source: 'authenticated-actions-metadata-and-served-bytes' } },
    health: legacyHealth };
  const bytes = zip(JSON.stringify(envelope), 'internal-health.json', { deflate: true, streaming: true });
  const artifact = { id: 999, name: 'internal-health-101-2', expired: false, created_at: '2026-12-26T21:28:45Z',
    workflow_run: { id: manual.id, head_sha: head }, size_in_bytes: bytes.length, digest: sha(bytes) };
  assert.equal(validateHealthResult(envelope.health), envelope.health);
  const archivedJobs = [job(manual, 'collect'), job(manual, 'deploy'), { ...jobs[2], status: 'completed', conclusion: 'success',
    completed_at: manual.end, steps: [{ name: 'Independently inspect publication after deployment',
      conclusion: 'success', started_at: '2026-12-26T21:28:33Z', completed_at: '2026-12-26T21:28:44Z' }] }];
  assert.equal(validateHealthAttestation({ envelope, jobs: archivedJobs, artifactCreatedAt: artifact.created_at,
    event: 'schedule' }), true);
  const acquired = await acquireHistoricalHealth({ currentRunId: scheduled.id,
    now: () => Date.parse(scheduled.created), transport: async route => {
      if (route.includes('/artifacts?')) return { status: 200, data: { artifacts: [artifact], total_count: 1 } };
      if (route.endsWith('/zip')) return { status: 200, body: bytes };
      if (route.includes('/contents/.github/workflows/')) return { status: 200,
        data: { type: 'file', path: '.github/workflows/live-pages.yml', sha: '241ad5ca58b6a35169e930418c01f7769931a330' } };
      if (route.endsWith('/jobs?per_page=100&page=1')) return { status: 200,
        data: { total_count: archivedJobs.length, jobs: archivedJobs } };
      if (route.endsWith(`/runs/${manual.id}`)) return { status: 200, data: run(manual) };
      if (route.endsWith(`/attempts/${manual.attempt}`)) return { status: 200, data: {
        ...run(manual), created_at: manual.start } };
      throw Error(`Unexpected historical route ${route}`);
    } });
  assert.equal(acquired.state, 'accepted');
  const facts = matchHistoricalFacts(acquired, history);
  assert.equal(facts.collection.completedAt, manual.collectEnd);
  assert.equal(facts.publication.completedAt, manual.deployEnd);
  const proof = { verified: true, revisionMatches: true, readback: true,
    wrote: true, persistedAt: facts.collection.persistedAt, readbackAt: facts.collection.readbackAt };
  const calculated = calculateOperationalHealth({ context: context(scheduled),
    evidence: { persistence: record(scheduled) }, metadata: {
      repository: run(scheduled).repository, workflow: { id: workflowId, path: '.github/workflows/live-pages.yml' },
      run: run(scheduled, 'in_progress'), jobs: [job(scheduled, 'collect'), job(scheduled, 'deploy'),
        { id: 996, name: 'inspect-evidence', run_id: scheduled.id, run_attempt: 1, status: 'in_progress',
          conclusion: null, started_at: '2026-12-27T09:03:54Z', completed_at: null }] },
    handoff: { accepted: true }, publication: publication(scheduled), inventory: history,
    observationStartedAt: cutoff, observationEndedAt: observedEnd, evaluationAt: evaluated,
    collectionProofs: new Map([[`${manual.id}:${manual.attempt}`, proof]]),
    publicationProofs: new Map([[`${manual.id}:${manual.attempt}`, { verified: true,
      generated: feedDigest, uploaded: feedDigest, deployed: feedDigest, served: feedDigest,
      deploymentSucceeded: true, revisionMatches: true, deploymentIdMatches: true, servedVerified: true }]]),
    lastVerifiedCollectionAt: { key: `${manual.id}:${manual.attempt}`, verified: true, completedAt: manual.collectEnd } });
  assert.deepEqual(calculated.health.rates.collection, { successful: 1, eligible: 1 });
  assert.equal(calculated.health.windowEnd, cutoff);
  assert.equal(calculated.health.asOf, evaluated);
  assert.equal(calculated.health.rates.active, 1);
  const db = stateFixture(), store = db.store();
  await store.save({ schemaVersion: 1, datasetKind: 'public-traffic', repositories: {} }, null);
  const config = { schemaVersion: 1, repositories: [{ owner: 'example', repo: 'project',
    expectedId: '42', enabled: true, publishFrom: '2026-12-26' }] };
  const feed = await collect({ ...stateOptions, mode: 'collect', config, store,
    token: 'synthetic-read', now: () => Date.parse('2026-12-27T09:05:00.000Z'),
    collectionIdentity: { repository: 'abinadwan/RepoPulse', repositoryId: repoId,
      workflowId, runId: 103, attempt: 1, jobName: 'collect', jobId: 997 },
    historicalHealth: { ...acquired, health: { ...calculated.health,
      lastSuccessfulCollectionAt: manual.collectEnd, lastSuccessfulDeploymentAt: manual.deployEnd } },
    transport: async url => new URL(url).pathname === '/repos/example/project' ?
      Response.json({ id: 42, full_name: 'example/project', private: false, visibility: 'public' }) :
      Response.json({ count: 0, uniques: 0, [new URL(url).pathname.split('/').at(-1)]: [] }) });
  const publicFeed = validateLiveFeed(JSON.parse(feed.json));
  assert.equal(publicFeed.health.overall, 'unknown');
  assert.equal(publicFeed.health.latest.pipeline, 'unknown');
  assert.deepEqual(publicFeed.health.rates.collection, { successful: 1, eligible: 1 });
  assert.deepEqual(publicFeed.health.rateWindow, {
    start: new Date(Date.parse(cutoff) - 30 * 86400000).toISOString(), end: cutoff, calculatedAt: evaluated });
  assert.equal(publicFeed.health.statusObservedAt, null);
  assert.deepEqual(publicFeed.health.lastVerified, { collection: 'success', deployment: 'success',
    pipeline: 'success', observedAt: acquired.facts.publication.servedAt });
  assert.equal(JSON.stringify(publicFeed.health).includes(String(manual.id)), false);
});

test('incomplete reconciled inventory cannot publish numeric rates', async () => {
  const incomplete = await inventory(false);
  const result = calculateOperationalHealth({ context: context(scheduled),
    evidence: { persistence: record(scheduled) }, metadata: {
      repository: run(scheduled).repository, workflow: { id: workflowId, path: '.github/workflows/live-pages.yml' },
      run: run(scheduled, 'in_progress'), jobs: [job(scheduled, 'collect'), job(scheduled, 'deploy')] },
    handoff: { accepted: true }, publication: publication(scheduled), inventory: incomplete,
    observationStartedAt: cutoff, observationEndedAt: observedEnd, evaluationAt: evaluated });
  assert.equal(result.health.rates.collection, null);
  const publicHealth = projectPublicHealth({ health: result.health, asOf: evaluated });
  assert.equal(publicHealth.rates.collection, null);
  assert.equal(publicHealth.rateWindow, null);
});
