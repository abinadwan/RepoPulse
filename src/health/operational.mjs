import { normalizeEvidence } from './normalize.mjs';

// Read-only metadata pilot. The caller owns transport and authentication. No
// source in this module can attest to an atomic inventory or served feed bytes.
export async function acquireOperationalMetadata({ source, runId, attempt, transport, clock, schedule,
  evaluationAt, budgets = {} }) {
  const evidence = normalizeEvidence({ runs: [], observationStartedAt: evaluationAt,
    observationEndedAt: evaluationAt }, null);
  const unknown = { state: 'unknown', evidence, inventoryComplete: false, publicationVerified: false };
  if (!source || !/^[a-zA-Z0-9-]+$/.test(source.owner ?? '') ||
      !/^[a-zA-Z0-9_.-]+$/.test(source.repo ?? '') || !Number.isSafeInteger(source.repositoryId) ||
      source.repositoryId < 1 || !Number.isSafeInteger(source.workflowId) ||
      source.workflowId < 1 || typeof source.path !== 'string' || !source.path.startsWith('.github/workflows/') ||
      source.ref !== 'refs/heads/main' || !Number.isSafeInteger(runId) || runId < 1 ||
      !Number.isSafeInteger(attempt) || attempt < 1 || typeof transport !== 'function' ||
      typeof clock !== 'function' || typeof schedule !== 'function' ||
      !Number.isFinite(Date.parse(evaluationAt))) return unknown;
  const prefix = `/repos/${source.owner}/${source.repo}`;
  const shared = { start: clock(), pages: 0, requests: 0, bytes: 0 };
  const maxRequests = budgets.maxRequests ?? 12, maxPages = budgets.maxPages ?? 6;
  const maxBytes = budgets.maxBytes ?? 262144, maxDurationMs = budgets.maxDurationMs ?? 10000;
  const maxRecords = budgets.maxRecords ?? 200;
  if (![maxRequests, maxPages, maxBytes, maxDurationMs, maxRecords].every(value =>
    Number.isSafeInteger(value) && value > 0)) return unknown;
  const checked = (route, allowed) => route === allowed || route.startsWith(`${allowed}?`) &&
    /^\?per_page=100&page=[1-9]\d*$/.test(route.slice(allowed.length));
  const controller = new AbortController();
  let expired = false;
  const deadline = setTimeout(() => { expired = true; controller.abort(Error('deadline')); }, maxDurationMs);
  const fetch = async route => {
    if (expired || ++shared.requests > maxRequests || !Number.isFinite(clock()) || clock() < shared.start ||
        clock() - shared.start > maxDurationMs) throw Error('budget');
    const response = await Promise.race([transport(route, { signal: controller.signal }),
      new Promise((_resolve, reject) => {
        if (controller.signal.aborted) reject(controller.signal.reason);
        else controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      })]);
    if (response?.status !== 200) throw Error('upstream');
    const text = typeof response.body === 'string' ? response.body : JSON.stringify(response.data);
    if (typeof text !== 'string') throw Error('shape');
    shared.bytes += Buffer.byteLength(text);
    if (shared.bytes > maxBytes) throw Error('budget');
    const body = JSON.parse(text);
    if (expired || !Number.isFinite(clock()) || clock() < shared.start || clock() - shared.start > maxDurationMs)
      throw Error('deadline');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('shape');
    return body;
  };
  const list = async (path, key) => {
    const records = [], seen = new Set(); let page = 1, total;
    do {
      if (++shared.pages > maxPages) throw Error('pages');
      const route = `${path}?per_page=100&page=${page}`;
      if (!checked(route, path)) throw Error('route');
      const data = await fetch(route);
      if (!Array.isArray(data[key]) || !Number.isSafeInteger(data.total_count) || data.total_count < 0 ||
          data.next !== undefined && data.next !== null) throw Error('shape');
      if (total === undefined) total = data.total_count;
      if (total !== data.total_count || data[key].length > 100) throw Error('inventory');
      for (const item of data[key]) {
        if (!Number.isSafeInteger(item?.id) || seen.has(item.id)) throw Error('identity');
        seen.add(item.id); records.push(item);
      }
      if (records.length > maxRecords || records.length > total || !data[key].length && records.length < total) throw Error('inventory');
      page++;
    } while (records.length < total);
    return records;
  };
  try {
    const repository = await fetch(prefix);
    if (repository.id !== source.repositoryId || repository.full_name !== `${source.owner}/${source.repo}`) return unknown;
    const workflow = await fetch(`${prefix}/actions/workflows/${source.workflowId}`);
    if (workflow.id !== source.workflowId || workflow.path !== source.path || workflow.state !== 'active') return unknown;
    const run = await fetch(`${prefix}/actions/runs/${runId}`);
    const specific = await fetch(`${prefix}/actions/runs/${runId}/attempts/${attempt}`);
    if (run.id !== runId || specific.id !== runId || run.repository?.id !== source.repositoryId ||
        specific.repository?.id !== source.repositoryId || run.workflow_id !== source.workflowId ||
        specific.workflow_id !== source.workflowId || run.path !== source.path || specific.path !== source.path ||
        run.head_branch !== 'main' || specific.head_branch !== 'main' || run.head_sha !== specific.head_sha ||
        !/^[0-9a-f]{40}$/.test(run.head_sha) || run.event !== specific.event ||
        !['schedule', 'workflow_dispatch'].includes(run.event) || run.run_attempt < attempt ||
        specific.run_attempt !== attempt || !Number.isFinite(Date.parse(run.created_at)) ||
        run.created_at !== specific.created_at || Date.parse(run.created_at) > Date.parse(evaluationAt)) return unknown;
    const jobs = await list(`${prefix}/actions/runs/${runId}/attempts/${attempt}/jobs`, 'jobs');
    if (jobs.length !== 2 || new Set(jobs.map(job => job.name)).size !== 2 ||
        jobs.some(job => job.run_id !== runId || job.run_attempt !== attempt ||
        !['collect', 'deploy'].includes(job.name) ||
        !['success', 'failure', 'cancelled', 'timed_out', 'skipped', null].includes(job.conclusion))) return unknown;
    const artifacts = await list(`${prefix}/actions/runs/${runId}/artifacts`, 'artifacts');
    if (artifacts.some(a => a.workflow_run?.id !== runId || a.workflow_run?.head_sha !== run.head_sha)) return unknown;
    const state = await fetch(`${prefix}/git/ref/heads/repopulse-state`);
    if (state.ref !== 'refs/heads/repopulse-state' || state.object?.type !== 'commit' ||
        typeof state.object.sha !== 'string' || !state.object.sha) return unknown;
    // A metadata snapshot is deliberately not a trusted as-of or state readback.
    return { state: 'partial', run: { id: runId, attempt, repositoryId: source.repositoryId,
      workflowId: source.workflowId, revision: run.head_sha, event: run.event,
      mode: 'unknown', createdAt: run.created_at },
    jobs: jobs.map(job => ({ id: job.id, stage: job.name, conclusion: job.conclusion,
      completedAt: job.completed_at ?? null })),
    artifacts: [], runArtifacts: artifacts.map(a => ({ id: a.id, name: a.name, digest: a.digest ?? null,
      expired: a.expired, expiresAt: a.expires_at ?? null })),
    stateRef: { sha: state.object.sha, verifiedReadback: false }, collectionVerified: false,
    publicationVerified: false, inventoryComplete: false, evidence };
  } catch { return unknown; }
  finally { clearTimeout(deadline); }
}
