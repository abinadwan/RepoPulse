// Pure calculations on validated public dashboard feeds. Date filters are inclusive UTC days.
const DAY = 86_400_000;
const keys = ['views', 'clones', 'uniqueViews', 'uniqueClones'];
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const dateMs = value => {
  const ms = Date.parse(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(ms) && iso(ms) === value ? ms : null;
};
const windowFor = (start, end) => start === null || end === null || start > end ? null :
  { start: iso(start), end: iso(end), days: 1 + (end - start) / DAY };
const size = (start, end) => start > end ? 0 : 1 + (end - start) / DAY;
const metricsOf = fn => Object.fromEntries(keys.map(key => [key, fn(key)]));
const compareLabel = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function eligibleDays(period, boundary) {
  if (!period || boundary.start === null || boundary.end === null) return null;
  return size(Math.max(dateMs(period.start), boundary.start), Math.min(dateMs(period.end), boundary.end));
}

function measure(values) {
  let sum = 0n, peak = null;
  for (const [date, count] of values) {
    const value = BigInt(count);
    sum += value;
    if (!peak || value > peak.value) peak = { value, dates: [date] };
    else if (value === peak.value) peak.dates.push(date);
  }
  peak?.dates.sort(compareLabel);
  return { sum: values.size ? sum : null, peak };
}

function readout(period, values, eligible, includeDaily, coverage) {
  const { sum, peak } = measure(values);
  const measuredDays = values.size;
  const { total, observedCells, eligibleCells } = coverage ??
    { total: sum, observedCells: measuredDays, eligibleCells: eligible };
  const availability = total === null ? 'unavailable' : eligibleCells === null ? 'unknown' :
    observedCells < eligibleCells || measuredDays < period?.days ? 'partial' : 'complete';
  const result = { total, measuredDays, eligibleDays: eligible, observedCells, eligibleCells, availability,
    average: sum === null ? null : Number(sum) / measuredDays, peak };
  if (includeDaily) {
    // A pathological explicit span must not allocate millions of missing date entries.
    const dates = period && period.days <= 3660
      ? Array.from({ length: period.days }, (_, i) => iso(dateMs(period.start) + i * DAY))
      : [...values.keys()].sort(compareLabel);
    result.daily = dates.map(date => ({ date, value: values.get(date) ?? null }));
  }
  return result;
}

function full(metric, period) {
  return Boolean(period && metric.eligibleDays === period.days && metric.measuredDays === period.days);
}

function compared(metric, prior, period, previousPeriod) {
  const absolute = full(metric, period) && full(prior, previousPeriod) ? metric.total - prior.total : null;
  return { ...metric, comparison: { previousTotal: prior.total, absolute,
    percent: absolute === null || prior.total === 0n ? null : 100 * Number(absolute) / Number(prior.total),
    previousMeasuredDays: prior.measuredDays, previousEligibleDays: prior.eligibleDays,
    previousObservedCells: prior.observedCells, previousEligibleCells: prior.eligibleCells } };
}

export function analyzeTraffic(feed, { start = '', end = '', includeDaily = true } = {}) {
  const updated = feed.schemaVersion === 2 ? dateMs(feed.updatedAt?.slice(0, 10)) : null;
  const sources = feed.repositories.map(repo => ({ ...repo, boundary: {
    start: feed.schemaVersion === 2 ? dateMs(repo.eligibleStart) : null, end: updated,
  } }));
  const legacyStarts = sources.flatMap(repo => repo.boundary.start === null && repo.daily.length
    ? [dateMs(repo.daily[0].date)] : []);
  const rowEnds = sources.flatMap(repo => repo.daily.length ? [dateMs(repo.daily.at(-1).date)] : []);
  const knownStarts = sources.flatMap(({ boundary }) => boundary.start === null ? [] : [boundary.start]);
  const defaultStarts = [...knownStarts, ...legacyStarts];
  const left = start ? dateMs(start) : defaultStarts.length ? Math.min(...defaultStarts) : null;
  const right = end ? dateMs(end) : updated ?? (rowEnds.length ? Math.max(...rowEnds) : null);
  const period = windowFor(left, right);
  const priorStart = period ? left - period.days * DAY : null;
  const previousPeriod = priorStart !== null && priorStart >= dateMs('0000-01-01') ? windowFor(priorStart, left - DAY) : null;

  function calculate(range, includeDaily) {
    const repository = sources.map(repo => {
      const rows = range ? repo.daily.filter(row => row.date >= range.start && row.date <= range.end &&
        (repo.boundary.start === null || dateMs(row.date) >= repo.boundary.start) &&
        (updated === null || dateMs(row.date) <= updated)) : [];
      const eligible = eligibleDays(range, repo.boundary);
      const values = metricsOf(key => new Map(rows.flatMap(row => {
        const state = row[key === 'views' || key === 'uniqueViews' ? 'viewsState' : 'clonesState'];
        return Number.isSafeInteger(row[key]) && row[key] >= 0 && (state === undefined || state === 'available')
          ? [[row.date, row[key]]] : [];
      })));
      return { label: repo.label, rows, values, metrics: metricsOf(key => readout(range, values[key], eligible, includeDaily)) };
    });
    const overview = metricsOf(key => {
      const dates = new Map();
      let total = null, observedCells = 0, eligibleCells = repository.length ? 0 : null;
      for (const repo of repository) {
        const metric = repo.metrics[key];
        if (metric.total !== null) total = (total ?? 0n) + metric.total;
        observedCells += metric.observedCells;
        eligibleCells = eligibleCells === null || metric.eligibleCells === null ? null : eligibleCells + metric.eligibleCells;
        for (const [date, value] of repo.values[key]) {
          const entry = dates.get(date) ?? { sum: 0n, count: 0 };
          entry.sum += BigInt(value);
          entry.count++;
          dates.set(date, entry);
        }
      }
      const completeDates = new Map([...dates].flatMap(([date, entry]) => entry.count === repository.length
        ? [[date, entry.sum]] : []));
      const allBounded = sources.length && sources.every(repo => repo.boundary.start !== null);
      const eligible = allBounded ? eligibleDays(range, { start: Math.max(...knownStarts), end: updated }) : null;
      return readout(range, completeDates, eligible, includeDaily, { total, observedCells, eligibleCells });
    });
    return { repository, overview };
  }

  const current = calculate(period, includeDaily);
  const previous = calculate(previousPeriod, false);
  const repositories = current.repository.map(({ label, rows, metrics }, index) => ({ label, rows,
    metrics: metricsOf(key => compared(metrics[key], previous.repository[index].metrics[key], period, previousPeriod)) }));
  const rank = key => repositories.filter(repo => full(repo.metrics[key], period))
    .map(repo => ({ label: repo.label, total: repo.metrics[key].total }))
    .sort((a, b) => a.total === b.total ? compareLabel(a.label, b.label) : a.total > b.total ? -1 : 1);
  return { period, previousPeriod, repositories,
    overview: { metrics: metricsOf(key => compared(current.overview[key], previous.overview[key], period, previousPeriod)) },
    rankings: { views: rank('views'), clones: rank('clones') } };
}
