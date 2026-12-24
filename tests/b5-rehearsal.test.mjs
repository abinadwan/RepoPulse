import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalDigest, inspectRehearsal, syntheticFilename, syntheticPayload } from '../src/automation/b5-rehearsal.mjs';

const prefix = '/repos/abinadwan/RepoPulse';
const artifact = { id: 900, name: 'b5-synthetic-200-2.json', digest: `sha256:${'b'.repeat(64)}`,
  created_at: '2026-12-22T10:00:10Z', expires_at: '2027-02-05T10:00:10Z',
  workflow_run: { id: 200, head_sha: 'a'.repeat(40) } };
const routes = { [prefix]: { id: 123, full_name: 'abinadwan/RepoPulse' },
  [`${prefix}/actions/runs/200/attempts/2`]: { id: 200, run_attempt: 2, workflow_id: 55,
    repository: { id: 123 }, head_sha: 'a'.repeat(40), event: 'workflow_dispatch' },
  [`${prefix}/actions/workflows/55`]: { id: 55, path: '.github/workflows/b5-rehearsal.yml' },
  [`${prefix}/actions/runs/200/attempts/2/jobs?per_page=100&page=1`]: { total_count: 1,
    jobs: [{ id: 777, run_id: 200, run_attempt: 2, name: 'produce',
      steps: [{ name: 'Upload synthetic observation', started_at: '2026-12-22T10:00:00Z',
        completed_at: '2026-12-22T10:00:20Z', conclusion: 'success' }] }] },
  [`${prefix}/actions/runs/200/artifacts?per_page=100&page=1`]: { total_count: 1, artifacts: [artifact] } };
const transport = data => async (url, options) => {
  assert.equal(new URL(url).origin, 'https://api.github.com');
  assert.equal(options.headers.authorization, 'Bearer synthetic-token');
  assert.equal(options.redirect, 'error');
  return Response.json(data[new URL(url).pathname + new URL(url).search]);
};
const args = { repositoryId: 123, runId: 200, attempt: 2, headSha: 'a'.repeat(40),
  token: 'synthetic-token', artifactId: 900, artifactDigest: artifact.digest,
  producerJobId: 777, payload: syntheticPayload(200, 2), stage: 'inspect' };

test('synthetic cross-job inspection reports only bounded whitelisted identities and timing', async () => {
  const result = await inspectRehearsal({ ...args, transport: transport(routes) });
  assert.equal(result.workflowId, 55);
  assert.equal(result.producerJobId, 777);
  assert.equal(result.crossJobTransfer, true);
  assert.equal(result.requestedRetentionDays, 45);
  assert.equal(result.observedRetentionHours, 1080);
  assert.equal(result.evidenceKind, 'synthetic-rehearsal-only');
  assert.equal(JSON.stringify(result).includes('synthetic-token'), false);
});

test('raw upload uses attempt-specific filename and accepts unprefixed action digest', async () => {
  assert.equal(syntheticFilename(200, 2), 'b5-synthetic-200-2.json');
  const result = await inspectRehearsal({ ...args, artifactDigest: 'b'.repeat(64), transport: transport(routes) });
  assert.equal(result.archiveDigest, artifact.digest);
  const alternate = structuredClone(routes);
  alternate[`${prefix}/actions/runs/200/artifacts?per_page=100&page=1`].artifacts[0].digest = 'b'.repeat(64);
  assert.equal((await inspectRehearsal({ ...args, transport: transport(alternate) })).archiveDigest, artifact.digest);
  for (const malformed of ['sha256:xyz', 'SHA256:' + 'b'.repeat(64), 'b'.repeat(63)]) {
    assert.equal(canonicalDigest(malformed), null);
    await assert.rejects(inspectRehearsal({ ...args, artifactDigest: malformed, transport: transport(routes) }));
  }
  await assert.rejects(inspectRehearsal({ ...args, artifactDigest: 'c'.repeat(64), transport: transport(routes) }));
  const oldName = structuredClone(routes);
  oldName[`${prefix}/actions/runs/200/artifacts?per_page=100&page=1`].artifacts[0].name = 'b5-synthetic.json';
  await assert.rejects(inspectRehearsal({ ...args, artifactDigest: 'b'.repeat(64), transport: transport(oldName) }));
});

test('branch push rehearsal accepts only matching authenticated event', async () => {
  const pushed = structuredClone(routes);
  pushed[`${prefix}/actions/runs/200/attempts/2`].event = 'push';
  assert.equal((await inspectRehearsal({ ...args, event: 'push', transport: transport(pushed) })).crossJobTransfer, true);
  await assert.rejects(inspectRehearsal({ ...args, event: 'workflow_dispatch', transport: transport(pushed) }));
});

test('rerun, substituted job, artifact or missing metadata fails closed', async () => {
  for (const changed of [{ ...args, attempt: 1 }, { ...args, producerJobId: 778 },
    { ...args, artifactId: 901 }, { ...args, payload: Buffer.from('private') }]) {
    await assert.rejects(inspectRehearsal({ ...changed, transport: transport(routes) }));
  }
  const missing = { ...routes, [`${prefix}/actions/runs/200/artifacts?per_page=100&page=1`]:
    { total_count: 1, artifacts: [] } };
  await assert.rejects(inspectRehearsal({ ...args, transport: transport(missing) }));
});
