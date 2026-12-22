// Synthetic transport only. No default transport, credential or network fallback.
export class AcquisitionError extends Error {
  constructor(code) { super('Synthetic evidence acquisition unavailable'); this.name = 'AcquisitionError'; this.code = code; this.complete = false; }
}

function authorizedRoute(route, families) {
  if (typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//') || /[%\\#\s]/.test(route)) return false;
  const parsed = new URL(route, 'https://synthetic.invalid');
  if (parsed.origin !== 'https://synthetic.invalid' || parsed.pathname + parsed.search !== route) return false;
  const segments = parsed.pathname.split('/').slice(1);
  const resource = /^\/runs\/([a-z0-9-]+)\/(attempts|dispatch)$/.exec(parsed.pathname) ||
    /^\/runs\/([a-z0-9-]+)\/attempts\/([1-9]\d*)\/(jobs|persistence|artifacts|deployment|served)$/.exec(parsed.pathname);
  if (!families.some(family => (family === '/runs' || family === '/runs?') && parsed.pathname === '/runs' ||
      family === parsed.pathname && resource !== null)) return false;
  if (segments.some(segment => !/^[a-z0-9-]+$/.test(segment))) return false;
  const keys = [...parsed.searchParams.keys()];
  if (new Set(keys).size !== keys.length || keys.some(key => !['page', 'start', 'end'].includes(key)) ||
      !(keys.length === 1 && keys[0] === 'page' || parsed.pathname === '/runs' && keys.length === 2 && keys[0] === 'start' && keys[1] === 'end')) return false;
  if ([...parsed.searchParams.values()].some(value => !/^(0|[1-9]\d*)$/.test(value))) return false;
  return !parsed.search || parsed.search === `?${[...parsed.searchParams].map(([key, value]) => `${key}=${value}`).join('&')}`;
}

export async function acquirePages({ transport, initial, allowPrefixes, clock, schedule, budgets = {}, shared }) {
  if (typeof transport !== 'function' || typeof clock !== 'function' || typeof schedule !== 'function' ||
      !Array.isArray(allowPrefixes) || !allowPrefixes.length) throw new AcquisitionError('invalid_boundary');
  const maxRequests = budgets.maxRequests ?? 100, maxPages = budgets.maxPages ?? 50;
  const maxRecords = budgets.maxRecords ?? 5000, maxBytes = budgets.maxBytes ?? 1024 * 1024;
  const maxDurationMs = budgets.maxDurationMs ?? 10000, maxRetries = budgets.maxRetries ?? 2;
  if (![maxRequests, maxPages, maxRecords, maxBytes, maxDurationMs].every(n => Number.isSafeInteger(n) && n > 0) ||
      !Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 3) throw new AcquisitionError('invalid_budget');
  const state = shared ?? { start: clock(), pages: 0, requests: 0, bytes: 0 };
  const start = state.start, visited = new Set(), records = [], identities = new Map();
  let next = initial;
  const withinDeadline = () => Number.isFinite(clock()) && clock() >= start && clock() - start <= maxDurationMs;
  const permitted = route => authorizedRoute(route, allowPrefixes);
  while (next !== null) {
    if (!permitted(next)) throw new AcquisitionError('unapproved_route');
    if (visited.has(next)) throw new AcquisitionError('pagination_cycle');
    if (++state.pages > maxPages) throw new AcquisitionError('page_budget');
    visited.add(next);
    let response;
    for (let retry = 0; ; retry++) {
      if (!withinDeadline()) throw new AcquisitionError('deadline');
      if (++state.requests > maxRequests) throw new AcquisitionError('request_budget');
      try { response = await transport(next); }
      catch { response = { status: 503 }; }
      if (!withinDeadline()) throw new AcquisitionError('deadline');
      if (!response || typeof response.status !== 'number') throw new AcquisitionError('invalid_response');
      if ((response.status === 429 || response.status >= 500 && response.status <= 599) && retry < maxRetries) {
        await schedule((retry + 1) * 100);
        if (!withinDeadline()) throw new AcquisitionError('deadline');
        continue;
      }
      break;
    }
    if (response.status !== 200) throw new AcquisitionError(response.status === 401 ? 'authentication' :
      response.status === 403 ? 'permission' : response.status === 404 ? 'missing_resource' :
      response.status === 429 ? 'rate_limit' : 'upstream');
    let body;
    try {
      const text = typeof response.body === 'string' ? response.body : JSON.stringify(response.data);
      if (typeof text !== 'string') throw new AcquisitionError('invalid_json');
      state.bytes += Buffer.byteLength(text);
      if (state.bytes > maxBytes) throw new AcquisitionError('response_budget');
      body = JSON.parse(text);
    } catch (error) { throw error instanceof AcquisitionError ? error : new AcquisitionError('invalid_json'); }
    if (!body || !Array.isArray(body.records) || !(body.next === null || typeof body.next === 'string') ||
        body.capped !== undefined && typeof body.capped !== 'boolean') throw new AcquisitionError('invalid_shape');
    if (body.capped) throw new AcquisitionError('capped_inventory');
    for (const record of body.records) {
      if (!record || typeof record !== 'object' || Array.isArray(record) || typeof record.id !== 'string' || !record.id) throw new AcquisitionError('invalid_shape');
      const canonical = JSON.stringify(record);
      if (identities.has(record.id)) {
        if (identities.get(record.id) !== canonical) throw new AcquisitionError('contradictory_duplicate');
      } else { identities.set(record.id, canonical); records.push(record); }
      if (records.length > maxRecords) throw new AcquisitionError('result_budget');
    }
    next = body.next;
  }
  if (!withinDeadline()) throw new AcquisitionError('deadline');
  return { records, pages: state.pages, requests: state.requests, diagnostics: [] };
}

// A capped interval is discarded and replaced by two disjoint half-open intervals.
// The same state object enforces budgets across all children and ancestors.
export async function acquireWindow({ transport, start, end, clock, schedule, budgets = {}, family = '/runs', shared: budgetState }) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= end || family !== '/runs') throw new AcquisitionError('invalid_window');
  const maxDepth = budgets.maxDepth ?? 12, minWindowMs = budgets.minWindowMs ?? 1;
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 0 || maxDepth > 20 || !Number.isSafeInteger(minWindowMs) || minWindowMs < 1) throw new AcquisitionError('invalid_budget');
  const shared = budgetState ?? { start: typeof clock === 'function' ? clock() : NaN, pages: 0, requests: 0, bytes: 0 };
  const records = new Map();
  const visit = async (from, to, depth) => {
    const route = `${family}?start=${from}&end=${to}`;
    try {
      const result = await acquirePages({ transport, initial: route, allowPrefixes: [family], clock, schedule, budgets, shared });
      for (const record of result.records) {
        const serial = JSON.stringify(record);
        if (records.has(record.id) && records.get(record.id).serial !== serial) throw new AcquisitionError('contradictory_duplicate');
        records.set(record.id, { serial, record });
        if (records.size > (budgets.maxRecords ?? 5000)) throw new AcquisitionError('result_budget');
      }
    } catch (error) {
      if (error?.code !== 'capped_inventory') throw error;
      if (depth >= maxDepth) throw new AcquisitionError('subdivision_depth');
      if (to - from <= minWindowMs) throw new AcquisitionError('minimum_window');
      const mid = from + Math.floor((to - from) / 2);
      if (mid <= from || mid >= to) throw new AcquisitionError('minimum_window');
      await visit(from, mid, depth + 1);
      await visit(mid, to, depth + 1);
    }
  };
  await visit(start, end, 0);
  return { records: [...records.values()].map(entry => entry.record), pages: shared.pages, requests: shared.requests, diagnostics: [] };
}

// Repeated matching reads detect change, not atomicity. A separate trusted as-of
// witness is still required before either current calculator claim can be enabled.
export function reconcileInventory(initial, repeated, expected, maxRuns = 5000) {
  const invalid = { consistent: false, reason: 'inventory_unreconciled' };
  if (!Array.isArray(initial) || !Array.isArray(repeated) || !expected ||
      initial.length > maxRuns || repeated.length > maxRuns) return invalid;
  const check = runs => {
    const identities = new Set();
    for (const run of runs) {
      if (!run || typeof run.id !== 'string' || !run.id || identities.has(run.id) ||
          run.installation !== expected.installation || run.repository !== expected.repository ||
          run.workflow !== expected.workflow || run.path !== expected.path || run.ref !== expected.ref ||
          !Number.isFinite(Date.parse(run.createdAt)) || !Array.isArray(run.attempts) || !run.attempts.length) return false;
      identities.add(run.id);
      const attempts = new Set();
      for (const attempt of run.attempts) {
        if (!Number.isSafeInteger(attempt.number) || attempt.number < 1 || attempts.has(attempt.number) ||
            !Array.isArray(attempt.jobs)) return false;
        attempts.add(attempt.number);
        const jobs = new Set();
        for (const job of attempt.jobs) {
          if (typeof job.id !== 'string' || !job.id || jobs.has(job.id) || job.runId !== run.id ||
              job.attempt !== attempt.number || !['collection', 'deployment'].includes(job.stage)) return false;
          jobs.add(job.id);
        }
      }
    }
    return true;
  };
  if (!check(initial) || !check(repeated)) return invalid;
  const canonical = runs => JSON.stringify([...runs].sort((a, b) => a.id.localeCompare(b.id)).map(run => ({ ...run,
    attempts: [...run.attempts].sort((a, b) => a.number - b.number).map(attempt => ({ ...attempt,
      jobs: [...attempt.jobs].sort((a, b) => a.id.localeCompare(b.id)) })) })));
  return canonical(initial) === canonical(repeated) ? { consistent: true, reason: null } : invalid;
}
