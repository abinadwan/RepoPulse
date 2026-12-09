import { ApiError, limits, repositorySlug } from './client.mjs';
const check = condition => { if (!condition) throw new ApiError('invalid_response'); };
export const counter = n => { check(Number.isSafeInteger(n) && n >= 0); return n; };
export const id = n => { check(counter(n) > 0); return String(n); };
const object = x => { check(x && typeof x === 'object' && !Array.isArray(x)); return x; };
const array = (x, max = limits.array) => { check(Array.isArray(x) && x.length <= max); return x; };
export const text = x => { check(typeof x === 'string' && x.length <= limits.field && !/[\x00-\x1f\x7f]/.test(x)); return x; };
const label = x => /github_pat_|gh[pousr]_[a-z0-9]{12,}|bearer\s|-----BEGIN/i.test(text(x)) ? '[redacted]' : x;
const timestamp = x => { check(typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x)); const d = new Date(x); check(Number.isFinite(d.valueOf()) && d.toISOString() === x.replace(/(?<!\.\d{3})Z$/, '.000Z')); return d.toISOString(); };
const bool = x => { check(typeof x === 'boolean'); return x; };
const counts = x => { object(x); const count = counter(x.count), uniques = counter(x.uniques); check(uniques <= count); return { count, uniques }; };
export function metadata(raw) {
  const x = object(raw);
  return { identity: { id: id(x.id), nodeId: label(x.node_id), slug: repositorySlug(x.full_name), private: bool(x.private) }, metrics: { stars: counter(x.stargazers_count), forks: counter(x.forks_count), subscribers: counter(x.subscribers_count) } };
}
export function traffic(op, raw, today) {
  counts(raw);
  const seen = new Set();
  return array(raw[op], 14).map(x => {
    const iso = timestamp(object(x).timestamp), date = iso.slice(0, 10);
    check(iso.endsWith('T00:00:00.000Z') && date <= today && !seen.has(date)); seen.add(date);
    return { date, state: date === today ? 'partial' : 'available', value: counts(x) };
  });
}
export function rankings(op, raw, slug) {
  const items = array(raw, 10).flatMap(x => {
    const c = counts(x);
    if (op === 'referrers') {
      const host = text(x.referrer).toLowerCase();
      return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) && label(host) === host ? [{ label: host, ...c }] : [];
    }
    text(x.title);
    const path = text(x.path).split(/[?#]/, 1)[0];
    if (!path.toLowerCase().startsWith(`/${slug}`) || !/^\/[a-z0-9_.-]+\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*\/?$/i.test(path) || path.split('/').some(s => s === '.' || s === '..') || label(path) !== path) return [];
    if (![undefined, '/', '/tree/', '/blob/', '/issues/', '/pull/', '/releases/'].some(prefix => prefix === undefined ? path.length === slug.length + 1 : prefix === '/' ? path.slice(slug.length + 1) === '/' : path.slice(slug.length + 1).startsWith(prefix))) return [];
    return [{ path, ...c }];
  });
  return { windowDays: 14, items };
}
export function normalizeInventory(raw, kind) {
  const seen = new Map(), bad = new Set(), observed = new Set(); let partial = false;
  for (const row of raw) {
    const x = object(row), key = id(x.id);
    let record;
    if (kind === 'release') {
      const draft = bool(x.draft), prerelease = bool(x.prerelease);
      record = draft ? null : { id: key, nodeId: label(x.node_id), tag: label(x.tag_name), name: x.name === null ? null : label(x.name), prerelease, publishedAt: timestamp(x.published_at) };
    } else {
      check(x.state === 'uploaded' || x.state === 'open');
      record = x.state === 'open' ? null : { id: key, nodeId: label(x.node_id), name: label(x.name), downloads: counter(x.download_count) };
    }
    if (kind === 'asset') observed.add(key);
    if (seen.has(key)) { partial = true; if (JSON.stringify(seen.get(key)) !== JSON.stringify(record)) bad.add(key); }
    else seen.set(key, record);
  }
  return { partial, observed, items: [...seen].filter(([key, record]) => record && !bad.has(key)).map(([, record]) => record) };
}
