// Bounded, read-only Actions inventory. Reconciliation is not an atomic snapshot.
import { normalizeApiTimestamp } from './api-timestamp.mjs';
import { bindActionsAttempt, isRepoPulseWorkflowPath } from './actions-attempt.mjs';
import { workflowDefinitionRoute, workflowProfile } from './workflow-profile.mjs';

const PREFIX = '/repos/abinadwan/RepoPulse';
const WINDOW_MS = 30 * 86400000;
const positive = n => Number.isSafeInteger(n) && n > 0;

export class OperationalInventoryError extends Error {
  constructor(code) { super(`Operational inventory incomplete: ${code}`); this.name = 'OperationalInventoryError'; this.code = code; this.complete = false; }
}

export async function acquireOperationalInventory({ transport, token, workflowId, evaluationAt, budgets = {} }) {
  const fail = code => { throw new OperationalInventoryError(code); };
  const optionalTime = (value, code) => {
    if (value == null) return null;
    const normalized = normalizeApiTimestamp(value);
    if (normalized === null) fail(code);
    return normalized;
  };
  if (typeof transport !== 'function' || typeof token !== 'string' || !token ||
      !positive(workflowId) || typeof evaluationAt !== 'string' || normalizeApiTimestamp(evaluationAt) !== evaluationAt) fail('invalid_boundary');
  const end = Date.parse(evaluationAt), start = end - WINDOW_MS;
  const windowStart = new Date(start).toISOString();
  const { maxRequests = 1000, maxPages = 500, maxRecords = 10000,
    maxBytes = 16 * 1024 * 1024, maxDurationMs = 30000 } = budgets;
  if (![maxRequests, maxPages, maxRecords, maxBytes, maxDurationMs].every(positive) ||
      maxRequests > 5000 || maxPages > 2000 || maxRecords > 50000 ||
      maxBytes > 64 * 1024 * 1024 || maxDurationMs > 120000) fail('invalid_budget');
  const state = { requests: 0, pages: 0, bytes: 0, records: 0 };
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), maxDurationMs);
  const query = `branch=main&created=${encodeURIComponent(`${windowStart}..${evaluationAt}`)}&per_page=100&page=`;
  const runsBase = `${PREFIX}/actions/workflows/${workflowId}/runs?${query}`;
  const workflowBase = workflowDefinitionRoute('');
  const allowed = route => route.startsWith(runsBase) && /^[1-9]\d*$/.test(route.slice(runsBase.length)) ||
    route.startsWith(workflowBase) && /^[a-f0-9]{40}$/.test(route.slice(workflowBase.length)) ||
    new RegExp(`^${PREFIX}/actions/runs/[1-9]\\d*/attempts/[1-9]\\d*(?:/jobs\\?per_page=100&page=[1-9]\\d*)?$`).test(route);
  const cancellation = new Promise((_, reject) => controller.signal.addEventListener('abort',
    () => reject(new Error('deadline')), { once: true }));
  const deadline = () => { if (controller.signal.aborted || Date.now() - started >= maxDurationMs) fail('deadline'); };
  const get = async route => {
    if (!allowed(route)) fail('unapproved_route');
    deadline();
    if (++state.requests > maxRequests) fail('request_budget');
    let response;
    try {
      response = await Promise.race([transport(route, { token, signal: controller.signal }), cancellation]);
    } catch { if (controller.signal.aborted) fail('deadline'); fail('transport'); }
    deadline();
    if (response?.status !== 200) fail(response?.status === 401 ? 'authentication' : 'upstream');
    let text, body;
    try {
      text = typeof response.body === 'string' ? response.body : JSON.stringify(response.data);
      if (typeof text !== 'string') fail('invalid_json');
      if (Buffer.byteLength(text) > 1048576) fail('byte_budget');
      state.bytes += Buffer.byteLength(text);
      if (state.bytes > maxBytes) fail('byte_budget');
      body = JSON.parse(text);
    } catch (error) { if (error instanceof OperationalInventoryError) throw error; fail('invalid_json'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('invalid_shape');
    return body;
  };
  const list = async (base, key, runs = false) => {
    const found = new Map(); let total;
    for (let page = 1; ; page++) {
      if (++state.pages > maxPages) fail('page_budget');
      const body = await get(runs ? `${base}${page}` : `${base}?per_page=100&page=${page}`);
      if (!Number.isSafeInteger(body.total_count) || body.total_count < 0 ||
          !Array.isArray(body[key]) || body[key].length > 100 || body.next != null) fail('invalid_page');
      // A filtered workflow search may be capped at 1,000 records by GitHub.
      if (runs && body.total_count >= 1000) fail('search_limit');
      if (total === undefined) total = body.total_count;
      if (total !== body.total_count) fail('changing_total');
      for (const item of body[key]) {
        if (!positive(item?.id) || found.has(item.id)) fail('duplicate_id');
        found.set(item.id, item);
      }
      state.records += body[key].length;
      if (state.records > maxRecords) fail('record_budget');
      if (found.size > total || (!body[key].length && found.size < total)) fail('pagination_gap');
      if (found.size === total) return [...found.values()];
    }
  };
  const validateRun = run => {
    if (run.workflow_id !== workflowId || run.head_branch !== 'main' ||
        !isRepoPulseWorkflowPath(run.path) ||
        !['schedule', 'workflow_dispatch'].includes(run.event) ||
        run.repository?.full_name !== 'abinadwan/RepoPulse' ||
        !positive(run.repository?.id) ||
        !/^[a-f0-9]{40}$/.test(run.head_sha ?? '') || !positive(run.run_attempt) ||
        !normalizeApiTimestamp(run.created_at)) fail('run_identity');
    const created = Date.parse(run.created_at);
    if (created < start || created > end) fail('out_of_window');
    return created < end;
  };
  const pinned = new Map();
  const definitionAt = head => {
    if (!pinned.has(head)) pinned.set(head, get(workflowBase + head).then(blob => {
      const profile = workflowProfile(blob);
      if (!profile) fail('workflow_definition');
      return profile;
    }));
    return pinned.get(head);
  };
  const readPass = async () => {
    const listing = await list(runsBase, 'workflow_runs', true);
    const mapped = [];
    const readRun = async listed => {
      const run = { ...listed, created_at: normalizeApiTimestamp(listed.created_at),
        updated_at: optionalTime(listed.updated_at, 'run_identity'),
        run_started_at: optionalTime(listed.run_started_at, 'run_identity') };
      if (!validateRun(run)) return; // The upper query endpoint is inclusive.
      const profile = await definitionAt(run.head_sha);
      const attempts = [];
      for (let number = 1; number <= run.run_attempt; number++) {
        const raw = await get(`${PREFIX}/actions/runs/${run.id}/attempts/${number}`);
        const exact = { ...raw, created_at: normalizeApiTimestamp(raw.created_at),
          run_started_at: optionalTime(raw.run_started_at, 'attempt_gap'),
          updated_at: optionalTime(raw.updated_at, 'attempt_gap') };
        const binding = bindActionsAttempt({ run, attempt: exact, number, workflowId,
          repositoryId: run.repository.id });
        if (!binding ||
            !['queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending'].includes(exact.status) ||
            (exact.status !== 'completed' && exact.conclusion != null)) fail('attempt_gap');
        const jobs = await list(`${PREFIX}/actions/runs/${run.id}/attempts/${number}/jobs`, 'jobs');
        if (jobs.some(job => job.run_id !== run.id || job.run_attempt !== number ||
             !positive(job.id) || !profile.jobs.includes(job.name) ||
            !['queued', 'in_progress', 'completed', 'waiting', 'pending'].includes(job.status) ||
            (job.status !== 'completed' && job.conclusion != null)) ||
            new Set(jobs.map(job => job.name)).size !== jobs.length) fail('job_identity');
        const startedAt = exact.run_started_at ?? null;
        // Actions updated_at may change after terminal completion; it is only
        // an upper bound, never an attested terminal instant.
        const completionUpperBoundAt = exact.status === 'completed' ? exact.updated_at ?? null : null;
        attempts.push({ number, createdAt: binding.attemptCreatedAt, status: exact.status, conclusion: exact.conclusion ?? null,
          startedAt, completionUpperBoundAt,
          jobs: jobs.map(job => ({ id: job.id, runId: job.run_id, attempt: job.run_attempt,
            name: job.name, status: job.status, conclusion: job.conclusion ?? null,
            startedAt: optionalTime(job.started_at, 'job_identity'),
            completedAt: optionalTime(job.completed_at, 'job_identity') })).sort((a, b) => a.id - b.id) });
      }
      mapped.push({ id: run.id, workflowId, repositoryId: run.repository.id,
        createdAt: run.created_at, updatedAt: run.updated_at ?? null,
        event: run.event, headBranch: run.head_branch, headSha: run.head_sha, workflowRole: profile.role,
        status: run.status ?? null, conclusion: run.conclusion ?? null, runAttempt: run.run_attempt,
        mode: profile.role === 'collection' && run.event === 'schedule' ? 'collect' : null, attempts });
    };
    for (let start = 0; start < listing.length; start += 4) {
      await Promise.all(listing.slice(start, start + 4).map(readRun));
    }
    return mapped.sort((a, b) => a.id - b.id);
  };
  try {
    const first = await readPass();
    const second = await readPass();
    if (JSON.stringify(first) !== JSON.stringify(second)) fail('inventory_unreconciled');
    return { complete: true, reconciledListing: true, verifiedSuccess: false, atomicSnapshot: false,
      asOfVerified: false, evaluationAt, cutoffAt: evaluationAt, windowStart, runs: second,
      requests: state.requests, pages: state.pages, bytes: state.bytes };
  } finally { clearTimeout(timer); if (state.requests > 0) controller.abort(); }
}
