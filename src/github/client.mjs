const origin = 'https://api.github.com';
export const limits = Object.freeze({ bytes: 2097152, depth: 24, array: 1000, pages: 20, requests: 400, timeout: 10000, attempts: 3, delay: 60000, duration: 180000, field: 1024 });
export class ApiError extends Error {
  constructor(kind, httpStatus = null, retryable = false) {
    super(kind); this.kind = kind; this.httpStatus = httpStatus; this.retryable = retryable;
  }
}
export function repositorySlug(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(value) || /\/\.{1,2}$/.test(value)) throw new ApiError('invalid_response');
  return value.toLowerCase();
}
export const validToken = token => typeof token === 'string' && /^[A-Za-z0-9_-]{1,512}$/.test(token);
export const environmentAuth = () => process.env.REPOPULSE_GITHUB_TOKEN;
const routes = { metadata: '', views: '/traffic/views', clones: '/traffic/clones', referrers: '/traffic/popular/referrers', paths: '/traffic/popular/paths', releases: '/releases' };
function endpoint(slug, operation, id) {
  const base = `/repos/${repositorySlug(slug).split('/').map(encodeURIComponent).join('/')}`;
  const suffix = operation === 'assets' && typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? `/releases/${id}/assets` : Object.hasOwn(routes, operation) ? routes[operation] : null;
  if (suffix === null) throw new ApiError('invalid_response');
  const paged = operation === 'assets' || operation === 'releases';
  const query = paged ? '?per_page=100' : ['views', 'clones'].includes(operation) ? '?per=day' : '';
  return { path: base + suffix, paged, query };
}
function pageUrl(raw, route, current) {
  let u;
  try { u = new URL(raw, current); } catch { throw new ApiError('invalid_response'); }
  if (u.origin !== origin || u.username || u.password || u.hash || u.pathname !== route.path) throw new ApiError('invalid_response');
  if (!route.paged) { if (u.search !== route.query) throw new ApiError('invalid_response'); return u; }
  const entries = [...u.searchParams];
  if (entries.some(([key, value]) => key === 'per_page' ? value !== '100' : key !== 'page' || !/^[1-9]\d{0,5}$/.test(value)) || new Set(entries.map(([key]) => key)).size !== entries.length) throw new ApiError('invalid_response');
  u.search = `?per_page=100&page=${u.searchParams.get('page') ?? '1'}`;
  return u;
}
async function json(response) {
  if (Number(response.headers.get('content-length')) > limits.bytes) throw new ApiError('invalid_response');
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError('invalid_response');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0, complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read().catch(() => { throw new ApiError('transient', null, true); });
      if (done) { complete = true; break; }
      bytes += value.byteLength;
      if (bytes > limits.bytes) throw new ApiError('invalid_response');
      text += decoder.decode(value, { stream: true });
    }
    const value = JSON.parse(text + decoder.decode());
    const stack = [[value, 0]];
    while (stack.length) {
      const [item, depth] = stack.pop();
      if (depth > limits.depth || (Array.isArray(item) && item.length > limits.array)) throw new ApiError('invalid_response');
      if (item !== null && typeof item === 'object') for (const child of Object.values(item)) stack.push([child, depth + 1]);
    }
    return value;
  } catch (error) { throw error instanceof ApiError ? error : new ApiError('invalid_response'); }
  finally { if (!complete) void reader.cancel().catch(() => {}); }
}
function nextLink(header) {
  if (!header) return null;
  if (header.length > 16384) throw new ApiError('invalid_response');
  let i = 0, next = null;
  const invalid = () => { throw new ApiError('invalid_response'); };
  const space = () => { while (i < header.length && /\s/.test(header[i])) i++; };
  while (i < header.length) {
    space();
    if (header[i++] !== '<') invalid();
    const start = i;
    while (i < header.length && header[i] !== '>' && header[i] !== '<') i++;
    if (i === start || header[i] !== '>') invalid();
    const url = header.slice(start, i++);
    let relation = false, isNext = false;
    space();
    while (header[i] === ';') {
      i++;
      space();
      const nameStart = i;
      while (i < header.length && /[\w-]/.test(header[i])) i++;
      if (i === nameStart) invalid();
      const name = header.slice(nameStart, i).toLowerCase();
      space();
      let value = '';
      if (header[i] === '=') {
        i++;
        space();
        if (header[i] === '"') {
          const valueStart = ++i;
          while (i < header.length && header[i] !== '"') {
            if (header[i] === '\\') i++;
            if (i >= header.length) invalid();
            i++;
          }
          if (header[i] !== '"') invalid();
          value = header.slice(valueStart, i++);
        } else {
          const valueStart = i;
          while (i < header.length && !/[\s,;"\\]/.test(header[i])) i++;
          if (i === valueStart) invalid();
          value = header.slice(valueStart, i);
        }
      }
      if (name === 'rel') {
        if (relation) invalid();
        relation = true;
        isNext = value.toLowerCase().split(/\s+/).includes('next');
      }
      space();
    }
    if (isNext) {
      if (next !== null) invalid();
      next = url;
    }
    if (i === header.length) break;
    if (header[i++] !== ',') invalid();
  }
  return next;
}
function retryDelay(headers, now) {
  const retry = headers.get('retry-after');
  const retryMs = retry === null ? NaN : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now;
  const reset = headers.get('x-ratelimit-reset');
  const resetMs = headers.get('x-ratelimit-remaining') === '0' && /^\d+$/.test(reset ?? '') ? Number(reset) * 1000 - now : NaN;
  const hints = [retryMs, resetMs].filter(ms => ms > 0);
  if (hints.length) return Math.max(...hints);
  return retry === '0' && headers.get('x-ratelimit-remaining') !== '0' ? 0 : null;
}
function redirectsRepository(url, location) {
  if (!location) return false;
  let target;
  try { target = new URL(location, url); } catch { return false; }
  if (target.origin !== origin || target.username || target.password) return false;
  const slug = path => /^\/repos\/([^/]+\/[^/]+)(?:\/|$)/i.exec(path)?.[1]?.toLowerCase();
  const from = slug(url.pathname), to = slug(target.pathname);
  return Boolean(from && ((to && to !== from) || /^\/repositories\/[1-9]\d*(?:\/|$)/.test(target.pathname)));
}
export function createClient({ transport = fetch, auth = environmentAuth, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), random = Math.random, schedule = setTimeout, unschedule = clearTimeout } = {}) {
  const end = now() + limits.duration;
  let requests = 0, blockedUntil = 0;
  async function request(url, acceptRedirect, reserve = 0) {
    for (let i = 0; i < limits.attempts; i++) {
      if (now() >= end || requests >= limits.requests - reserve) throw new ApiError('incomplete');
      if (now() < blockedUntil) throw new ApiError('throttled', null, true);
      let token;
      try { token = auth(); } catch { throw new ApiError('authentication'); }
      if (!validToken(token)) throw new ApiError('authentication');
      const control = new AbortController();
      let timer, error, delay, response;
      try {
        const timeout = new Promise((_, reject) => { timer = schedule(() => { reject(new ApiError('transient', null, true)); control.abort(); }, Math.min(limits.timeout, end - now())); });
        const perform = async () => {
          requests++;
          response = await transport(url, { method: 'GET', redirect: 'manual', signal: control.signal, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' } });
          const status = response.status;
          if (status >= 300 && status < 400) {
            const location = response.headers.get('location');
            if (acceptRedirect && location) return { redirect: location };
            throw new ApiError(redirectsRepository(url, location) ? 'identity_mismatch' : 'invalid_response', status);
          }
          if (status === 200) {
            const value = await json(response);
            return { value, link: response.headers.get('link') };
          }
          if (status === 401) throw new ApiError('authentication', status);
          if (status === 404) throw new ApiError('inaccessible', status);
          delay = retryDelay(response.headers, now());
          let indicatedThrottle = false;
          if (status === 403 && delay === null && response.headers.get('x-ratelimit-remaining') !== '0') {
            try {
              const body = await json(response);
              indicatedThrottle = typeof body?.message === 'string' && /\b(?:secondary rate limit|API rate limit exceeded|abuse detection)\b/i.test(body.message);
            } catch (error) {
              if (error instanceof ApiError && error.retryable) throw error;
              // An unreadable error payload supplies no evidence of throttling.
            }
          }
          if (status === 429 || (status === 403 && (delay !== null || indicatedThrottle || response.headers.get('x-ratelimit-remaining') === '0'))) throw new ApiError('throttled', status, true);
          if (status >= 500) throw new ApiError('transient', status, true);
          throw new ApiError(status === 403 ? 'forbidden' : 'invalid_response', status);
        };
        return await Promise.race([timeout, perform()]);
      } catch (cause) { error = cause instanceof ApiError ? cause : new ApiError('transient', null, true); }
      finally { unschedule(timer); if (response?.body && !response.bodyUsed) void response.body.cancel().catch(() => {}); }
      if (!error.retryable) throw error;
      const wait = delay ?? (error.kind === 'throttled' ? 60000 : 250 * 2 ** i + Math.floor(random() * 250));
      if (error.kind === 'throttled') blockedUntil = Math.max(blockedUntil, now() + wait);
      if (i + 1 === limits.attempts || wait > limits.delay || now() + wait >= end) throw error;
      await sleep(wait);
      if (error.kind === 'throttled' && now() < blockedUntil) throw error;
    }
  }
  async function get(slug, operation, id, reserve = 0) {
    const route = endpoint(slug, operation, id);
    return (await request(new URL(origin + route.path + route.query), false, reserve)).value;
  }
  async function resolve(slug, pin) {
    const route = endpoint(slug, 'metadata');
    const first = new URL(origin + route.path);
    const result = await request(first, true);
    if (!result.redirect) return result.value;
    let target;
    try { target = new URL(result.redirect, first); } catch { throw new ApiError('invalid_response'); }
    if (target.origin !== origin || target.username || target.password || target.search || target.hash || !/^\/(?:repositories\/[1-9]\d{0,15}|repos\/[a-z0-9-]+\/[a-z0-9_.-]+)$/i.test(target.pathname)) throw new ApiError('invalid_response');
    if (typeof pin !== 'string' || target.pathname !== `/repositories/${pin}`) throw new ApiError('identity_mismatch');
    return (await request(target, false)).value;
  }
  async function pages(slug, operation, id, reserve = 0) {
    const route = endpoint(slug, operation, id);
    if (!route.paged) throw new ApiError('invalid_response');
    let url = pageUrl(origin + route.path + route.query, route);
    const seen = new Set(), items = [];
    while (url) {
      if (seen.has(url.href) || seen.size >= limits.pages) throw new ApiError('incomplete');
      seen.add(url.href);
      const { value, link } = await request(url, false, reserve);
      if (!Array.isArray(value) || value.length > 100) throw new ApiError('invalid_response');
      items.push(...value);
      const next = nextLink(link);
      url = next ? pageUrl(next, route, url) : null;
    }
    return items;
  }
  return { get, resolve, pages };
}
