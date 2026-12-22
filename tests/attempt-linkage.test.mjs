import test from 'node:test';
import assert from 'node:assert/strict';
import { bindCollectionJob, bindFeedArtifact, resolveCollectionIdentity,
  resolveFeedArtifact } from '../src/automation/attempt-linkage.mjs';

const context = { repository: 'abinadwan/RepoPulse', repositoryId: 21, workflowId: 81,
  runId: 101, attempt: 2, jobId: 991 };
const repository = { id: 21, full_name: context.repository };
const workflow = { id: 81, path: '.github/workflows/live-pages.yml' };
const run = { id: 101, run_attempt: 2, workflow_id: 81, repository: { id: 21 } };
const collect = { id: 991, name: 'collect', run_id: 101, run_attempt: 2, steps: [
  { name: 'Transfer only approved traffic within this run', conclusion: 'success',
    started_at: '2026-12-22T10:00:00Z', completed_at: '2026-12-22T10:00:20Z' }] };
const upload = { runId: 101, attempt: 2, artifactId: 777,
  feedDigest: 'a'.repeat(64), archiveDigest: `sha256:${'b'.repeat(64)}` };
const artifact = { id: 777, name: 'feed-101-2.json', digest: upload.archiveDigest, expired: false,
  created_at: '2026-12-22T10:00:10Z', workflow_run: { id: 101 } };
const transport = routes => async (url, options) => {
  assert.equal(new URL(url).origin, 'https://api.github.com');
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.headers.authorization, 'Bearer synthetic-token');
  return Response.json(routes[new URL(url).pathname + new URL(url).search]);
};
const prefix = '/repos/abinadwan/RepoPulse';
const routes = { [prefix]: repository, [`${prefix}/actions/runs/101/attempts/2`]: run,
  [`${prefix}/actions/workflows/81`]: workflow,
  [`${prefix}/actions/runs/101/attempts/2/jobs?per_page=100&page=1`]: { total_count: 1, jobs: [collect] },
  [`${prefix}/actions/runs/101/artifacts?per_page=100&page=1`]: { total_count: 1, artifacts: [artifact] } };

test('authenticated metadata resolves numeric job and exact attempt without verification inflation', async () => {
  const result = await resolveCollectionIdentity({ repository: context.repository,
    repositoryId: 21, runId: 101, attempt: 2,
    workflowRef: 'abinadwan/RepoPulse/.github/workflows/live-pages.yml@refs/heads/main',
    jobName: 'collect', token: 'synthetic-token', transport: transport(routes) });
  assert.deepEqual(result, { ...context, jobName: 'collect' });
  assert.equal(bindCollectionJob({ context, repository, workflow, run, jobs: [collect] }).verified, false);
  assert.equal(bindCollectionJob({ context, repository, workflow, run,
    jobs: [{ ...collect, run_attempt: 1 }] }).consistent, false);
  assert.equal(bindCollectionJob({ context, repository, workflow, run,
    jobs: [collect, { ...collect, id: 992 }] }).consistent, false);
});

test('exact attempt artifact name, job upload step and independent metadata are all required', async () => {
  const identity = { ...context, jobName: 'collect' };
  const result = await resolveFeedArtifact({ identity, upload, token: 'synthetic-token', transport: transport(routes) });
  assert.equal(result.consistent, true);
  assert.equal(result.verified, false);
  assert.equal(bindFeedArtifact({ identity, upload: { ...upload, archiveDigest: 'b'.repeat(64) },
    jobs: [collect], artifacts: [artifact] }).consistent, true);
  for (const altered of [
    { ...artifact, name: 'feed-101-1' }, { ...artifact, id: 999 },
    { ...artifact, created_at: '2026-12-22T11:00:00Z' },
    { ...artifact, digest: `sha256:${'c'.repeat(64)}` }
  ]) assert.equal(bindFeedArtifact({ identity, upload, jobs: [collect], artifacts: [altered] }).consistent, false);
  assert.equal(bindFeedArtifact({ identity: { ...identity, attempt: 1 }, upload,
    jobs: [collect], artifacts: [artifact] }).consistent, false);
  assert.equal(bindFeedArtifact({ identity, upload, jobs: [collect], artifacts: [] }).consistent, false);
});
