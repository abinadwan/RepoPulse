// Pure internal model. Never import this module into the public feed or Pages build.
const day = 86_400_000;
const hour = 3_600_000;
const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? Date.parse(value) : null;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const age = (time, at) => time !== null && time <= at ? (at - time) / hour : null;
const status = value => { switch (value) {
  case 'success': return 'success'; case 'failure': return 'failed'; case 'cancelled': return 'cancelled';
  case 'timed_out': return 'timed_out'; case 'skipped': return 'skipped'; default: return 'unknown';
} };
const metric = value => {
  if (!object(value)) return { state: 'unknown', value: null };
  if (value.state === 'available' && Number.isSafeInteger(value.value) && value.value >= 0) return { state: 'available', value: value.value };
  if (['missing', 'partial', 'unavailable'].includes(value.state) && value.value === null) return { state: value.state, value: null };
  return { state: 'unknown', value: null };
};
const completionBound = attempt => stamp(attempt?.completionUpperBoundAt ?? attempt?.completedAt);
const activeStatuses = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending']);
const lowerBoundary = attempt => stamp(attempt?.startedAt) ??
  (activeStatuses.has(attempt?.status) ? stamp(attempt.createdAt) : null);
const stage = (value, start, end, attempt, inventoryComplete) => {
  if (!object(value) || start === null || end === null) return 'unknown';
  const finished = stamp(value.completedAt);
  if (value.conclusion === 'skipped' && value.completedAt === null && value.terminalObserved === true &&
      value.inventoryComplete === true && inventoryComplete === true && attempt.status === 'completed' &&
      completionBound(attempt) !== null && completionBound(attempt) >= start && completionBound(attempt) <= end) return 'skipped';
  return finished !== null && finished >= start && finished <= end ? status(value.conclusion) : 'unknown';
};

function classify(attempt, at, snapshotAt, inventoryComplete) {
  if (!object(attempt) || attempt.status !== 'completed') return { collection: 'unknown', deployment: 'unknown', pipeline: 'unknown', completeness: 'unknown', metrics: { views: metric(null), clones: metric(null) }, completedAt: null };
  const collection = stage(attempt.collection, stamp(attempt.startedAt), Math.min(at, snapshotAt, completionBound(attempt)), attempt, inventoryComplete);
  const completeness = ['complete', 'partial', 'unknown'].includes(attempt.collection?.completeness) ? attempt.collection.completeness : 'unknown';
  const persistence = attempt.collection?.persistence;
  const completion = stamp(attempt.collection?.completedAt);
  const persisted = persistence?.persistedAt === undefined ? null : stamp(persistence.persistedAt);
  const readback = persistence?.readbackAt === undefined ? null : stamp(persistence.readbackAt);
  const proofChronology = readback !== null && readback >= stamp(attempt.startedAt) && readback <= completion &&
    (persistence?.wrote === false && persistence.persistedAt === null ||
      persistence?.wrote !== false && persisted !== null && persisted >= stamp(attempt.startedAt) && persisted <= readback);
  const collectionVerified = collection === 'success' && persistence?.revisionMatches === true && persistence.readback === true && proofChronology;
  const c = collection === 'success' && !collectionVerified ? 'unknown' : collection;
  const deploymentStage = stage(attempt.deployment, stamp(attempt.startedAt), Math.min(at, snapshotAt, completionBound(attempt)), attempt, inventoryComplete);
  const p = attempt.deployment?.publication;
  const generated = typeof p?.generated === 'string' && p.generated.length > 0;
  const matched = generated && p.uploaded === p.generated && p.deployed === p.generated && p.served === p.generated &&
    p.deploymentSucceeded === true && p.revisionMatches === true && p.deploymentIdMatches === true && p.servedVerified === true;
  const contradiction = generated && p.deployed && p.deployed !== p.generated;
  const orderedStages = stamp(attempt.collection?.completedAt) !== null &&
    stamp(attempt.deployment?.completedAt) !== null &&
    stamp(attempt.deployment.completedAt) >= stamp(attempt.collection.completedAt);
  const d = deploymentStage === 'success' ? matched && orderedStages ? 'success' : 'unknown' : deploymentStage;
  const verifiedCollection = c;
  const pipeline = verifiedCollection === 'success' && d === 'success' ? 'success' :
    verifiedCollection === 'failed' || d === 'failed' ? 'failed' :
    verifiedCollection === 'unknown' || d === 'unknown' ? 'unknown' :
    verifiedCollection === 'cancelled' || d === 'cancelled' ? 'cancelled' :
    verifiedCollection === 'timed_out' || d === 'timed_out' ? 'timed_out' : 'skipped';
  return { collection: verifiedCollection, deployment: d, pipeline, completeness,
    metrics: { views: metric(attempt.collection?.metrics?.views), clones: metric(attempt.collection?.metrics?.clones) },
    completedAt: collectionVerified ? stamp(attempt.collection.completedAt) : null,
    unreliableDeployment: contradiction };
}

export function calculateHealth(evidence, evaluationAt) {
  const at = stamp(evaluationAt);
  if (at === null || !object(evidence) || !Array.isArray(evidence.runs)) throw new TypeError('Invalid normalized health evidence');
  const observationStart = stamp(evidence.observationStartedAt);
  const observationEnd = stamp(evidence.observationEndedAt);
  const snapshotAge = age(stamp(evidence.snapshotAt), at);
  const servedAge = age(stamp(evidence.servedAt), at);
  const snapshotInstant = stamp(evidence.snapshotAt);
  const cutoff = evidence.inventoryCutoffAt === undefined ? at : stamp(evidence.inventoryCutoffAt);
  // The inventory's existing maximum acquisition duration is 120 seconds. The
  // approved 30-hour freshness bound also limits how long an as-of calculation
  // can be presented. Neither rule makes the two-pass listing atomic.
  const reconciled = evidence.observationModel === 'reconciled' && evidence.atomicSnapshot === false;
  const observationValid = observationStart !== null && observationEnd !== null && observationStart <= observationEnd && observationEnd <= at &&
    observationEnd === snapshotInstant && cutoff !== null && observationStart <= cutoff && cutoff <= observationEnd &&
    (reconciled && observationEnd - observationStart <= 120_000 ||
      evidence.asOfVerified === true && !reconciled && cutoff === at && observationEnd === at);
  const current = observationValid && at - cutoff <= 30 * hour;
  const start = new Date((cutoff ?? at) - 30 * day).toISOString();
  const candidates = evidence.runs.filter(r => object(r) && r.workflow === 'RepoPulse' && r.ref === 'refs/heads/main' &&
    (r.event === 'schedule' || r.event === 'workflow_dispatch') &&
    stamp(r.createdAt) !== null && cutoff !== null && stamp(r.createdAt) >= cutoff - 30 * day && stamp(r.createdAt) < cutoff);
  const eligible = candidates.filter(r => r.mode === 'collect');
  const ids = new Set();
  let inconsistent = evidence.inventoryComplete !== true || !observationValid || evidence.runs.some(r =>
    !object(r) || r.workflow === 'RepoPulse' && r.ref === 'refs/heads/main' &&
    (r.event === 'schedule' || r.event === 'workflow_dispatch') && stamp(r.createdAt) === null) || candidates.some(r =>
    r.event === 'workflow_dispatch' && !['collect', 'initialize'].includes(r.mode) || r.event === 'schedule' && r.mode !== 'collect');
  let active = 0;
  const completed = [];
  for (const r of eligible) {
    if (typeof r.id !== 'string' || !r.id || ids.has(r.id) || !Array.isArray(r.attempts) || !r.attempts.length) { inconsistent = true; continue; }
    ids.add(r.id);
    const attempts = [...r.attempts].sort((a, b) => a.number - b.number);
    // A later attempt first observed after the cutoff cannot retroactively
    // replace the latest attempt in the cutoff's half-open inventory. Without
    // an atomic as-of witness, its historical denominator is inconclusive.
    if (reconciled && cutoff !== null && attempts.some(a => lowerBoundary(a) !== null && lowerBoundary(a) > cutoff)) {
      inconsistent = true;
      continue;
    }
    if (attempts.some((a, i) => !object(a) || !Number.isSafeInteger(a.number) || a.number < 1 ||
      i && a.number === attempts[i - 1].number || lowerBoundary(a) === null ||
      lowerBoundary(a) < stamp(r.createdAt) || lowerBoundary(a) > snapshotInstant ||
      i && lowerBoundary(a) < lowerBoundary(attempts[i - 1]))) { inconsistent = true; continue; }
    const last = attempts.at(-1);
    if (attempts.some((a, i) => i < attempts.length - 1 && (a.status !== 'completed' || completionBound(a) === null ||
      completionBound(a) < stamp(a.startedAt) || completionBound(a) > snapshotInstant ||
      completionBound(a) > lowerBoundary(attempts[i + 1])))) { inconsistent = true; continue; }
    if (activeStatuses.has(last.status) || last.status === 'completed' && completionBound(last) !== null && cutoff !== null && completionBound(last) > cutoff) { active++; continue; }
    if (last.status !== 'completed' || completionBound(last) === null || completionBound(last) < stamp(last.startedAt) ||
        completionBound(last) > snapshotInstant || completionBound(last) > cutoff) { inconsistent = true; continue; }
    completed.push({ run: r, attempt: last, result: classify(last, cutoff, snapshotInstant, evidence.inventoryComplete) });
  }
  const latestAttempt = eligible.map(r => ({ run: r, attempt: Array.isArray(r.attempts) ? [...r.attempts].sort((a, b) => a.number - b.number).at(-1) : null }))
    .sort((a, b) => (lowerBoundary(b.attempt) ?? -1) - (lowerBoundary(a.attempt) ?? -1));
  const tie = latestAttempt.length > 1 && lowerBoundary(latestAttempt[0].attempt) === lowerBoundary(latestAttempt[1].attempt);
  const latestCompleted = completed.find(x => x.run.id === latestAttempt[0]?.run.id)?.result;
  const latest = current && !inconsistent && !tie ? latestCompleted ?? classify(null, cutoff, snapshotInstant) : classify(null, cutoff, snapshotInstant);
  const lastCollection = completed.filter(x => x.result.collection === 'success').map(x => x.result.completedAt).filter(x => x !== null).sort((a, b) => b - a)[0] ?? null;
  const historical = stamp(evidence.lastVerifiedCollectionAt);
  const recorded = [historical, lastCollection].filter(value => value !== null && snapshotInstant !== null && value <= snapshotInstant).sort((a, b) => b - a)[0] ?? null;
  const collectionAge = snapshotInstant !== null && recorded !== null && recorded <= snapshotInstant ? age(recorded, at) : null;
  const freshness = { status: collectionAge === null ? 'unknown' : collectionAge <= 30 ? 'fresh' : collectionAge <= 48 ? 'stale' : 'critical', ageHours: collectionAge };
  const rate = key => !current || inconsistent || !completed.length || completed.some(x => x.result[key] === 'unknown' || key !== 'collection' && x.result.unreliableDeployment) ? null :
    { successful: completed.filter(x => x.result[key] === 'success').length, eligible: completed.length };
  // A missing or invalid inventory has no attested cutoff. Retain the legacy
  // internal shape so the collection/publication facts remain independently
  // recoverable without asserting an unobserved rate window.
  const windowEnd = observationValid && evidence.inventoryCutoffAt !== undefined ?
    { windowEnd: new Date(cutoff).toISOString() } : {};
  return validateHealthResult({ asOf: evaluationAt, windowStart: Object.hasOwn(windowEnd, 'windowEnd') ? start : new Date(at - 30 * day).toISOString(), ...windowEnd, snapshot: { ageHours: snapshotAge }, served: { ageHours: servedAge }, latest: {
    collection: latest.collection, deployment: latest.deployment, pipeline: latest.pipeline, completeness: latest.completeness, metrics: latest.metrics
  }, freshness, rates: { active, collection: rate('collection'), deployment: rate('deployment'), pipeline: rate('pipeline') } });
}

export function validateHealthResult(result) {
  const keys = (value, expected) => object(value) && Object.keys(value).sort().join(',') === expected.slice().sort().join(',');
  const rate = value => value === null || keys(value, ['successful', 'eligible']) && Number.isSafeInteger(value.successful) && Number.isSafeInteger(value.eligible) && value.eligible > 0 && value.successful >= 0 && value.successful <= value.eligible;
  const nullableAge = value => value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const metricValid = value => keys(value, ['state', 'value']) && (value.state === 'available' && Number.isSafeInteger(value.value) && value.value >= 0 ||
    ['missing', 'partial', 'unavailable', 'unknown'].includes(value.state) && value.value === null);
  const stateValid = value => ['success', 'failed', 'cancelled', 'timed_out', 'skipped', 'unknown'].includes(value);
  // Existing retained v1/v2 records predate windowEnd: their window ends at
  // asOf. Accept their exact legacy shape without rewriting original times.
  const hasWindowEnd = object(result) && Object.hasOwn(result, 'windowEnd');
  if (!keys(result, hasWindowEnd ? ['asOf', 'windowStart', 'windowEnd', 'snapshot', 'served', 'latest', 'freshness', 'rates'] :
    ['asOf', 'windowStart', 'snapshot', 'served', 'latest', 'freshness', 'rates']) ||
      stamp(result.asOf) === null || hasWindowEnd && (stamp(result.windowEnd) === null || stamp(result.windowEnd) > stamp(result.asOf)) ||
      stamp(result.windowStart) !== (hasWindowEnd ? stamp(result.windowEnd) : stamp(result.asOf)) - 30 * day ||
      !keys(result.snapshot, ['ageHours']) || !keys(result.served, ['ageHours']) ||
      !keys(result.latest, ['collection', 'deployment', 'pipeline', 'completeness', 'metrics']) ||
      !keys(result.latest.metrics, ['views', 'clones']) || !metricValid(result.latest.metrics.views) || !metricValid(result.latest.metrics.clones) ||
      !['collection', 'deployment', 'pipeline'].every(k => stateValid(result.latest[k])) || !['complete', 'partial', 'unknown'].includes(result.latest.completeness) ||
      !nullableAge(result.snapshot.ageHours) || !nullableAge(result.served.ageHours) ||
      !['fresh', 'stale', 'critical', 'unknown'].includes(result.freshness?.status) || !keys(result.freshness, ['status', 'ageHours']) ||
      !nullableAge(result.freshness.ageHours) ||
      !keys(result.rates, ['active', 'collection', 'deployment', 'pipeline']) || !Number.isSafeInteger(result.rates.active) || result.rates.active < 0 ||
      !['collection', 'deployment', 'pipeline'].every(k => rate(result.rates[k]))) throw new TypeError('Invalid internal health result');
  return result;
}
