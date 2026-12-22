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
const metadata = { jobs: [{ id: 991, name: 'collect', run_id: 101, run_attempt: 2,
  conclusion: 'success', started_at: '2026-12-22T09:59:00Z', completed_at: '2026-12-22T10:01:00Z' }] };
const stateRef = { ref: 'refs/heads/repopulse-state', object: { type: 'commit', sha: revision } };
const publication = { publicationVerified: true, servedDigestVerified: true, provenance: {
  source: 'authenticated-actions-metadata-and-served-bytes', repositoryId: 21, workflowId: 81,
  runId: 101, attempt: 2, collectionJobId: 991, artifactId: 777, deploymentId: 800,
  deploymentJobId: 992, feedDigest: digest, servedAt: '2026-12-22T11:00:00.000Z' } };
const run = (change = {}) => calculateOperationalHealth({ context, evidence: { persistence: record },
  metadata, stateRef, publication, evaluationAt: T, ...change });

test('independently authenticated prospective facts reach calculator without invented inventory', () => {
  const result = run();
  assert.equal(result.facts.collectionVerified, false);
  assert.equal(result.facts.publicationVerified, true);
  assert.equal(result.health.served.ageHours, 1);
  assert.equal(result.health.freshness.status, 'unknown');
  assert.equal(result.health.latest.collection, 'unknown');
  assert.equal(result.health.latest.deployment, 'unknown');
  assert.equal(result.health.latest.pipeline, 'unknown');
  assert.equal(result.health.rates.collection, null);
  assert.equal(result.health.rates.deployment, null);
  assert.equal(result.health.rates.pipeline, null);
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
