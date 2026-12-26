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
    if (route.includes('/contents/')) {
      data = { type: 'file', path: '.github/workflows/live-pages.yml',
        sha: '241ad5ca58b6a35169e930418c01f7769931a330' };
    } else if (route.includes('/actions/workflows/')) {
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
test('normalizes API UTC seconds and milliseconds before identity and reconciliation', async () => {
  const created = '2026-12-23T23:59:57.000Z';
  const started = '2026-12-23T23:59:58.000Z';
  const completed = '2026-12-23T23:59:59.000Z';
  const base = fixture([run(1, { created_at: created, run_started_at: started, updated_at: completed })]);
  let pass = 0;
  const result = await acquire(async (route, options) => {
    const response = structuredClone(await base.transport(route, options));
    if (route.includes('/actions/workflows/')) pass++;
    const records = response.data.workflow_runs ?? response.data.jobs ?? [response.data];
    for (const record of records) {
      if (response.data.jobs) Object.assign(record, { started_at: started, completed_at: completed });
      // Listing and exact attempts deliberately use different equivalent forms.
      if (pass === 1 ? route.includes('/actions/workflows/') || !!response.data.jobs : !route.includes('/actions/workflows/')) {
        for (const key of ['created_at', 'updated_at', 'run_started_at', 'started_at', 'completed_at']) {
          if (record[key]) record[key] = record[key].replace('.000Z', 'Z');
        }
      }
    }
    return response;
  });
  assert.equal(result.evaluationAt, at);
  assert.equal(result.runs[0].createdAt, created);
  assert.equal(result.runs[0].updatedAt, completed);
  assert.equal(result.runs[0].attempts[0].startedAt, started);
  assert.equal(result.runs[0].attempts[0].completionUpperBoundAt, completed);
  assert.equal(result.runs[0].attempts[0].jobs[0].startedAt, started);
  assert.equal(result.runs[0].attempts[0].jobs[0].completedAt, completed);
  assert.ok(base.calls.filter(([route]) => route.includes('/actions/workflows/')).every(([route]) => route === listRoute(1)));
});
test('strict UTC timestamp grammar rejects rollover, offsets and unsupported precision', async () => {
  const invalid = ['2026-02-30T00:00:00Z', '2026-12-24T24:00:00Z', '2026-12-23T23:59:60Z',
    '2026-12-24T00:00:00+00:00', '2026-12-24T00:00:00', '2026-12-24',
    '2026-12-24T00:00:00.0Z', '2026-12-24T00:00:00.0000Z',
    '2026-12-24t00:00:00z', ' 2026-12-24T00:00:00Z', '+002026-12-24T00:00:00.000Z', 0, {}];
  for (const evaluationAt of [...invalid, at.replace('.000Z', 'Z')]) {
    await assert.rejects(acquire(() => assert.fail('invalid boundary must not request'), { evaluationAt }),
      e => e.code === 'invalid_boundary');
  }
  for (const [route, key, code] of [
    [listRoute(1), 'created_at', 'run_identity'], [listRoute(1), 'updated_at', 'run_identity'],
    [listRoute(1), 'run_started_at', 'run_identity'],
    [`${root}/actions/runs/1/attempts/1`, 'created_at', 'attempt_gap'],
    [`${root}/actions/runs/1/attempts/1`, 'run_started_at', 'attempt_gap'],
    [`${root}/actions/runs/1/attempts/1`, 'updated_at', 'attempt_gap'],
    [`${root}/actions/runs/1/attempts/1/jobs?per_page=100&page=1`, 'started_at', 'job_identity'],
    [`${root}/actions/runs/1/attempts/1/jobs?per_page=100&page=1`, 'completed_at', 'job_identity']]) {
    for (const value of invalid) {
      const base = fixture([run(1)]);
      await assert.rejects(acquire(async (requested, options) => {
        const response = await base.transport(requested, options);
        if (requested === route) (response.data.workflow_runs?.[0] ?? response.data.jobs?.[0] ?? response.data)[key] = value;
        return response;
      }), e => e.code === code, `${key}: ${JSON.stringify(value)}`);
    }
  }
});
test('seconds retain half-open window endpoints and valid leap-day milliseconds', async () => {
  const base = fixture([run(1, { created_at: windowStart.replace('.000Z', 'Z') }),
    run(2, { created_at: at.replace('.000Z', 'Z') })]);
  const result = await acquire(base.transport);
  assert.deepEqual(result.runs.map(r => r.id), [1]);
  assert.equal(result.runs[0].createdAt, windowStart);
  const empty = fixture([]);
  const leap = await acquire(empty.transport, { evaluationAt: '2024-02-29T12:34:56.123Z' });
  assert.equal(leap.evaluationAt, '2024-02-29T12:34:56.123Z');
});
test('binds first attempts and reruns with distinct logical and attempt creation instants', async () => {
  const logical = '2026-12-18T11:47:50Z';
  const rerun = '2026-12-18T11:50:53Z';
  const first = '2026-12-17T15:53:37Z';
  const base = fixture([run(1, { created_at: logical, run_attempt: 2 }), run(2, { created_at: first })], {
    [`${root}/actions/runs/1/attempts/2`]: run(1, { run_attempt: 2, created_at: rerun,
      run_started_at: '2026-12-18T11:50:52Z', updated_at: '2026-12-18T11:51:16Z' }),
    [`${root}/actions/runs/2/attempts/1`]: run(2, { created_at: '2026-12-17T15:53:38Z',
      run_started_at: first })
  });
  const result = await acquire(base.transport);
  assert.equal(result.runs[0].createdAt, '2026-12-18T11:47:50.000Z');
  assert.equal(result.runs[0].attempts[1].createdAt, '2026-12-18T11:50:53.000Z');
  assert.equal(result.runs[1].attempts[0].createdAt, '2026-12-17T15:53:38.000Z');
});

test('accepts pinned legacy build deployments without classifying them as collection', async () => {
  const key = `${root}/contents/.github/workflows/live-pages.yml?ref=${'a'.repeat(40)}`;
  const jobs = [ { id: 91, run_id: 1, run_attempt: 1, name: 'build',
    status: 'completed', conclusion: 'success' } ];
  const base = fixture([run(1, { event: 'workflow_dispatch' })], {
    [key]: { type: 'file', path: '.github/workflows/live-pages.yml', sha: '989e84b77d4897073780948686bbbc6e210529bd' },
    [`${root}/actions/runs/1/attempts/1/jobs?per_page=100&page=1`]: { total_count: 1, jobs }
  });
  const result = await acquire(base.transport);
  assert.equal(result.runs[0].workflowRole, 'legacy');
  assert.equal(result.runs[0].attempts[0].jobs[0].name, 'build');
  assert.equal(base.calls.filter(([route]) => route === key).length, 1);
});

test('unknown pinned workflow definitions do not authorize historical job roles', async () => {
  const base = fixture([run(1)], {
    [`${root}/contents/.github/workflows/live-pages.yml?ref=${'a'.repeat(40)}`]:
      { type: 'file', path: '.github/workflows/live-pages.yml', sha: '0'.repeat(40) }
  });
  await assert.rejects(acquire(base.transport), e => e.code === 'workflow_definition');
});

test('normalization does not hide different creation instants or reconciliation changes', async () => {
  const base = fixture([run(1)]);
  await assert.rejects(acquire(async (route, options) => {
    const response = await base.transport(route, options);
    if (route.endsWith('/attempts/1')) response.data.created_at = '2026-12-23T23:59:58Z';
    return response;
  }), e => e.code === 'attempt_gap');
  let reads = 0;
  await assert.rejects(acquire(async (route, options) => {
    const response = await base.transport(route, options);
    if (route.endsWith('/attempts/1')) response.data.run_started_at = ++reads === 1 ?
      '2026-12-23T23:59:59Z' : '2026-12-23T23:59:59.001Z';
    return response;
  }), e => e.code === 'inventory_unreconciled');
});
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
  assert.equal(calls.filter(([route]) => route.includes('/actions/workflows/')).length, 4);
  assert.ok(calls.every(([route, opts]) => route.startsWith(root) && opts.token === 'synthetic'));
  assert.ok(calls.filter(([route]) => route.includes('/actions/workflows/')).every(([route]) => route === listRoute(1) || route === listRoute(2)));
});
test('rejects a GitHub filtered search at the result cap and enforces the request budget', async () => {
  const capped = fixture([], { [listRoute(1)]: { total_count: 1000, workflow_runs: [] } });
  await assert.rejects(acquire(capped.transport), e => e.code === 'search_limit');
  const limited = fixture([run(1)]);
  await assert.rejects(acquire(limited.transport, { budgets: { maxRequests: 1 } }), e => e.code === 'request_budget');
  assert.equal(limited.calls.length, 1);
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
    if (route.includes('/actions/workflows/') && ++reads === 2) response.data.workflow_runs[0] = run(1, { updated_at: '2026-12-23T23:59:59Z' });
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
    if (route.includes('/actions/workflows/')) response.data = { total_count: 1, workflow_runs: [old] };
    return response;
  }), e => e.code === 'out_of_window');
  const ordinary = fixture([run(2)]);
  await assert.rejects(acquire(ordinary.transport, { budgets: { maxBytes: 10 } }),
    e => e.code === 'byte_budget');
  await assert.rejects(acquire(() => new Promise(() => {}), { budgets: { maxDurationMs: 15 } }),
    e => e.code === 'deadline');
});
