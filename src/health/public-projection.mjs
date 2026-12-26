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

export function projectPublicHealth({ health, asOf = null, historicalFacts = null } = {}) {
  if (!object(health)) throw new TypeError('Invalid health result');
  const latest = object(health.latest) ? health.latest : {};
  const rates = object(health.rates) ? health.rates : {};
  const observed = stamp(health.lastSuccessfulCollectionAt);
  const now = stamp(asOf) ? Date.parse(asOf) : null;
  const ageHours = observed && now !== null && now >= Date.parse(health.lastSuccessfulCollectionAt) ? (now - Date.parse(health.lastSuccessfulCollectionAt)) / 3600000 : null;
  const freshnessStatus = ageHours === null ? 'unknown' : ageHours <= 30 ? 'fresh' : ageHours <= 48 ? 'stale' : 'critical';
  // Aggregates are calculated for a precise rolling window; without the
  // underlying evidence, even a one-millisecond shift cannot be recomputed.
  const ratesCurrent = now !== null && stamp(health.asOf) && Date.parse(health.asOf) === now;
  const collection = status(latest.collection), deployment = status(latest.deployment), pipeline = status(latest.pipeline);
  const overall = pipeline === 'success' && freshnessStatus === 'fresh' ? 'healthy' :
    [collection, deployment, pipeline, freshnessStatus].some(value => ['failed', 'cancelled', 'timed_out', 'critical'].includes(value)) ? 'critical' :
    collection === 'unknown' || deployment === 'unknown' || pipeline === 'unknown' || freshnessStatus === 'unknown' ? 'unknown' : 'degraded';
  const result = {
    overall, freshness: freshnessStatus,
    lastSuccessfulCollectionAt: observed && (latest.collection === 'success' ||
      ageHours !== null && historicalFacts?.collection?.completedAt === health.lastSuccessfulCollectionAt) ?
      health.lastSuccessfulCollectionAt : null,
    lastSuccessfulDeploymentAt: stamp(health.lastSuccessfulDeploymentAt) ? health.lastSuccessfulDeploymentAt : null,
    latest: { collection, deployment, pipeline },
    rates: { collection: ratesCurrent ? rate(rates.collection) : null, deployment: ratesCurrent ? rate(rates.deployment) : null, pipeline: ratesCurrent ? rate(rates.pipeline) : null }
  };
  return result;
}

export function validatePublicHealth(value) {
  const allowed = new Set(['overall', 'freshness', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt', 'latest', 'rates']);
  if (!object(value) || Object.keys(value).some(key => !allowed.has(key)) || !['healthy', 'degraded', 'critical', 'unknown'].includes(value.overall) ||
      !freshness.has(value.freshness) || !['collection', 'deployment', 'pipeline'].every(key => states.has(value.latest?.[key])) ||
      !['collection', 'deployment', 'pipeline'].every(key => {
        const expected = rate(value.rates?.[key]);
        const actual = value.rates?.[key];
        return expected === null && actual === null || expected !== null && actual?.successful === expected.successful && actual?.eligible === expected.eligible;
      }) ||
      (value.lastSuccessfulCollectionAt !== null && !stamp(value.lastSuccessfulCollectionAt)) ||
      (value.lastSuccessfulDeploymentAt !== null && !stamp(value.lastSuccessfulDeploymentAt))) throw new TypeError('Invalid public health projection');
  return value;
}
