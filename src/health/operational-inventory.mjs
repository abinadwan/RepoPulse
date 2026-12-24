// Read-only Actions inventory. Matching repeated reads detect change, not atomicity.
const PREFIX = '/repos/abinadwan/RepoPulse';
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export class OperationalInventoryError extends Error {
  constructor(code) { super(`Operational inventory incomplete: ${code}`); this.name = 'OperationalInventoryError'; this.code = code; this.complete = false; }
}

export async function acquireOperationalInventory({ transport, token, workflowId, evaluationAt, budgets = {} }) {
  const fail = code => { throw new OperationalInventoryError(code); };
  const end = Date.parse(evaluationAt);
  if (typeof transport !== 'function' || typeof token !== 'string' || !token ||
      !Number.isSafeInteger(workflowId) || workflowId < 1 || !Number.isFinite(end) ||
      new Date(end).toISOString() !== evaluationAt) fail('invalid_boundary');
  const maxRequests = budgets.maxRequests ?? 150;
  const maxPages = budgets.maxPages ?? 30;
  const maxRecords = budgets.maxRecords ?? 1000;
  const maxBytes = budgets.maxBytes ?? 4 * 1024 * 1024;
  const maxDurationMs = budgets.maxDurationMs ?? 10000;
  if (![maxRequests, maxPages, maxRecords, maxBytes, maxDurationMs].every(n => Number.isSafeInteger(n) && n > 0)) fail('invalid_budget');
  const state = { requests: 0, pages: 0, bytes: 0 };
  const started = Date.now();
  const runRoute = `${PREFIX}/actions/workflows/${workflowId}/runs`;
  const allowed = route => route.startsWith(`${runRoute}?branch=main&per_page=100&page=`) &&
    /^[1-9]\d*$/.test(route.slice(`${runRoute}?branch=main&per_page=100&page=`.length)) ||
    new RegExp(`^${PREFIX}/actions/runs/[1-9]\\d*/attempts/[1-9]\\d*(?:/jobs\\?per_page=100&page=[1-9]\\d*)?$`).test(route);
  const get = async route => {
    if (!allowed(route)) fail('unapproved_route');
    if (++state.requests > maxRequests) fail('request_budget');
    if (Date.now() - started > maxDurationMs) fail('deadline');
    let response;
    try { response = await transport(route, { token, signal: AbortSignal.timeout(maxDurationMs) }); } catch { fail('transport'); }
    if (Date.now() - started > maxDurationMs) fail('deadline');
    if (response?.status !== 200) fail(response?.status === 401 ? 'authentication' : 'upstream');
    let text, data;
    try {
      text = typeof response.body === 'string' ? response.body : JSON.stringify(response.data);
      state.bytes += Buffer.byteLength(text);
      if (state.bytes > maxBytes) fail('byte_budget');
      data = JSON.parse(text);
    } catch (error) { if (error instanceof OperationalInventoryError) throw error; fail('invalid_json'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid_shape');
    return data;
  };
  const list = async (base, key, runs = false) => {
    const found = new Map(); let total;
    for (let page = 1; ; page++) {
      if (++state.pages > maxPages) fail('page_budget');
      const route = runs ? `${base}?branch=main&per_page=100&page=${page}` : `${base}?per_page=100&page=${page}`;
      const body = await get(route);
      if (!Number.isSafeInteger(body.total_count) || body.total_count < 0 ||
          !Array.isArray(body[key]) || body[key].length > 100 || body.next != null) fail('invalid_page');
      if (total === undefined) total = body.total_count;
      if (total !== body.total_count) fail('changing_total');
      for (const item of body[key]) {
        if (!Number.isSafeInteger(item?.id) || item.id < 1 || found.has(item.id)) fail('duplicate_id');
        found.set(item.id, item);
      }
      if (found.size > maxRecords) fail('record_budget');
      if (found.size > total || (!body[key].length && found.size < total)) fail('pagination_gap');
      if (found.size === total) return [...found.values()];
    }
  };
  const validateRun = run => {
    const created = Date.parse(run.created_at);
    if (run.workflow_id !== workflowId || run.head_branch !== 'main' ||
        !(run.path === '.github/workflows/live-pages.yml' ||
          /^abinadwan\/RepoPulse\/\.github\/workflows\/live-pages\.yml@refs\/heads\/main$/.test(run.path ?? '')) ||
        !['schedule', 'workflow_dispatch'].includes(run.event) ||
        run.repository?.full_name !== 'abinadwan/RepoPulse' ||
        !/^[a-f0-9]{40}$/.test(run.head_sha ?? '') ||
        !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1 ||
        !Number.isFinite(created)) fail('run_identity');
    return created >= end - WINDOW_MS && created < end;
  };
  const first = await list(runRoute, 'workflow_runs', true);
  first.forEach(validateRun);
  const second = await list(runRoute, 'workflow_runs', true);
  second.forEach(validateRun);
  const signature = runs => JSON.stringify(runs.map(r => [r.id, r.run_attempt, r.status,
    r.conclusion, r.created_at, r.head_sha, r.event]).sort((a, b) => a[0] - b[0]));
  if (signature(first) !== signature(second)) fail('inventory_unreconciled');
  const selected = second.filter(validateRun);
  const mapped = [];
  for (const run of selected) {
    const attempts = [];
    for (let number = 1; number <= run.run_attempt; number++) {
      const exact = await get(`${PREFIX}/actions/runs/${run.id}/attempts/${number}`);
      if (exact.id !== run.id || exact.run_attempt !== number || exact.workflow_id !== workflowId ||
          exact.head_branch !== 'main' || exact.created_at !== run.created_at ||
          exact.head_sha !== run.head_sha || exact.event !== run.event ||
          exact.path !== run.path || exact.repository?.full_name !== 'abinadwan/RepoPulse') fail('attempt_gap');
      const jobs = await list(`${PREFIX}/actions/runs/${run.id}/attempts/${number}/jobs`, 'jobs');
      if (jobs.some(job => job.run_id !== run.id || job.run_attempt !== number)) fail('job_identity');
       attempts.push({ number, status: exact.status ?? null, conclusion: exact.conclusion ?? null,
         startedAt: exact.run_started_at ?? null, completedAt: exact.updated_at ?? null,
        jobs: jobs.map(job => ({ id: job.id, runId: job.run_id, attempt: job.run_attempt,
          name: job.name ?? null, status: job.status ?? null, conclusion: job.conclusion ?? null,
          startedAt: job.started_at ?? null, completedAt: job.completed_at ?? null })) });
    }
     mapped.push({ id: run.id, workflowId, createdAt: run.created_at, updatedAt: run.updated_at ?? null,
       event: run.event ?? null, headBranch: run.head_branch, headSha: run.head_sha ?? null,
       status: run.status ?? null, conclusion: run.conclusion ?? null, runAttempt: run.run_attempt,
       mode: run.event === 'schedule' ? 'collect' : null, attempts });
  }
  // Repeated list reads are not an atomic as-of observation; this result is a
  // bounded acquisition component, not the calculator's inventory witness.
  return { complete: false, reconciledListing: true, verifiedSuccess: false, atomicSnapshot: false, evaluationAt,
    windowStart: new Date(end - WINDOW_MS).toISOString(), runs: mapped, requests: state.requests, pages: state.pages };
}
