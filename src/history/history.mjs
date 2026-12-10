import { isDeepStrictEqual } from 'node:util';
import { repositorySlug } from '../github/client.mjs';

const operations = { metadata: 'metrics', views: 'views', clones: 'clones', referrers: 'referrers', paths: 'paths', releases: 'releases' };
const seriesNames = Object.values(operations);
const states = ['available', 'partial', 'unavailable'];
const kinds = ['authentication', 'forbidden', 'inaccessible', 'throttled', 'transient', 'invalid_response', 'identity_mismatch', 'incomplete'];
export const maxHistoryBytes = 16 * 1024 * 1024;
const check = ok => { if (!ok) throw new TypeError('Invalid history data'); };
const object = x => { check(x !== null && typeof x === 'object' && !Array.isArray(x) && [Object.prototype, null].includes(Object.getPrototypeOf(x))); return x; };
const shape = (x, keys) => { object(x); check(Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k))); return x; };
const id = x => { check(typeof x === 'string' && /^[1-9]\d{0,15}$/.test(x) && Number.isSafeInteger(Number(x))); return x; };
const bool = x => check(typeof x === 'boolean');
const text = x => check(typeof x === 'string' && x.length <= 1024 && !/[\x00-\x1f\x7f]|github_pat_|gh[pousr]_[a-z0-9]{12,}|bearer\s|-----BEGIN/i.test(x));
const count = x => check(Number.isSafeInteger(x) && x >= 0);
const array = (x, max) => { check(Array.isArray(x) && x.length <= max); return x; };
export function instant(x) {
  check(typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x));
  const d = new Date(x);
  check(Number.isFinite(+d) && d.toISOString() === (x.length === 20 ? x.replace('Z', '.000Z') : x));
  return d.toISOString();
}
export function day(x) {
  check(typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x));
  return instant(`${x}T00:00:00.000Z`).slice(0, 10);
}
const compareTime = (a, b) => instant(a).localeCompare(instant(b));
const counts = x => { count(x.count); count(x.uniques); check(x.uniques <= x.count); };
function failure(x) {
  shape(x, ['kind', 'httpStatus', 'retryable']);
  check(kinds.includes(x.kind) && (x.httpStatus === null || (Number.isInteger(x.httpStatus) && x.httpStatus >= 100 && x.httpStatus <= 599)));
  bool(x.retryable);
}
function identity(x, expected, persisted = false) {
  shape(x, ['id', 'nodeId', 'slug', 'private', ...(persisted ? ['lastSeenAt'] : [])]);
  check(id(x.id) === expected && x.slug === repositorySlug(x.slug));
  text(x.nodeId); bool(x.private);
  if (persisted) instant(x.lastSeenAt);
}
function value(name, x, state, slug, incoming = false) {
  if (state === 'unavailable') { check(x === null); return; }
  if (name === 'views' || name === 'clones') { counts(shape(x, ['count', 'uniques'])); return; }
  if (name === 'metrics') {
    shape(x, ['stars', 'forks', 'subscribers']); Object.values(x).forEach(count); return;
  }
  if (name === 'referrers' || name === 'paths') {
    shape(x, ['windowDays', 'items']); check(x.windowDays === 14);
    const key = name === 'referrers' ? 'label' : 'path';
    for (const row of array(x.items, 10)) {
      counts(shape(row, [key, 'count', 'uniques'])); text(row[key]);
      if (key === 'label') check(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(row.label));
      else {
        const [, owner, repo] = row.path.split('/');
        check(/^\/[a-z0-9_.-]+\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*\/?$/i.test(row.path) && !row.path.split('/').some(p => p === '.' || p === '..'));
        if (slug) check(repositorySlug(`${owner}/${repo}`) === slug);
        const suffix = row.path.slice(owner.length + repo.length + 2);
        check(suffix === '' || suffix === '/' || /^\/(tree|blob|issues|pull|releases)\//.test(suffix));
      }
    }
    return;
  }
  shape(x, ['releases']);
  const releaseIds = new Set(), assetIds = new Set();
  for (const release of array(x.releases, 2000)) {
    const extra = incoming ? ['assetsState', ...(release?.assetsState === 'unavailable' ? ['error'] : [])] : [];
    shape(release, ['id', 'nodeId', 'tag', 'name', 'prerelease', 'publishedAt', 'assets', ...extra]);
    check(!releaseIds.has(id(release.id))); releaseIds.add(release.id);
    text(release.nodeId); text(release.tag); if (release.name !== null) text(release.name);
    bool(release.prerelease); instant(release.publishedAt);
    if (incoming) {
      check(states.includes(release.assetsState) && (state === 'partial' || release.assetsState === 'available'));
      if (release.assetsState === 'unavailable') { failure(release.error); check(release.assets === null); continue; }
    }
    for (const asset of array(release.assets, 2000)) {
      shape(asset, ['id', 'nodeId', 'name', 'downloads']);
      check(!assetIds.has(id(asset.id))); assetIds.add(asset.id);
      text(asset.nodeId); text(asset.name); count(asset.downloads);
    }
  }
}

export function emptyHistory(datasetKind) {
  check(['private', 'synthetic'].includes(datasetKind));
  return { schemaVersion: 1, datasetKind, repositories: {} };
}
export function validateHistory(history) {
  shape(history, ['schemaVersion', 'datasetKind', 'repositories']);
  check(history.schemaVersion === 1 && ['private', 'synthetic'].includes(history.datasetKind));
  for (const [key, repository] of Object.entries(object(history.repositories))) {
    const repo = shape(repository, ['identity', 'series', 'health', 'lastAssetSamples', 'assetDiscontinuities', ...(Object.hasOwn(object(repository), 'assetEvidence') ? ['assetEvidence'] : [])]);
    const evidenceById = new Map();
    if (Object.hasOwn(repo, 'assetEvidence')) for (const [assetId, samples] of Object.entries(object(repo.assetEvidence))) {
      id(assetId);
      const baseline = object(repo.lastAssetSamples)[assetId];
      let previous;
      const indexed = new Map();
      const markers = new Set((object(repo.assetDiscontinuities)[assetId] ?? []).map(instant));
      for (const sample of array(samples, 10000)) {
        shape(sample, ['observedAt', 'downloads']); count(sample.downloads);
        const at = instant(sample.observedAt);
        check(at === sample.observedAt && (!previous || previous.observedAt < at));
        if (previous && sample.downloads < previous.downloads) check(markers.has(at));
        indexed.set(at, sample.downloads);
        previous = sample;
      }
      evidenceById.set(assetId, indexed);
      check(previous && baseline && compareTime(previous.observedAt, baseline.observedAt) === 0 && previous.downloads === baseline.downloads);
    }
    identity(repo.identity, id(key), true);
    shape(repo.series, seriesNames);
    for (const name of seriesNames) for (const [date, record] of Object.entries(object(repo.series[name]))) {
      day(date); shape(record, ['observedAt', 'state', 'value']);
      const observedDate = instant(record.observedAt).slice(0, 10);
      check(states.includes(record.state));
      check(name === 'views' || name === 'clones' ? date <= observedDate && (date !== observedDate || record.state !== 'available') : date === observedDate);
      value(name, record.value, record.state);
      if (name === 'releases' && record.state !== 'unavailable') {
        for (const release of record.value.releases) for (const asset of release.assets) {
          const baseline = object(repo.lastAssetSamples)[asset.id];
          check(baseline && instant(baseline.observedAt) >= instant(record.observedAt));
          const at = instant(record.observedAt);
          if (instant(baseline.observedAt) === at) check(baseline.downloads === asset.downloads);
          if (evidenceById.has(asset.id)) check(evidenceById.get(asset.id).get(at) === asset.downloads);
        }
      }
    }
    for (const [op, health] of Object.entries(object(repo.health))) {
      check(Object.hasOwn(operations, op)); shape(health, ['attemptedAt', 'lastSuccessAt', 'outcome', 'error']);
      instant(health.attemptedAt); check(states.includes(health.outcome));
      if (health.lastSuccessAt !== null) instant(health.lastSuccessAt);
      if (health.outcome === 'available') check(health.lastSuccessAt !== null && health.error === null);
      else failure(health.error);
    }
    for (const [key, sample] of Object.entries(object(repo.lastAssetSamples))) {
      id(key); shape(sample, ['observedAt', 'downloads']); instant(sample.observedAt); count(sample.downloads);
    }
    for (const [key, events] of Object.entries(object(repo.assetDiscontinuities))) {
      id(key); check(Object.hasOwn(repo.lastAssetSamples, key));
      let previous = null;
      for (const event of array(events, 10000)) {
        const current = instant(event);
        check((previous === null || previous < current) && current <= instant(repo.lastAssetSamples[key].observedAt));
        previous = current;
      }
    }
  }
  check(Buffer.byteLength(JSON.stringify(history)) <= maxHistoryBytes);
  return history;
}

function upsert(map, date, row) {
  const old = map[date];
  if (old) {
    const order = compareTime(row.observedAt, old.observedAt);
    if (order === 0) { check(row.state === old.state && isDeepStrictEqual(row.value, old.value)); return; }
    const quality = state => state === 'available' ? 2 : state === 'partial' ? 1 : 0;
    if (quality(row.state) < quality(old.state) || (quality(row.state) === quality(old.state) && order < 0)) return;
  }
  map[date] = row;
}
function markReset(repo, assetId, observedAt) {
  const markers = repo.assetDiscontinuities[assetId] ??= [];
  if (!markers.some(marker => instant(marker) === observedAt)) { markers.push(observedAt); markers.sort(compareTime); }
}
function observeAssets(repo, inventory, observedAt) {
  const evidence = repo.assetEvidence ??= {};
  const seed = new Map();
  for (const release of inventory.releases) for (const asset of release.assets ?? []) {
    if (!Object.hasOwn(evidence, asset.id)) seed.set(asset.id, new Map());
  }
  if (seed.size) for (const row of Object.values(repo.series.releases)) {
    if (row.state === 'unavailable') continue;
    const at = instant(row.observedAt);
    for (const release of row.value.releases) for (const asset of release.assets) seed.get(asset.id)?.set(at, asset.downloads);
  }
  for (const [assetId, samples] of seed) {
    const baseline = repo.lastAssetSamples[assetId];
    if (baseline) samples.set(instant(baseline.observedAt), baseline.downloads);
    const ordered = [...samples].sort(([a], [b]) => a.localeCompare(b)).map(([at, downloads]) => ({ observedAt: at, downloads }));
    for (let i = 1; i < ordered.length; i++) {
      if (ordered[i].downloads < ordered[i - 1].downloads) markReset(repo, assetId, ordered[i].observedAt);
    }
    evidence[assetId] = ordered;
  }
  return { releases: inventory.releases.map(({ assetsState, error, assets, ...release }) => ({ ...release, assets: (assets ?? []).map(asset => {
    const samples = evidence[asset.id];
    let left = 0, right = samples.length;
    while (left < right) {
      const middle = (left + right) >>> 1;
      if (samples[middle].observedAt < observedAt) left = middle + 1;
      else right = middle;
    }
    const next = samples[left], previous = samples[left - 1];
    if (next?.observedAt === observedAt) check(next.downloads === asset.downloads);
    else {
      check(samples.length < 10000);
      samples.splice(left, 0, { observedAt, downloads: asset.downloads });
    }
    if (previous && asset.downloads < previous.downloads) markReset(repo, asset.id, observedAt);
    if (next && next.observedAt !== observedAt && next.downloads < asset.downloads) markReset(repo, asset.id, next.observedAt);
    repo.lastAssetSamples[asset.id] = { ...samples.at(-1) };
    return asset;
  }) })) };
}
export function mergeCollection(history, collection) {
  const output = structuredClone(validateHistory(history));
  shape(collection, ['schemaVersion', 'results']); check(collection.schemaVersion === 1);
  const seen = new Set();
  for (const result of array(collection.results, 100)) {
    shape(result, ['expectedId', 'identity', 'operations']);
    const key = id(result.expectedId); check(!seen.has(key)); seen.add(key);
    if (result.identity !== null) identity(result.identity, key);
    let repo = output.repositories[key];
    let latest = null;
    for (const [op, row] of Object.entries(object(result.operations))) {
      check(Object.hasOwn(operations, op));
      shape(row, ['attemptedAt', 'observedAt', 'lastSuccessAt', 'outcome', 'value', 'error']);
      const attemptedAt = instant(row.attemptedAt);
      check(states.includes(row.outcome));
      const available = row.outcome === 'available', unavailable = row.outcome === 'unavailable';
      const observedAt = unavailable ? null : instant(row.observedAt);
      check(unavailable ? row.value === null && row.observedAt === null : result.identity !== null && observedAt >= attemptedAt);
      check(available ? instant(row.lastSuccessAt) === observedAt && row.error === null : row.lastSuccessAt === null);
      if (!available) failure(row.error);
      if (latest === null || (observedAt ?? attemptedAt) > latest) latest = observedAt ?? attemptedAt;
    }
    if (result.identity !== null && latest !== null) {
      if (!repo) repo = output.repositories[key] = { identity: { ...result.identity, lastSeenAt: latest }, series: Object.fromEntries(seriesNames.map(name => [name, {}])), health: {}, lastAssetSamples: {}, assetDiscontinuities: {} };
      else {
        const order = compareTime(latest, repo.identity.lastSeenAt);
        if (!order) check(isDeepStrictEqual({ ...result.identity, lastSeenAt: latest }, { ...repo.identity, lastSeenAt: latest }));
        if (order > 0) repo.identity = { ...result.identity, lastSeenAt: latest };
      }
    }
    if (!repo) continue;
    for (const [op, row] of Object.entries(result.operations)) {
      const name = operations[op], attemptedAt = instant(row.attemptedAt), outcome = row.outcome;
      const observedAt = row.observedAt === null ? null : instant(row.observedAt);
      const old = repo.health[op];
      const order = old ? compareTime(attemptedAt, old.attemptedAt) : 1;
      if (!order) check(old.outcome === outcome && isDeepStrictEqual(old.error, row.error));
      const lastSuccessAt = outcome === 'available' && (!old?.lastSuccessAt || compareTime(observedAt, old.lastSuccessAt) > 0) ? observedAt : old?.lastSuccessAt ?? null;
      if (order >= 0) repo.health[op] = { attemptedAt, lastSuccessAt, outcome, error: structuredClone(row.error) };
      else if (lastSuccessAt !== old.lastSuccessAt) old.lastSuccessAt = lastSuccessAt;
      if (outcome === 'unavailable') continue;
      const date = observedAt.slice(0, 10);
      if (op === 'views' || op === 'clones') {
        const days = new Set();
        for (const sample of array(row.value, 14)) {
          shape(sample, ['date', 'state', 'value']);
          check(day(sample.date) <= date && !days.has(sample.date) && ['available', 'partial'].includes(sample.state)); days.add(sample.date);
          value(name, sample.value, sample.state);
          upsert(repo.series[name], sample.date, { observedAt, state: sample.state, value: structuredClone(sample.value) });
        }
      } else {
        value(name, row.value, outcome, result.identity.slug, true);
        const data = structuredClone(row.value);
        upsert(repo.series[name], date, { observedAt, state: outcome, value: op === 'releases' ? observeAssets(repo, data, observedAt) : data });
      }
    }
  }
  return validateHistory(output);
}
