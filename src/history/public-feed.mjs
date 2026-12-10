import { createHash } from 'node:crypto';
import { day, validateHistory } from './history.mjs';

// Bind approval to the private selection and the exact public output bytes.
export function preparePublicFeed(history, selections) {
  validateHistory(history);
  if (!Array.isArray(selections) || selections.length < 1 || selections.length > 100) throw new TypeError('Invalid publication selection');
  const ids = new Set(), labels = new Set();
  const manifest = [];
  const repositories = Array.from(selections, selection => {
    if (!selection || typeof selection !== 'object') throw new TypeError('Invalid publication selection');
    const { id, label, start, end } = selection;
    if (typeof id !== 'string' || !/^[1-9]\d{0,15}$/.test(id) || !Object.hasOwn(history.repositories, id) || ids.has(id) || typeof label !== 'string' || !label.trim() || label.length > 100 || labels.has(label) || /[\p{Cc}\p{Cf}]|github_pat_|gh[pousr]_|bearer\s/iu.test(label) || day(start) >= day(end) || Date.parse(end) - Date.parse(start) > 3660 * 86400000) throw new TypeError('Invalid publication selection');
    ids.add(id); labels.add(label);
    manifest.push({ id, label, start, end });
    const { views, clones } = history.repositories[id].series;
    const daily = [...new Set([...Object.keys(views), ...Object.keys(clones)])].sort().filter(date => date >= start && date < end).flatMap(date => {
      const total = series => series[date]?.state === 'available' ? series[date].value.count : null;
      const v = total(views), c = total(clones);
      return v === null && c === null ? [] : [{ date, views: v, clones: c }];
    });
    return { label, daily };
  });
  const json = JSON.stringify({ schemaVersion: 1, datasetKind: history.datasetKind === 'synthetic' ? 'synthetic' : 'approved-public', repositories }) + '\n';
  if (Buffer.byteLength(json) > 16 * 1024 * 1024) throw new RangeError('Public feed exceeds size limit');
  const digest = createHash('sha256').update(JSON.stringify(['repopulse-public-feed-v1', manifest, json])).digest('hex');
  // Candidate bytes remain in memory; callers must not upload them for approval.
  return { json, digest };
}
export function buildPublicFeed(history, selections, approvedDigest) {
  const { json, digest } = preparePublicFeed(history, selections);
  if (history.datasetKind !== 'synthetic' && approvedDigest !== digest) throw new Error('Exact publication batch not approved');
  return json;
}
