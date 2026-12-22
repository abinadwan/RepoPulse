import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireOperationalMetadata } from '../src/health/operational.mjs';
import { calculateHealth } from '../src/health/calculate.mjs';

const at = '2026-12-22T10:00:00.000Z';
const source = { owner: 'abinadwan', repo: 'RepoPulse', repositoryId: 12345, workflowId: 451487303,
  path: '.github/workflows/live-pages.yml', ref: 'refs/heads/main' };
const run = { id: 51019770921, repository: { id: source.repositoryId }, workflow_id: source.workflowId, path: source.path,
  head_branch: 'main', head_sha: '100baa774362d7a40632c2100ad72080b3243616', event: 'schedule',
  run_attempt: 1, created_at: '2026-12-22T09:15:15Z', status: 'completed', conclusion: 'success' };
const jobs = [{ id: 1, run_id: run.id, run_attempt: 1, name: 'collect', conclusion: 'success',
  completed_at: '2026-12-22T09:15:58Z' }, { id: 2, run_id: run.id, run_attempt: 1,
  name: 'deploy', conclusion: 'success', completed_at: '2026-12-22T09:16:28Z' }];
const artifact = { id: 3, name: 'feed.json', expired: false, expires_at: '2026-12-23T09:15:54Z',
  digest: 'sha256:abc', workflow_run: { id: run.id, head_sha: run.head_sha } };
const fixture = { '/repos/abinadwan/RepoPulse': { id: source.repositoryId, full_name: 'abinadwan/RepoPulse' },
  '/repos/abinadwan/RepoPulse/actions/workflows/451487303':
  { id: source.workflowId, path: source.path, state: 'active' },
  '/repos/abinadwan/RepoPulse/actions/runs/51019770921': run,
  '/repos/abinadwan/RepoPulse/actions/runs/51019770921/attempts/1': run,
  '/repos/abinadwan/RepoPulse/actions/runs/51019770921/attempts/1/jobs?per_page=100&page=1':
    { total_count: 2, jobs },
  '/repos/abinadwan/RepoPulse/actions/runs/51019770921/artifacts?per_page=100&page=1':
    { total_count: 1, artifacts: [artifact] },
  '/repos/abinadwan/RepoPulse/git/ref/heads/repopulse-state':
    { ref: 'refs/heads/repopulse-state', object: { type: 'commit', sha: 'state-commit' } } };
const exercise = (changes = {}, opts = {}) => { const data = { ...fixture, ...changes }; const calls = [];
  const transport = async route => { calls.push(route); return { status: data[route] ? 200 : 404, data: data[route] }; };
  return acquireOperationalMetadata({ source, runId: run.id, attempt: 1, transport,
    clock: () => Date.parse(at), schedule: async () => {}, evaluationAt: at, ...opts }).then(result => ({ result, calls })); };

test('operational metadata pins workflow, attempt and jobs but withholds health success', async () => {
  const { result, calls } = await exercise();
  assert.equal(result.state, 'partial');
  assert.equal(result.run.id, run.id);
  assert.equal(result.jobs.length, 2);
  assert.equal(result.runArtifacts[0].expiresAt, artifact.expires_at);
  assert.equal(result.artifacts.length, 0, 'run artifacts cannot be assigned to an attempt');
  assert.equal(result.stateRef.sha, 'state-commit');
  assert.equal(result.collectionVerified, false);
  assert.equal(result.run.mode, 'unknown');
  assert.equal(result.publicationVerified, false);
  assert.equal(result.inventoryComplete, false);
  assert.equal(calculateHealth(result.evidence, at).rates.pipeline, null);
  assert.equal(calculateHealth(result.evidence, at).latest.deployment, 'unknown');
  assert.equal(calls.length, 7);
});

test('operational metadata rejects cross-attempt jobs and missing pages', async () => {
  const route = '/repos/abinadwan/RepoPulse/actions/runs/51019770921/attempts/1/jobs?per_page=100&page=1';
  assert.equal((await exercise({ [route]: { total_count: 2, jobs: [{ ...jobs[0], run_attempt: 2 }, jobs[1]] } })).result.state, 'unknown');
  assert.equal((await exercise({ [route]: { total_count: 3, jobs } })).result.state, 'unknown');
  assert.equal((await exercise({ [route]: { total_count: 2, jobs, next: 'https://evil.invalid/' } })).result.state, 'unknown');
});

test('operational metadata rejects workflow substitution and bounds requests', async () => {
  assert.equal((await exercise({ '/repos/abinadwan/RepoPulse/actions/runs/51019770921':
    { ...run, workflow_id: 1 } })).result.state, 'unknown');
  assert.equal((await exercise({}, { budgets: { maxRequests: 2 } })).result.state, 'unknown');
});

test('older attempt remains a partial observation after a later rerun', async () => {
  const route = '/repos/abinadwan/RepoPulse/actions/runs/51019770921';
  const { result } = await exercise({ [route]: { ...run, run_attempt: 2, status: 'in_progress', conclusion: null } });
  assert.equal(result.state, 'partial');
  assert.equal(result.run.attempt, 1);
  assert.equal(result.runArtifacts.length, 1);
  assert.equal(result.artifacts.length, 0);
});

test('run-level artifacts cannot acquire attempt-specific or served proof', async () => {
  const { result } = await exercise({ '/repos/abinadwan/RepoPulse/actions/runs/51019770921/artifacts?per_page=100&page=1':
    { total_count: 2, artifacts: [artifact, { ...artifact, id: 4, name: 'github-pages-2' }] } });
  assert.equal(result.state, 'partial');
  assert.equal(result.runArtifacts.length, 2);
  assert.deepEqual(result.artifacts, []);
  assert.equal(result.publicationVerified, false);
  assert.equal(result.evidence.asOfVerified, false);
});

test('numeric repository substitution and missing identity fail closed', async () => {
  const path = '/repos/abinadwan/RepoPulse';
  assert.equal((await exercise({ [path]: { id: 9, full_name: 'abinadwan/RepoPulse' } })).result.state, 'unknown');
  assert.equal((await exercise({ [path]: { full_name: 'abinadwan/RepoPulse' } })).result.state, 'unknown');
  assert.equal((await exercise({}, { source: { ...source, repositoryId: undefined } })).result.state, 'unknown');
});

test('manual dispatch cannot establish collect mode from event alone', async () => {
  const manual = { ...run, event: 'workflow_dispatch' };
  const { result } = await exercise({ '/repos/abinadwan/RepoPulse/actions/runs/51019770921': manual,
    '/repos/abinadwan/RepoPulse/actions/runs/51019770921/attempts/1': manual });
  assert.equal(result.state, 'partial');
  assert.equal(result.run.mode, 'unknown');
  assert.equal(result.evidence.inventoryComplete, false);
});

test('deadline aborts a hanging injected transport and settles unknown', async () => {
  let aborted = false;
  const transport = (_route, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(signal.reason); }, { once: true });
  });
  const result = await Promise.race([
    acquireOperationalMetadata({ source, runId: run.id, attempt: 1, transport,
      clock: () => Date.now(), schedule: async () => {}, evaluationAt: at, budgets: { maxDurationMs: 15 } }),
    new Promise((_resolve, reject) => setTimeout(() => reject(Error('deadline did not settle')), 500))
  ]);
  assert.equal(result.state, 'unknown');
  assert.equal(aborted, true);
});
