// Synthetic transport only. No default transport, credential or network fallback.
export class AcquisitionError extends Error {
  constructor(code) { super('Synthetic evidence acquisition unavailable'); this.name = 'AcquisitionError'; this.code = code; this.complete = false; }
}

export async function acquirePages({ transport, initial, allowPrefixes, clock, schedule, budgets = {} }) {
  if (typeof transport !== 'function' || typeof clock !== 'function' || typeof schedule !== 'function' ||
      !Array.isArray(allowPrefixes) || !allowPrefixes.length) throw new AcquisitionError('invalid_boundary');
  const maxRequests = budgets.maxRequests ?? 100, maxPages = budgets.maxPages ?? 50;
  const maxRecords = budgets.maxRecords ?? 5000, maxBytes = budgets.maxBytes ?? 1024 * 1024;
  const maxDurationMs = budgets.maxDurationMs ?? 10000, maxRetries = budgets.maxRetries ?? 2;
  if (![maxRequests, maxPages, maxRecords, maxBytes, maxDurationMs].every(n => Number.isSafeInteger(n) && n > 0) ||
      !Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 3) throw new AcquisitionError('invalid_budget');
  const start = clock(), visited = new Set(), records = [], identities = new Map();
  let next = initial, pages = 0, requests = 0, bytes = 0;
  const withinDeadline = () => Number.isFinite(clock()) && clock() >= start && clock() - start <= maxDurationMs;
  const permitted = route => typeof route === 'string' && route.startsWith('/') && !route.startsWith('//') &&
    !/[\\#\s]/.test(route) && !route.includes('..') && allowPrefixes.some(prefix => typeof prefix === 'string' &&
      prefix.startsWith('/') && route.startsWith(prefix));
  while (next !== null) {
    if (!permitted(next)) throw new AcquisitionError('unapproved_route');
    if (visited.has(next)) throw new AcquisitionError('pagination_cycle');
    if (++pages > maxPages) throw new AcquisitionError('page_budget');
    visited.add(next);
    let response;
    for (let retry = 0; ; retry++) {
      if (!withinDeadline()) throw new AcquisitionError('deadline');
      if (++requests > maxRequests) throw new AcquisitionError('request_budget');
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
      bytes += Buffer.byteLength(text);
      if (bytes > maxBytes) throw new AcquisitionError('response_budget');
      body = JSON.parse(text);
    } catch (error) { throw error instanceof AcquisitionError ? error : new AcquisitionError('invalid_json'); }
    if (!body || !Array.isArray(body.records) || !(body.next === null || typeof body.next === 'string')) throw new AcquisitionError('invalid_shape');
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
  return { records, pages, requests, diagnostics: [] };
}
