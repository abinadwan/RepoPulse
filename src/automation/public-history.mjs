import { repositorySlug } from '../github/client.mjs';
import { day, instant, validateHistory } from '../history/history.mjs';

const metrics = ['views', 'clones'];
const quality = ['unavailable', 'partial', 'available'];
const check = ok => { if (!ok) throw new TypeError('Invalid public traffic history'); };

function object(value, keys) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)));
  if (keys) check(Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
  return value;
}

function identify(pin, label, labels) {
  check(typeof pin === 'string' && /^[1-9]\d{0,15}$/.test(pin) && Number.isSafeInteger(Number(pin)));
  const slug = repositorySlug(label);
  check(!labels.has(slug));
  labels.add(slug);
  return slug;
}

export function emptyPublic() {
  return { schemaVersion: 1, datasetKind: 'public-traffic', repositories: {} };
}

function validateRow(date, row) {
  const { observedAt, state, value } = object(row, ['observedAt', 'state', 'value']);
  const observedDay = instant(observedAt).slice(0, 10);
  check(quality.includes(state) && day(date) <= observedDay && (date !== observedDay || state !== 'available'));
  if (state === 'unavailable') return check(value === null);
  const { count, uniques } = object(value, ['count', 'uniques']);
  check(Number.isSafeInteger(count) && Number.isSafeInteger(uniques) && count >= uniques && uniques >= 0);
}

export function validatePublic(history) {
  object(history, ['schemaVersion', 'datasetKind', 'repositories']);
  check(history.schemaVersion === 1 && history.datasetKind === 'public-traffic');
  const labels = new Set();
  for (const [pin, repo] of Object.entries(object(history.repositories))) {
    const { label, series } = object(repo, ['label', 'series']);
    identify(pin, label, labels);
    object(series, metrics);
    for (const name of metrics) {
      for (const [date, row] of Object.entries(object(series[name]))) validateRow(date, row);
    }
  }
  return history;
}

// Callers must verify current public metadata first. The previous slug may
// predate a rename. Only a stable pin can connect history to an approved label.
export function projectPublic(privateV1, approvals, today) {
  check(validateHistory(privateV1).datasetKind === 'private' && Array.isArray(approvals));
  day(today);
  const output = emptyPublic(), labels = new Set(), pins = new Set();
  for (const entry of approvals) {
    const { pin, slug, label, publishFrom } = object(entry, ['pin', 'slug', 'label', 'publishFrom']);
    check(identify(pin, label, labels) === slug && !pins.has(pin));
    pins.add(pin);
    day(publishFrom);
    const source = privateV1.repositories[pin];
    if (!source || source.identity.private || publishFrom > today) continue;
    const series = { views: {}, clones: {} };
    for (const name of metrics) {
      for (const [date, { state, observedAt, value }] of Object.entries(source.series[name])) {
        if (date < publishFrom || date > today) continue;
        series[name][date] = { observedAt, state, value: value === null ? null : { count: value.count, uniques: value.uniques } };
      }
    }
    output.repositories[pin] = { label, series };
  }
  return validatePublic(output);
}

// Match the private collector's correction rules. Opposing claims for the
// same observation instant are a conflict, not a higher-quality correction.
function preferred(old, sample) {
  const a = instant(old.observedAt), b = instant(sample.observedAt);
  if (a === b) {
    check(old.state === sample.state && old.value?.count === sample.value?.count && old.value?.uniques === sample.value?.uniques);
    return old;
  }
  if (old.state === sample.state) return b > a ? sample : old;
  return quality.indexOf(sample.state) > quality.indexOf(old.state) ? sample : old;
}

export function assertRetained(previous, next) {
  validatePublic(previous);
  validatePublic(next);
  for (const [pin, repo] of Object.entries(previous.repositories)) {
    const current = next.repositories[pin];
    check(current);
    for (const name of metrics) {
      for (const [date, old] of Object.entries(repo.series[name])) {
        const sample = current.series[name][date];
        check(sample && preferred(sample, old) === sample);
      }
    }
  }
}

export function mergePublic(previous, incoming) {
  const output = structuredClone(validatePublic(previous));
  for (const [pin, repo] of Object.entries(validatePublic(incoming).repositories)) {
    const target = output.repositories[pin] ??= { label: repo.label, series: { views: {}, clones: {} } };
    target.label = repo.label;
    for (const name of metrics) {
      const days = target.series[name];
      for (const [date, sample] of Object.entries(repo.series[name])) {
        if (!days[date] || preferred(days[date], sample) === sample) days[date] = structuredClone(sample);
      }
    }
  }
  return validatePublic(output);
}
