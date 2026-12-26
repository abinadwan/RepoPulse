import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyPostDeployment } from '../src/health/post-deployment.mjs';
import { packEvidence } from '../src/automation/evidence-handoff.mjs';
import { resolveDeploymentIdentity } from '../src/health/deployment-identity.mjs';
import { calculateOperationalHealth } from '../src/health/operational-integration.mjs';

const body = Buffer.from('{"synthetic":true}\n');
const feedDigest = createHash('sha256').update(body).digest('hex');
const revision = 'a'.repeat(40), headSha = 'e'.repeat(40);
const identity = { repository: 'abinadwan/RepoPulse', repositoryId: 21, workflowId: 81,
  runId: 101, attempt: 2, jobId: 991, jobName: 'collect' };
const persistence = { ...identity, wrote: true, revision, readbackRevision: revision,
  persistedAt: '2026-12-22T10:00:00.000Z', readbackAt: '2026-12-22T10:00:01.000Z',
  producerRecorded: true, verified: false };
const upload = { runId: 101, attempt: 2, artifactId: 777,
  feedDigest, archiveDigest: `sha256:${feedDigest}`, producerRecorded: true, verified: false };
const context = { ...identity, collectionJobId: 991, deploymentId: 800,
  headSha, feedArtifactId: 777, revision, feedDigest };
const evidence = JSON.parse(packEvidence({ context: { ...context, jobId: 991 }, persistence, upload,
  corroboration: { ...upload, consistent: true } }));
const collect = { id: 991, name: 'collect', run_id: 101, run_attempt: 2,
  steps: [{ name: 'Transfer only approved traffic within this run', conclusion: 'success',
    started_at: '2026-12-22T10:00:02Z', completed_at: '2026-12-22T10:00:20Z' },
  { name: 'Verify raw artifact digest', conclusion: 'success',
    started_at: '2026-12-22T10:00:20Z', completed_at: '2026-12-22T10:00:21Z' }] };
const deploy = { id: 992, name: 'deploy', run_id: 101, run_attempt: 2,
  conclusion: 'success', completed_at: '2026-12-22T10:02:00Z', steps: [
    { name: 'Deploy verified live site', conclusion: 'success',
      started_at: '2026-12-22T10:01:40Z', completed_at: '2026-12-22T10:01:55Z' }] };
const metadata = { repository: { id: 21, full_name: 'abinadwan/RepoPulse' },
  workflow: { id: 81, path: '.github/workflows/live-pages.yml' },
  run: { id: 101, workflow_id: 81, repository: { id: 21 }, run_attempt: 2,
    head_sha: headSha, path: '.github/workflows/live-pages.yml', head_branch: 'main', event: 'schedule' },
  jobs: [collect, deploy], artifacts: [{ id: 777, name: 'feed-101-2.json', digest: upload.archiveDigest,
    expired: false, created_at: '2026-12-22T10:00:10Z', workflow_run: { id: 101 } }],
  deployments: [{ id: 800, environment: 'github-pages', ref: 'main', sha: headSha,
    task: 'deploy', created_at: '2026-12-22T10:01:35Z', payload: {} }],
  statuses: [{ state: 'success', created_at: '2026-12-22T10:01:59Z',
    log_url: 'https://github.com/abinadwan/RepoPulse/actions/runs/101/job/992',
    target_url: 'https://github.com/abinadwan/RepoPulse/actions/runs/101/job/992',
    environment_url: 'https://abinadwan.github.io/RepoPulse/' }] };
const transport = async (url, options) => {
  assert.equal(url, 'https://abinadwan.github.io/RepoPulse/feed.json');
  assert.equal(options.redirect, 'error');
  return new Response(body, { headers: { 'content-type': 'application/json' } });
};
const verify = (overrides = {}) => verifyPostDeployment({ context, evidence, metadata,
  transport, now: () => Date.parse('2026-12-22T10:04:00Z'), ...overrides });

test('actual-shaped deployment status links exact attempt job and served digest', async () => {
  const result = await verify();
  assert.equal(result.publicationVerified, true);
  assert.equal(result.servedDigestVerified, true);
  assert.equal(result.collectionVerified, false);
  assert.equal(result.provenance.deploymentId, 800);
  assert.equal(result.provenance.feedDigest, feedDigest);
});

test('resolved identity and served bytes produce a retainable internal health envelope', async () => {
  const resolved = await resolveDeploymentIdentity({ context, jobs: metadata.jobs,
    getDeployments: async () => metadata.deployments,
    get: async () => metadata.statuses });
  const publication = await verify({ context: { ...context, deploymentId: resolved.deploymentId } });
  assert.equal(publication.publicationVerified, true);
  const calculated = calculateOperationalHealth({ context, evidence, metadata, publication,
    evaluationAt: '2026-12-22T10:04:00.000Z',
    observationStartedAt: '2026-12-22T10:03:00.000Z',
    observationEndedAt: '2026-12-22T10:04:00.000Z' });
  const envelope = { schemaVersion: 1, purpose: 'verified-operational-health',
    context: { repository: 'abinadwan/RepoPulse', repositoryId: context.repositoryId,
      workflowId: context.workflowId, runId: context.runId, attempt: context.attempt,
      headSha: context.headSha }, observation: { startedAt: '2026-12-22T10:03:00.000Z',
      endedAt: '2026-12-22T10:04:00.000Z' }, health: calculated.health };
  assert.equal(JSON.parse(JSON.stringify(envelope)).purpose, 'verified-operational-health');
  assert.equal(calculated.facts.publicationVerified, true);
  assert.equal(calculated.health.rates.deployment, null);
});

test('mismatched deployment and ambiguous reruns remain unknown', async () => {
  for (const altered of [
    { ...metadata, artifacts: [{ ...metadata.artifacts[0], digest: `sha256:${'a'.repeat(64)}` }] },
    { ...metadata, statuses: [{ ...metadata.statuses[0], log_url: 'https://github.com/abinadwan/RepoPulse/actions/runs/101/job/993' }] },
    { ...metadata, deployments: [{ ...metadata.deployments[0], sha: 'f'.repeat(40) }] },
    { ...metadata, deployments: [...metadata.deployments,
      { ...metadata.deployments[0], id: 801, created_at: '2026-12-22T10:03:00Z' }] },
    { ...metadata, statuses: [...metadata.statuses, metadata.statuses[0]] },
    { ...metadata, jobs: [...metadata.jobs, { ...deploy, id: 993 }] },
    { ...metadata, jobs: [{ ...collect, run_attempt: 1 }, deploy] }
  ]) assert.equal((await verify({ metadata: altered })).publicationVerified, false);
});

test('missing producer evidence or served-byte digest mismatch cannot produce proof', async () => {
  assert.equal((await verify({ evidence: null })).publicationVerified, false);
  assert.equal((await verify({ evidence: { ...evidence, upload: null } })).publicationVerified, false);
  assert.equal((await verify({ transport: async () => new Response('{"other":true}',
    { headers: { 'content-type': 'application/json' } }) })).publicationVerified, false);
});
