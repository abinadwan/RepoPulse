import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireOperationalInventory, OperationalInventoryError } from '../src/health/operational-inventory.mjs';

const at = '2026-12-24T00:00:00.000Z';
const root = '/repos/abinadwan/RepoPulse';
const windowStart = new Date(Date.parse(at) - 30 * 86400000).toISOString();
const listRoute = page => `${root}/actions/workflows/7/runs?branch=main&created=${encodeURIComponent(`${windowStart}..${at}`)}&per_page=100&page=${page}`;
const run = (id, extra = {}) => ({ id, workflow_id: 7, head_branch: 'main',
  created_at: new Date(Date.parse(at) - 1000).toISOString(),
  path: '.github/workflows/live-pages.yml', event: 'schedule',
  repository: { id: 21, full_name: 'abinadwan/RepoPulse' }, head_sha: 'a'.repeat(40),
  run_attempt: 1, status: 'completed', conclusion: 'success', ...extra });
function fixture(runs, overrides = {}) {
  const calls = [];
  const transport = async (route, options) => {
    calls.push([route, options]);
    const match = /page=(\d+)$/.exec(route);
    const page = Number(match?.[1]);
    let data;
    if (route.includes('/workflows/')) {
      const filtered = runs.filter(r => Date.parse(r.created_at) >= Date.parse(windowStart) && Date.parse(r.created_at) <= Date.parse(at));
      data = { total_count: filtered.length,
        workflow_runs: filtered.slice((page - 1) * 100, page * 100) };
    }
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
  const result = await acquire(transport, { budgets: { maxRequests: 500, maxPages: 250 } });
  assert.equal(result.complete, true);
  assert.equal(result.reconciledListing, true);
  assert.equal(result.verifiedSuccess, false);
  assert.equal(result.atomicSnapshot, false);
  assert.equal(result.runs.length, 101);
  assert.deepEqual(result.runs[0].attempts.map(a => a.number), [1, 2]);
  assert.equal(calls.filter(([route]) => route.includes('/workflows/')).length, 4);
  assert.ok(calls.every(([route, opts]) => route.startsWith(root) && opts.token === 'synthetic'));
  assert.ok(calls.filter(([route]) => route.includes('/workflows/')).every(([route]) => route === listRoute(1) || route === listRoute(2)));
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
  const broken = fixture(runs, { [listRoute(2)]:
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
test('reconciles exact jobs on both passes, including skipped and active null timestamps', async () => {
  const runs = [run(1, { status: 'in_progress', conclusion: null })];
  const { transport } = fixture(runs);
  let reads = 0;
  const jobRoute = `${root}/actions/runs/1/attempts/1/jobs?per_page=100&page=1`;
  await assert.rejects(acquire(async (route, options) => {
    const response = await transport(route, options);
    if (route === jobRoute && ++reads === 2) response.data.jobs[0].conclusion = 'skipped';
    return response;
  }), e => e.code === 'inventory_unreconciled');
  const skipped = fixture([run(2)]);
  const skippedRoute = `${root}/actions/runs/2/attempts/1/jobs?per_page=100&page=1`;
  const observed = await acquire(async (route, options) => {
    const response = await skipped.transport(route, options);
    if (route === skippedRoute) response.data.jobs[0] = { id: 21, run_id: 2, run_attempt: 1,
      name: 'deploy', status: 'completed', conclusion: 'skipped', started_at: null, completed_at: null };
    return response;
  });
  assert.equal(observed.runs[0].attempts[0].jobs[0].completedAt, null);
});

test('retains inspect-evidence without treating its conclusion as a collection stage', async () => {
  const listed = [run(7)];
  const { transport } = fixture(listed);
  const result = await acquire(async (route, options) => {
    const response = await transport(route, options);
    if (route.endsWith('/jobs?per_page=100&page=1')) response.data = { total_count: 2,
      jobs: [...response.data.jobs, { id: 73, run_id: 7, run_attempt: 1,
        name: 'inspect-evidence', status: 'completed', conclusion: 'success' }] };
    return response;
  });
  assert.deepEqual(result.runs[0].attempts[0].jobs.map(job => job.name), ['collect', 'inspect-evidence']);
  assert.equal(result.verifiedSuccess, false);
});
test('fails closed on stray historical records, response bytes, and an unresponsive transport', async () => {
  const old = run(1, { created_at: new Date(Date.parse(windowStart) - 1).toISOString() });
  const historical = fixture([old]);
  await assert.rejects(acquire(async (route, options) => {
    const response = await historical.transport(route, options);
    if (route.includes('/workflows/')) response.data = { total_count: 1, workflow_runs: [old] };
    return response;
  }), e => e.code === 'out_of_window');
  const ordinary = fixture([run(2)]);
  await assert.rejects(acquire(ordinary.transport, { budgets: { maxBytes: 10 } }),
    e => e.code === 'byte_budget');
  await assert.rejects(acquire(() => new Promise(() => {}), { budgets: { maxDurationMs: 15 } }),
    e => e.code === 'deadline');
});
