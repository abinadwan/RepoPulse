import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateOperationalHealth } from '../src/health/operational-integration.mjs';

const T = '2026-12-22T12:00:00.000Z', revision = 'a'.repeat(40), digest = 'b'.repeat(64);
const context = { repositoryId: 21, workflowId: 81, runId: 101, attempt: 2,
  collectionJobId: 991, feedArtifactId: 777, deploymentId: 800, revision, feedDigest: digest };
const record = { repository: 'abinadwan/RepoPulse', repositoryId: 21, workflowId: 81,
  runId: 101, attempt: 2, jobName: 'collect', jobId: 991, wrote: true,
  revision, readbackRevision: revision, persistedAt: '2026-12-22T10:00:00.000Z',
  readbackAt: '2026-12-22T10:00:01.000Z', producerRecorded: true, verified: false };
const metadata = { repository: { id: 21, full_name: 'abinadwan/RepoPulse' },
  workflow: { id: 81, path: '.github/workflows/live-pages.yml' },
  run: { id: 101, run_attempt: 2, workflow_id: 81, repository: { id: 21 },
    path: '.github/workflows/live-pages.yml', head_branch: 'main', event: 'schedule',
    head_sha: 'e'.repeat(40), status: 'completed' },
  jobs: [{ id: 991, name: 'collect', run_id: 101, run_attempt: 2,
    status: 'completed', conclusion: 'success', started_at: '2026-12-22T09:59:00Z',
    completed_at: '2026-12-22T10:01:00Z' },
  { id: 992, name: 'deploy', run_id: 101, run_attempt: 2,
    status: 'completed', conclusion: 'success', started_at: '2026-12-22T10:01:01Z',
    completed_at: '2026-12-22T10:02:00Z' }] };
const stateRef = { ref: 'refs/heads/repopulse-state', object: { type: 'commit', sha: revision } };
const publication = { publicationVerified: true, servedDigestVerified: true, provenance: {
  source: 'authenticated-actions-metadata-and-served-bytes', repositoryId: 21, workflowId: 81,
  runId: 101, attempt: 2, collectionJobId: 991, artifactId: 777, deploymentId: 800,
  deploymentJobId: 992, feedDigest: digest, servedAt: '2026-12-22T11:00:00.000Z' } };
const run = (change = {}) => calculateOperationalHealth({ context: { ...context, headSha: 'e'.repeat(40) }, evidence: { persistence: record },
  metadata, stateRef, publication, evaluationAt: T, ...change });

test('independently authenticated prospective facts reach calculator without invented inventory', () => {
  const result = run();
  assert.equal(result.facts.collectionVerified, false);
  assert.equal(result.facts.publicationVerified, true);
  assert.deepEqual(result.execution, { collection: 'success', deployment: 'success', pipeline: 'success', active: false });
  assert.equal(result.health.served.ageHours, 1);
  assert.equal(result.health.freshness.status, 'unknown');
  assert.equal(result.health.latest.collection, 'unknown');
  assert.equal(result.health.latest.deployment, 'unknown');
  assert.equal(result.health.latest.pipeline, 'unknown');
  assert.equal(result.health.rates.collection, null);
  assert.equal(result.health.rates.deployment, null);
  assert.equal(result.health.rates.pipeline, null);
});

test('authenticated failures and interruptions remain visible without data-health success', () => {
  for (const [collection, deployment, pipeline] of [
    ['failure', 'skipped', 'failed'], ['cancelled', 'skipped', 'cancelled'],
    ['timed_out', 'skipped', 'timed_out'], ['success', 'failure', 'failed'],
    ['success', 'cancelled', 'cancelled']
  ]) {
    const jobs = metadata.jobs.map(j => ({ ...j, conclusion: j.name === 'collect' ? collection : deployment }));
    const result = run({ metadata: { ...metadata, jobs }, publication: null });
    assert.equal(result.execution.collection, collection === 'failure' ? 'failed' : collection);
    assert.equal(result.execution.deployment, deployment === 'failure' ? 'failed' : deployment);
    assert.equal(result.execution.pipeline, pipeline);
    assert.equal(result.facts.collectionVerified, false);
    assert.equal(result.facts.publicationVerified, false);
    assert.equal(result.health.latest.pipeline, 'unknown');
  }
});

test('active and mismatched attempts never manufacture completed status', () => {
  const active = run({ metadata: { ...metadata, run: { ...metadata.run, status: 'in_progress' },
    jobs: [{ ...metadata.jobs[0], status: 'in_progress', completed_at: null, conclusion: null }, metadata.jobs[1]] }, publication: null });
  assert.equal(active.execution.active, true);
  assert.equal(active.execution.collection, 'active');
  const wrong = run({ metadata: { ...metadata, jobs: [{ ...metadata.jobs[0], run_attempt: 1 }, metadata.jobs[1]] } });
  assert.equal(wrong.execution.collection, 'unknown');
  assert.equal(wrong.execution.pipeline, 'unknown');
  const substituted = run({ metadata: { ...metadata, run: { ...metadata.run, workflow_id: 82 } } });
  assert.equal(substituted.execution.collection, 'unknown');
  const incomplete = run({ metadata: { ...metadata, jobs: [metadata.jobs[0]] }, publication: null });
  assert.equal(incomplete.execution.collection, 'success');
  assert.equal(incomplete.execution.deployment, 'unknown');
  assert.equal(incomplete.execution.pipeline, 'unknown');
  assert.equal(incomplete.health.latest.collection, 'unknown');
  const queued = run({ metadata: { ...metadata, run: { ...metadata.run, status: 'in_progress' },
    jobs: [{ ...metadata.jobs[0], status: 'queued', started_at: null, completed_at: null,
      conclusion: null }, metadata.jobs[1]] }, publication: null });
  assert.equal(queued.execution.collection, 'active');
  const skipped = run({ metadata: { ...metadata, jobs: [metadata.jobs[0],
    { ...metadata.jobs[1], started_at: null, completed_at: null, conclusion: 'skipped' }] }, publication: null });
  assert.equal(skipped.execution.deployment, 'skipped');
  assert.equal(skipped.execution.pipeline, 'skipped');
  const contradicted = run({ metadata: { ...metadata,
    jobs: [{ ...metadata.jobs[0], status: 'in_progress', conclusion: null }, metadata.jobs[1]] } });
  assert.equal(contradicted.execution.collection, 'unknown');
  const staleActive = run({ metadata: { ...metadata, run: { ...metadata.run, status: 'in_progress' } } });
  assert.equal(staleActive.execution.pipeline, 'active');
});

test('collection contradiction cannot erase independently supported publication age', () => {
  const result = run({ stateRef: { ...stateRef, object: { sha: 'c'.repeat(40), type: 'commit' } } });
  assert.equal(result.facts.collectionVerified, false);
  assert.equal(result.facts.publicationVerified, true);
  assert.equal(result.health.freshness.status, 'unknown');
  assert.equal(result.health.served.ageHours, 1);
});

test('missing publication leaves producer collection readback unverified', () => {
  const result = run({ publication: { publicationVerified: false, provenance: null } });
  assert.equal(result.facts.collectionVerified, false);
  assert.equal(result.health.freshness.status, 'unknown');
  assert.equal(result.health.served.ageHours, null);
  assert.equal(result.health.rates.pipeline, null);
});

test('producer-only flags and unbound chronology remain unknown', () => {
  const result = run({ publication: { ...publication, provenance: { ...publication.provenance, attempt: 1 } },
    evidence: { persistence: { ...record, readbackAt: '2026-12-22T10:02:00.000Z', verified: true } } });
  assert.equal(result.facts.collectionVerified, false);
  assert.equal(result.facts.publicationVerified, false);
  assert.equal(result.health.freshness.status, 'unknown');
  assert.equal(result.health.served.ageHours, null);
});

test('approved producer readback and accepted artifact support changed collection freshness', () => {
  const result = run({ handoff: { accepted: true, verified: false } });
  assert.equal(result.facts.collectionVerified, true);
  assert.equal(result.facts.collectionCompletedAt, '2026-12-22T10:01:00.000Z');
  assert.equal(result.health.freshness.status, 'fresh');
  assert.equal(result.health.freshness.ageHours, 119 / 60);
  assert.equal(result.health.served.ageHours, 1);
  assert.equal(result.health.rates.collection, null);
});

test('unchanged state readback supports freshness without a fabricated write time', () => {
  const result = run({ handoff: { accepted: true }, evidence: { persistence: {
    ...record, wrote: false, persistedAt: null } } });
  assert.equal(result.facts.collectionVerified, true);
  assert.equal(result.health.freshness.status, 'fresh');
});

test('partial, failed, missing and contradictory collection cannot refresh freshness', () => {
  for (const changed of [
    { metadata: { ...metadata, jobs: [{ ...metadata.jobs[0], conclusion: 'failure' }, metadata.jobs[1]] } },
    { metadata: { ...metadata, jobs: [{ ...metadata.jobs[0], conclusion: 'cancelled' }, metadata.jobs[1]] } },
    { metadata: { ...metadata, jobs: [{ ...metadata.jobs[0], conclusion: 'timed_out' }, metadata.jobs[1]] } },
    { evidence: { persistence: { ...record, readbackRevision: 'c'.repeat(40) } } },
    { evidence: { persistence: { ...record, readbackAt: '2026-12-22T10:02:00.000Z' } } },
    { evidence: { persistence: { ...record, attempt: 1 } } },
    { evidence: { persistence: { ...record, revision: 'c'.repeat(40), readbackRevision: 'c'.repeat(40) } } },
    { metadata: { ...metadata, run: { ...metadata.run, run_attempt: 3 } } },
    { handoff: null }
  ]) {
    const result = run({ handoff: { accepted: true }, publication: null, ...changed });
    assert.equal(result.facts.collectionVerified, false);
    assert.equal(result.health.freshness.status, 'unknown');
  }
});

test('historical revalidation retains collection completion time rather than evaluation time', () => {
  const later = '2026-12-23T12:00:00.000Z';
  const result = run({ handoff: { accepted: true }, evaluationAt: later });
  assert.equal(result.facts.collectionCompletedAt, '2026-12-22T10:01:00.000Z');
  assert.equal(result.health.freshness.ageHours, 1559 / 60);
  assert.equal(result.health.served.ageHours, 25);
});

test('job-scoped internal calculation consumes reconciled history without promoting non-atomic rates', () => {
  const inventory = { complete: true, reconciledListing: true, atomicSnapshot: false,
    evaluationAt: T, windowStart: new Date(Date.parse(T) - 30 * 86400000).toISOString(), runs: [{ id: 202,
    repositoryId: 21, workflowId: 81, headSha: 'e'.repeat(40), headBranch: 'main',
    event: 'schedule', createdAt: '2026-12-21T09:00:00.000Z', attempts: [{
      number: 1, status: 'completed', startedAt: '2026-12-21T09:01:00.000Z',
      completedAt: '2026-12-21T09:04:00.000Z', jobs: [{ name: 'collect', status: 'completed',
        conclusion: 'success', completedAt: '2026-12-21T09:02:00.000Z' }, {
        name: 'deploy', status: 'completed', conclusion: 'success', completedAt: '2026-12-21T09:03:00.000Z' }] }] }] };
  const proof = { verified: true, revisionMatches: true, readback: true, wrote: false,
    persistedAt: null, readbackAt: '2026-12-21T09:01:30.000Z' };
  const result = run({ inventory, collectionProofs: new Map([['202:1', proof]]),
    observationStartedAt: '2026-12-22T11:59:00.000Z', observationEndedAt: T,
    handoff: { accepted: true } });
  assert.deepEqual(result.health.rates.collection, { successful: 1, eligible: 1 });
  assert.equal(result.health.latest.collection, 'success');
  assert.equal(result.health.freshness.status, 'fresh');
  assert.equal(result.execution.collection, 'success');
  assert.equal(result.health.served.ageHours, 1);
});

test('production-shaped inventory and calculation clocks retain historical as-of rates', () => {
  const cutoff = '2026-12-27T09:04:06.254Z';
  const observedEnd = '2026-12-27T09:04:19.195Z';
  const calculatedAt = '2026-12-27T09:04:20.531Z';
  const inventory = { complete: true, reconciledListing: true, atomicSnapshot: false,
    cutoffAt: cutoff, evaluationAt: cutoff,
    windowStart: new Date(Date.parse(cutoff) - 30 * 86400000).toISOString(), runs: [{ id: 202,
      repositoryId: 21, workflowId: 81, headSha: 'e'.repeat(40), headBranch: 'main',
      workflowRole: 'collection', event: 'schedule', createdAt: '2026-12-26T09:00:00.000Z', attempts: [{
        number: 1, status: 'completed', startedAt: '2026-12-26T09:01:00.000Z',
        completionUpperBoundAt: '2026-12-26T09:04:00.000Z', jobs: [{ name: 'collect', status: 'completed',
          conclusion: 'success', completedAt: '2026-12-26T09:02:00.000Z' }, { name: 'deploy',
          status: 'completed', conclusion: 'failure', completedAt: '2026-12-26T09:03:00.000Z' }] }] }] };
  const proof = { verified: true, revisionMatches: true, readback: true, wrote: false,
    persistedAt: null, readbackAt: '2026-12-26T09:01:30.000Z' };
  const actual = run({ inventory, collectionProofs: new Map([['202:1', proof]]),
    observationStartedAt: cutoff, observationEndedAt: observedEnd, evaluationAt: calculatedAt,
    handoff: { accepted: true } });
  assert.equal(actual.health.windowEnd, cutoff);
  assert.equal(actual.health.asOf, calculatedAt);
  assert.deepEqual(actual.health.rates.collection, { successful: 1, eligible: 1 });
  assert.deepEqual(actual.health.rates.pipeline, { successful: 0, eligible: 1 });
});
