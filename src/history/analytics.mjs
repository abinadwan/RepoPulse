import { day, instant } from './history.mjs';

const dayMs = 86400000;
const stamp = date => date.toISOString().slice(0, 10);
const time = date => Date.parse(`${day(date)}T00:00:00.000Z`);
const add = (a, b) => {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError('Aggregate exceeds safe integer range');
  return sum;
};
function boundary(date, unit) {
  const next = new Date(date);
  if (unit === 'day') next.setUTCDate(next.getUTCDate() + 1);
  if (unit === 'week') next.setUTCDate(next.getUTCDate() + ((8 - next.getUTCDay()) % 7 || 7));
  if (unit === 'month' || unit === 'year') {
    next.setUTCDate(1);
    if (unit === 'month') next.setUTCMonth(next.getUTCMonth() + 1);
    else next.setUTCFullYear(next.getUTCFullYear() + 1, 0);
  }
  return +next;
}
export function aggregateTraffic(records, start, end, unit = 'day') {
  const first = time(start), stop = time(end);
  if (first >= stop || stop - first > 3660 * dayMs || !['day', 'week', 'month', 'year'].includes(unit)) throw new RangeError('Invalid aggregation range');
  const result = [];
  for (let left = first; left < stop;) {
    const right = Math.min(stop, boundary(left, unit));
    let count = 0, sumOfDailyUniques = 0, observedDays = 0, partialDays = 0;
    for (let date = left; date < right; date += dayMs) {
      const row = records[stamp(new Date(date))];
      if (row?.state === 'partial') partialDays++;
      if (row?.state !== 'available') continue;
      observedDays++;
      count = add(count, row.value.count);
      sumOfDailyUniques = add(sumOfDailyUniques, row.value.uniques);
    }
    result.push({ start: stamp(new Date(left)), end: stamp(new Date(right)), expectedDays: (right - left) / dayMs, observedDays, partialDays, count: observedDays ? count : null, sumOfDailyUniques: observedDays ? sumOfDailyUniques : null });
    left = right;
  }
  return result;
}
export function latestObservation(records, start, end) {
  if (time(start) >= time(end)) throw new RangeError('Invalid observation range');
  let latest = null;
  for (const [date, row] of Object.entries(records)) {
    if (date >= start && date < end && row.state === 'available' && (!latest || instant(row.observedAt) > instant(latest.observedAt))) latest = row;
  }
  return latest;
}
export function assetDelta(repo, id, first, last) {
  if (first?.state !== 'available' || last?.state !== 'available') return null;
  const start = instant(first.observedAt), end = instant(last.observedAt);
  if (start >= end || (repo.assetDiscontinuities[id] ?? []).some(event => instant(event) > start && instant(event) <= end)) return null;
  const lookup = row => row.value.releases.flatMap(r => r.assets).find(asset => asset.id === id)?.downloads;
  const before = lookup(first), after = lookup(last);
  if (before === undefined || after === undefined || after < before) return null;
  const intermediate = Object.values(repo.series.releases)
    .filter(row => row.state !== 'unavailable' && instant(row.observedAt) > start && instant(row.observedAt) < end)
    .sort((a, b) => instant(a.observedAt).localeCompare(instant(b.observedAt)));
  let previous = before;
  for (const row of intermediate) {
    const current = lookup(row);
    if (current === undefined) continue;
    if (current < previous) return null;
    previous = current;
  }
  return after < previous ? null : { start, end, downloads: after - before };
}
