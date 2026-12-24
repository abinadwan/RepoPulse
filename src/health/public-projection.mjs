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

export function projectPublicHealth({ health, coverage = null, publishedRepositoryCount = null } = {}) {
  if (!object(health)) throw new TypeError('Invalid health result');
  const latest = object(health.latest) ? health.latest : {};
  const rates = object(health.rates) ? health.rates : {};
  const freshnessStatus = freshness.has(health.freshness?.status) ? health.freshness.status : 'unknown';
  const collection = status(latest.collection), deployment = status(latest.deployment), pipeline = status(latest.pipeline);
  const overall = pipeline === 'success' && freshnessStatus === 'fresh' ? 'healthy' :
    [collection, deployment, pipeline, freshnessStatus].some(value => ['failed', 'cancelled', 'timed_out', 'critical'].includes(value)) ? 'critical' :
    collection === 'unknown' || deployment === 'unknown' || pipeline === 'unknown' || freshnessStatus === 'unknown' ? 'unknown' : 'degraded';
  const result = {
    overall, freshness: freshnessStatus,
    lastSuccessfulCollectionAt: stamp(health.lastSuccessfulCollectionAt) ? health.lastSuccessfulCollectionAt : null,
    lastSuccessfulDeploymentAt: stamp(health.lastSuccessfulDeploymentAt) ? health.lastSuccessfulDeploymentAt : null,
    latest: { collection, deployment, pipeline },
    rates: { collection: rate(rates.collection), deployment: rate(rates.deployment), pipeline: rate(rates.pipeline) }
  };
  if (object(coverage)) result.coverage = {
    views: { measured: Number.isSafeInteger(coverage.views?.measured) ? coverage.views.measured : 0, eligible: Number.isSafeInteger(coverage.views?.eligible) ? coverage.views.eligible : 0 },
    clones: { measured: Number.isSafeInteger(coverage.clones?.measured) ? coverage.clones.measured : 0, eligible: Number.isSafeInteger(coverage.clones?.eligible) ? coverage.clones.eligible : 0 }
  };
  if (Number.isSafeInteger(publishedRepositoryCount) && publishedRepositoryCount >= 0) result.publishedRepositoryCount = publishedRepositoryCount;
  return result;
}

export function validatePublicHealth(value) {
  const allowed = new Set(['overall', 'freshness', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt', 'latest', 'rates', 'coverage', 'publishedRepositoryCount']);
  const validCoverage = value.coverage === undefined || object(value.coverage) && ['views', 'clones'].every(key => object(value.coverage[key]) && Number.isSafeInteger(value.coverage[key].measured) && value.coverage[key].measured >= 0 && Number.isSafeInteger(value.coverage[key].eligible) && value.coverage[key].eligible >= 0 && value.coverage[key].measured <= value.coverage[key].eligible);
  if (!object(value) || Object.keys(value).some(key => !allowed.has(key)) || !validCoverage || value.publishedRepositoryCount !== undefined && (!Number.isSafeInteger(value.publishedRepositoryCount) || value.publishedRepositoryCount < 0) || !['healthy', 'degraded', 'critical', 'unknown'].includes(value.overall) ||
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
