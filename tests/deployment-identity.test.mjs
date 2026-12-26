import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveDeploymentIdentity } from '../src/health/deployment-identity.mjs';

const headSha = 'e'.repeat(40);
const context = { runId: 101, attempt: 2, headSha };
const job = { id: 992, name: 'deploy', run_id: 101, run_attempt: 2, conclusion: 'success',
  completed_at: '2026-12-22T10:02:00Z', steps: [{ name: 'Deploy verified live site',
    conclusion: 'success', started_at: '2026-12-22T10:01:40Z', completed_at: '2026-12-22T10:01:55Z' }] };
const deployment = { id: 800, environment: 'github-pages', ref: 'main', sha: headSha,
  task: 'deploy', created_at: '2026-12-22T10:01:35Z' };
const status = { state: 'success', created_at: '2026-12-22T10:01:59Z',
  log_url: 'https://github.com/abinadwan/RepoPulse/actions/runs/101/job/992',
  target_url: 'https://github.com/abinadwan/RepoPulse/actions/runs/101/job/992',
  environment_url: 'https://abinadwan.github.io/RepoPulse/' };
const resolve = (options = {}) => resolveDeploymentIdentity({ context, jobs: [job],
  getDeployments: async () => [deployment], get: async () => [status], wait: async () => {}, ...options });

test('workflow no longer reads the nonexistent deployment_id output', async () => {
  const workflow = await readFile(new URL('../.github/workflows/live-pages.yml', import.meta.url), 'utf8');
  assert.match(workflow, /actions\/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346/);
  assert.doesNotMatch(workflow, /outputs\.deployment_id|DEPLOYMENT_ID:/);
  assert.match(workflow, /deployments: read/);
});

test('resolves exact successful attempt and ignores a different deployment on the same SHA', async () => {
  const other = { ...deployment, id: 801 };
  const result = await resolve({ getDeployments: async () => [other, deployment],
    get: async route => route.includes('/801/') ? [{ ...status,
      log_url: status.log_url.replace('/101/', '/100/'),
      target_url: status.target_url.replace('/101/', '/100/') }] : [status] });
  assert.equal(result.deploymentId, 800);
});

test('rejects incorrect run, attempt, job, environment and unsuccessful status', async () => {
  for (const options of [
    { context: { ...context, runId: 102 } }, { context: { ...context, attempt: 1 } },
    { jobs: [{ ...job, id: 993 }] },
    { getDeployments: async () => [{ ...deployment, environment: 'other' }] },
    { get: async () => [{ ...status, state: 'failure' }] },
    { get: async () => [{ ...status, target_url: 'https://github.com/other/job' }] }
  ]) await assert.rejects(resolve(options));
});

test('rejects missing, ambiguous and contradictory deployment identities', async () => {
  await assert.rejects(resolve({ getDeployments: async () => [] }));
  await assert.rejects(resolve({ getDeployments: async () => [deployment, { ...deployment, id: 801 }] }));
  await assert.rejects(resolve({ get: async () => [status, status] }));
  await assert.rejects(resolve({ getDeployments: async () => [{ ...deployment,
    created_at: '2026-12-22T10:05:00Z' }] }));
});

test('bounded retry accepts delayed deployment metadata and fails on API permission errors', async () => {
  let calls = 0;
  const result = await resolve({ getDeployments: async () => ++calls === 1 ? [] : [deployment] });
  assert.equal(result.deploymentId, 800);
  assert.equal(calls, 2);
  let statusCalls = 0;
  const delayed = await resolve({ get: async () => ++statusCalls === 1 ? [] : [status] });
  assert.equal(delayed.deploymentId, 800);
  assert.equal(statusCalls, 2);
  await assert.rejects(resolve({ get: async () => { throw Error('403'); } }), /403/);
});

test('contradictory status for the exact job is rejected', async () => {
  await assert.rejects(resolve({ get: async () => [status, { ...status, state: 'failure' }] }));
});
