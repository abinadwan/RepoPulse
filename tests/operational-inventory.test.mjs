import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireOperationalInventory, OperationalInventoryError } from '../src/health/operational-inventory.mjs';

const at = '2026-12-24T00:00:00.000Z';
const root = '/repos/abinadwan/RepoPulse';
const run = (id, extra = {}) => ({ id, workflow_id: 7, head_branch: 'main',
  created_at: new Date(Date.parse(at) - 1000).toISOString(),
  path: '.github/workflows/live-pages.yml', event: 'schedule',
  repository: { full_name: 'abinadwan/RepoPulse' }, head_sha: 'a'.repeat(40),
  run_attempt: 1, status: 'completed', conclusion: 'success', ...extra });
function fixture(runs, overrides = {}) {
  const calls = [];
  const transport = async (route, options) => {
    calls.push([route, options]);
    const match = /page=(\d+)$/.exec(route);
    const page = Number(match?.[1]);
    let data;
    if (route.includes('/workflows/')) data = { total_count: runs.length,
      workflow_runs: runs.slice((page - 1) * 100, page * 100) };
    else {
      const attempt = /\/runs\/(\d+)\/attempts\/(\d+)/.exec(route);
      const id = Number(attempt?.[1]), number = Number(attempt?.[2]);
      if (route.endsWith('/jobs?per_page=100&page=' + page)) data = { total_count: 1,
        jobs: page === 1 ? [{ id: id * 10 + number, run_id: id, run_attempt: number,
          name: 'collect', status: 'completed', conclusion: 'success' }] : [] };
      else data = { ...runs.find(r => r.id === id), run_attempt: number };
    }
    return { status: 200, data: overrides[route] ?? data };
  };
  return { calls, transport };
}
const acquire = (transport, extras = {}) => acquireOperationalInventory({ transport, token: 'synthetic', workflowId: 7,
  evaluationAt: at, ...extras });
test('paginates fixed authenticated routes and maps every exact attempt and job', async () => {
  const runs = Array.from({ length: 101 }, (_, n) => run(n + 1, { run_attempt: n === 0 ? 2 : 1 }));
  const { transport, calls } = fixture(runs);
  const result = await acquire(transport, { budgets: { maxRequests: 250, maxPages: 120 } });
  assert.equal(result.complete, false);
  assert.equal(result.reconciledListing, true);
  assert.equal(result.verifiedSuccess, false);
  assert.equal(result.atomicSnapshot, false);
  assert.equal(result.runs.length, 101);
  assert.deepEqual(result.runs[0].attempts.map(a => a.number), [1, 2]);
  assert.equal(calls.filter(([route]) => route.includes('/workflows/')).length, 4);
  assert.ok(calls.every(([route, opts]) => route.startsWith(root) && opts.token === 'synthetic'));
});
test('active and inclusive 30-day boundary remain raw evidence', async () => {
  const boundary = new Date(Date.parse(at) - 30 * 86400000).toISOString();
  const { transport } = fixture([run(1, { created_at: boundary, status: 'in_progress', conclusion: null }),
    run(2, { created_at: new Date(Date.parse(boundary) - 1).toISOString() })]);
  const result = await acquire(transport);
  assert.deepEqual(result.runs.map(r => r.id), [1]);
  assert.equal(result.runs[0].conclusion, null);
});
test('fails closed on missing pagination and second-pass changes', async () => {
  const runs = Array.from({ length: 101 }, (_, n) => run(n + 1));
  const broken = fixture(runs, { [`${root}/actions/workflows/7/runs?branch=main&per_page=100&page=2`]:
    { total_count: 101, workflow_runs: [] } });
  await assert.rejects(acquire(broken.transport), e => e instanceof OperationalInventoryError && e.code === 'pagination_gap');
  let reads = 0;
  const stable = fixture([run(1)]);
  await assert.rejects(acquire(async (route, options) => {
    const response = await stable.transport(route, options);
    if (route.includes('/workflows/') && ++reads === 2) response.data.workflow_runs[0] = run(1, { run_attempt: 2 });
    return response;
  }), e => e.code === 'inventory_unreconciled');
});
test('fails closed on rerun attempt and job identity gaps', async () => {
  const runs = [run(1, { run_attempt: 2 })];
  const missing = fixture(runs, { [`${root}/actions/runs/1/attempts/2`]: run(1, { run_attempt: 1 }) });
  await assert.rejects(acquire(missing.transport), e => e.code === 'attempt_gap');
  const wrong = fixture(runs, { [`${root}/actions/runs/1/attempts/1/jobs?per_page=100&page=1`]:
    { total_count: 1, jobs: [{ id: 11, run_id: 2, run_attempt: 1 }] } });
  await assert.rejects(acquire(wrong.transport), e => e.code === 'job_identity');
});
