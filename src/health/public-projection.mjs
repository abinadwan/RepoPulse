// Public health projection. Keep this boundary deliberately smaller than the
// internal evidence model: no run IDs, repository IDs, errors, logs or proofs.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const stamp = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const states = new Set(['success', 'failed', 'cancelled', 'timed_out', 'skipped', 'unknown']);
const freshness = new Set(['fresh', 'stale', 'critical', 'unknown']);
const status = value => states.has(value) ? value : 'unknown';
const rate = value => value === null ? null : object(value) &&
  Number.isSafeInteger(value.successful) && Number.isSafeInteger(value.eligible) &&
  value.eligible > 0 && value.successful >= 0 && value.successful <= value.eligible ?
  { successful: value.successful, eligible: value.eligible } : null;
const metric = value => object(value) && ['available', 'partial', 'missing', 'unavailable', 'unknown'].includes(value.state) &&
  (value.value === null || Number.isSafeInteger(value.value) && value.value >= 0) ?
  { state: value.state, value: value.value } : { state: 'unknown', value: null };
const day = 86_400_000;
const hour = 3_600_000;

export function projectPublicHealth({ health, asOf = null, historicalFacts = null,
  currentAttempt = null, historicalContext = null, historicalCompleted = false, historicalObservedAt = null } = {}) {
  if (!object(health)) throw new TypeError('Invalid health result');
  const latest = object(health.latest) ? health.latest : {};
  const rates = object(health.rates) ? health.rates : {};
  const observed = stamp(health.lastSuccessfulCollectionAt);
  const now = stamp(asOf) ? Date.parse(asOf) : null;
  const ageHours = observed && now !== null && now >= Date.parse(health.lastSuccessfulCollectionAt) ? (now - Date.parse(health.lastSuccessfulCollectionAt)) / 3600000 : null;
  const freshnessStatus = ageHours === null ? 'unknown' : ageHours <= 30 ? 'fresh' : ageHours <= 48 ? 'stale' : 'critical';
  // The archived aggregate stays anchored to its original half-open window.
  // The approved 30-hour freshness horizon limits how long it can be shown,
  // without moving either its endpoint or its calculation time.
  const end = stamp(health.windowEnd) ? Date.parse(health.windowEnd) : null;
  const calculated = stamp(health.asOf) ? Date.parse(health.asOf) : null;
  const ratesCurrent = now !== null && end !== null && calculated !== null &&
    stamp(health.windowStart) && Date.parse(health.windowStart) === end - 30 * day &&
    end <= calculated && calculated <= now && now - end <= 30 * hour;
  const rateWindow = ratesCurrent && ['collection', 'deployment', 'pipeline'].some(key => rate(rates[key])) ?
    { start: health.windowStart, end: health.windowEnd, calculatedAt: health.asOf } : null;
  // A feed produced by an active collection cannot attest its own completed
  // deployment or pipeline. Do not relabel the archived attempt as the latest.
  const newAttempt = object(currentAttempt) && Number.isSafeInteger(currentAttempt.runId) &&
    Number.isSafeInteger(currentAttempt.attempt) && currentAttempt.runId > 0 && currentAttempt.attempt > 0;
  const statusObservedAt = !newAttempt && ['collection', 'deployment', 'pipeline'].some(key => status(latest[key]) !== 'unknown') &&
    stamp(health.asOf) && now !== null && calculated <= now &&
    now - calculated <= 30 * hour ? health.asOf : null;
  const statusExpired = Object.hasOwn(health, 'windowEnd') && statusObservedAt === null;
  const collection = newAttempt || statusExpired ? 'unknown' : status(latest.collection);
  const deployment = newAttempt || statusExpired ? 'unknown' : status(latest.deployment);
  const pipeline = newAttempt || statusExpired ? 'unknown' : status(latest.pipeline);
  const historicalValid = newAttempt && historicalCompleted === true && object(historicalContext) &&
    (historicalContext.runId !== currentAttempt.runId || historicalContext.attempt !== currentAttempt.attempt) &&
    stamp(historicalObservedAt) && now !== null && Date.parse(historicalObservedAt) <= now &&
    now - Date.parse(historicalObservedAt) <= 30 * hour &&
    historicalFacts?.collection?.completedAt === health.lastSuccessfulCollectionAt &&
    historicalFacts?.publication?.completedAt === health.lastSuccessfulDeploymentAt &&
    Date.parse(historicalFacts.collection.completedAt) <= Date.parse(historicalFacts.publication.completedAt) &&
    Date.parse(historicalFacts.publication.completedAt) <= Date.parse(historicalObservedAt);
  const lastVerified = historicalValid ? { collection: 'success', deployment: 'success', pipeline: 'success',
    observedAt: historicalObservedAt } : null;
  const overall = pipeline === 'success' && freshnessStatus === 'fresh' ? 'healthy' :
    [collection, deployment, pipeline, freshnessStatus].some(value => ['failed', 'cancelled', 'timed_out', 'critical'].includes(value)) ? 'critical' :
    collection === 'unknown' || deployment === 'unknown' || pipeline === 'unknown' || freshnessStatus === 'unknown' ? 'unknown' : 'degraded';
  const result = {
    overall, freshness: freshnessStatus,
    lastSuccessfulCollectionAt: observed && (!newAttempt && latest.collection === 'success' ||
      ageHours !== null && historicalFacts?.collection?.completedAt === health.lastSuccessfulCollectionAt) ?
      health.lastSuccessfulCollectionAt : null,
    lastSuccessfulDeploymentAt: stamp(health.lastSuccessfulDeploymentAt) ? health.lastSuccessfulDeploymentAt : null,
    latest: { collection, deployment, pipeline },
    rates: { collection: rateWindow ? rate(rates.collection) : null, deployment: rateWindow ? rate(rates.deployment) : null, pipeline: rateWindow ? rate(rates.pipeline) : null },
    rateWindow, statusObservedAt, lastVerified
  };
  return result;
}

export function validatePublicHealth(value) {
  const allowed = new Set(['overall', 'freshness', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt', 'latest', 'rates', 'rateWindow', 'statusObservedAt', 'lastVerified']);
  if (!object(value) || Object.keys(value).some(key => !allowed.has(key)) || !['healthy', 'degraded', 'critical', 'unknown'].includes(value.overall) ||
      !freshness.has(value.freshness) || !['collection', 'deployment', 'pipeline'].every(key => states.has(value.latest?.[key])) ||
      !['collection', 'deployment', 'pipeline'].every(key => {
        const expected = rate(value.rates?.[key]);
        const actual = value.rates?.[key];
        return expected === null && actual === null || expected !== null && actual?.successful === expected.successful && actual?.eligible === expected.eligible;
      }) ||
      (value.lastSuccessfulCollectionAt !== null && !stamp(value.lastSuccessfulCollectionAt)) ||
      (value.lastSuccessfulDeploymentAt !== null && !stamp(value.lastSuccessfulDeploymentAt)) ||
      (value.statusObservedAt !== undefined && value.statusObservedAt !== null &&
        (!stamp(value.statusObservedAt) || ['collection', 'deployment', 'pipeline'].every(key => value.latest[key] === 'unknown'))) ||
      (value.lastVerified !== undefined && value.lastVerified !== null &&
        (!object(value.lastVerified) || Object.keys(value.lastVerified).sort().join(',') !== 'collection,deployment,observedAt,pipeline' ||
         !stamp(value.lastVerified.observedAt) || !['collection', 'deployment', 'pipeline'].every(key => states.has(value.lastVerified[key])))) ||
      (value.rateWindow !== undefined && value.rateWindow !== null &&
        (!object(value.rateWindow) || Object.keys(value.rateWindow).sort().join(',') !== 'calculatedAt,end,start' ||
         !stamp(value.rateWindow.start) || !stamp(value.rateWindow.end) || !stamp(value.rateWindow.calculatedAt) ||
         Date.parse(value.rateWindow.start) !== Date.parse(value.rateWindow.end) - 30 * day ||
         value.rateWindow.end > value.rateWindow.calculatedAt)) ||
      (Object.hasOwn(value, 'rateWindow') && ['collection', 'deployment', 'pipeline'].some(key => value.rates[key] !== null) && !object(value.rateWindow)) ||
      (value.rateWindow && ['collection', 'deployment', 'pipeline'].every(key => value.rates[key] === null))) throw new TypeError('Invalid public health projection');
  return value;
}
