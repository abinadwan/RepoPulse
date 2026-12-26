// Pure adapter from reconciled Actions inventory and separately authenticated facts.
// Maps are keyed by `${runId}:${attemptNumber}`; map entries are trusted only when
// their verified flag is true. No network access, publication inference, or mutation.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const unknown = () => ({ state: 'unknown', value: null });
const metric = value => object(value) && (value.state === 'available' && Number.isSafeInteger(value.value) && value.value >= 0 ||
  ['missing', 'partial', 'unavailable'].includes(value.state) && value.value === null) ?
  { state: value.state, value: value.value } : unknown();
const lookup = (map, key) => map instanceof Map ? map.get(key) : undefined;
const validTime = (value, lower, upper) => timestamp(value) && Date.parse(value) >= Date.parse(lower) && Date.parse(value) <= Date.parse(upper);

// Rebind the archived attestation to the independently reconciled view before
// supplying any historical fact to the calculator.
export function matchHistoricalFacts(prior, inventory) {
  if (!prior?.context || !prior.facts || inventory.reconciledListing !== true) return null;
  const { repositoryId, workflowId, runId, attempt, headSha } = prior.context;
  const run = inventory.runs.find(item => item.id === runId && item.repositoryId === repositoryId &&
    item.workflowId === workflowId && item.headSha === headSha && item.headBranch === 'main' &&
    item.workflowRole === 'collection');
  const matched = run?.attempts.find(item => item.number === attempt && item.status === 'completed');
  const matches = (name, fact) => fact && matched?.jobs.some(job => job.name === name && job.id === fact.jobId &&
    job.runId === runId && job.attempt === attempt && job.status === 'completed' && job.conclusion === 'success' &&
    job.completedAt === fact.completedAt);
  const collection = matches('collect', prior.facts.collection) ? prior.facts.collection : null;
  const publication = collection && prior.facts.publication?.collectionJobId === collection.jobId &&
    matches('deploy', prior.facts.publication) ? prior.facts.publication : null;
  return collection || publication ? { collection, publication } : null;
}

export function adaptOperationalHistory({ inventory, evaluationAt, observationStartedAt, observationEndedAt,
  collectionProofs = new Map(), publicationProofs = new Map(), manualModes = new Map(),
  lastVerifiedCollectionAt = null, expectedWorkflowId = null, expectedRepositoryId = null } = {}) {
  if (!object(inventory) || !Array.isArray(inventory.runs) || !timestamp(evaluationAt) ||
      !timestamp(observationStartedAt) || !timestamp(observationEndedAt)) throw new TypeError('Invalid operational history boundary');
  // A reconciled read interval is not an atomic point-in-time snapshot.
  // Only an explicitly established as-of witness can enable current rates.
  const cutoffAt = inventory.cutoffAt ?? inventory.evaluationAt;
  const validCutoff = timestamp(cutoffAt) && cutoffAt >= observationStartedAt && cutoffAt <= observationEndedAt;
  const windowStart = validCutoff ? new Date(Date.parse(cutoffAt) - 30 * 86400000).toISOString() : null;
  const observed = Date.parse(observationStartedAt) <= Date.parse(observationEndedAt) &&
    Date.parse(observationEndedAt) <= Date.parse(evaluationAt) && inventory.complete === true &&
    inventory.reconciledListing === true && inventory.atomicSnapshot === false &&
    validCutoff && inventory.windowStart === windowStart;
  const inventoryIdentityValid = inventory.runs.every(run =>
    (expectedWorkflowId === null || run.workflowId === expectedWorkflowId) &&
    (expectedRepositoryId === null || run.repositoryId === expectedRepositoryId));
  if (!inventoryIdentityValid) throw new TypeError('Inventory identity mismatch');
  const runs = inventory.runs.filter(run => run.workflowRole !== 'legacy').map(run => ({
    id: String(run.id), workflow: 'RepoPulse', ref: run.headBranch === 'main' ? 'refs/heads/main' : null,
    event: run.event, createdAt: run.createdAt,
    mode: run.event === 'schedule' ? 'collect' : (() => {
      const mode = lookup(manualModes, `${run.id}:${run.runAttempt}`);
      return mode?.verified === true && mode.runId === run.id &&
        mode.attempt === run.runAttempt && mode.workflowId === run.workflowId && mode.headSha === run.headSha &&
        ['collect', 'initialize'].includes(mode.mode) ? mode.mode : null;
    })(),
    attempts: Array.isArray(run.attempts) ? run.attempts.map(attempt => {
      const key = `${run.id}:${attempt.number}`;
      const collect = attempt.jobs?.find(job => job.name === 'collect');
      const deploy = attempt.jobs?.find(job => job.name === 'deploy');
      const start = attempt.startedAt;
      const end = attempt.completionUpperBoundAt ?? attempt.completedAt;
      const stage = job => {
        if (!job) return null;
        const skipped = job.status === 'completed' && job.conclusion === 'skipped';
        const invertedSkipped = skipped && timestamp(job.startedAt) && timestamp(job.completedAt) &&
          Date.parse(job.startedAt) - Date.parse(job.completedAt) === 1000 &&
          validTime(job.completedAt, start, end) && validTime(job.startedAt, start, end);
        return { conclusion: job.conclusion, completedAt: invertedSkipped ? null : job.completedAt,
          terminalObserved: skipped, inventoryComplete: inventory.complete === true };
      };
      const collection = stage(collect);
      const deployment = stage(deploy);
      const proof = lookup(collectionProofs, key);
      if (collection) {
        collection.completeness = proof?.verified === true && ['complete', 'partial'].includes(proof.completeness) ? proof.completeness : 'unknown';
        collection.metrics = { views: proof?.verified === true ? metric(proof.metrics?.views) : unknown(),
          clones: proof?.verified === true ? metric(proof.metrics?.clones) : unknown() };
        const chronology = validTime(start, run.createdAt, observationEndedAt) &&
          validTime(collection.completedAt, start, end) &&
          (proof?.wrote === false && proof.persistedAt === null &&
            validTime(proof?.readbackAt, start, collection.completedAt) ||
            proof?.wrote !== false && validTime(proof?.persistedAt, start, collection.completedAt) &&
            validTime(proof?.readbackAt, proof.persistedAt, collection.completedAt));
        collection.persistence = { revisionMatches: proof?.verified === true && proof.revisionMatches === true && chronology,
          readback: proof?.verified === true && proof.readback === true && chronology,
          ...(chronology ? { wrote: proof.wrote === false ? false : true,
            persistedAt: proof.persistedAt, readbackAt: proof.readbackAt } : {}) };
      }
      const published = lookup(publicationProofs, key);
      if (deployment && published?.verified === true && typeof published.generated === 'string' && published.generated) {
        deployment.publication = { generated: published.generated, uploaded: published.uploaded,
          deployed: published.deployed, served: published.served,
          deploymentSucceeded: published.deploymentSucceeded === true,
          revisionMatches: published.revisionMatches === true,
          deploymentIdMatches: published.deploymentIdMatches === true,
          servedVerified: published.servedVerified === true };
      }
      return { number: attempt.number, status: attempt.status, startedAt: start, createdAt: attempt.createdAt,
        completionUpperBoundAt: end,
        collection: collection ?? null, deployment: deployment ?? null };
    }) : null
  }));
  const [priorRun, priorAttempt] = typeof lastVerifiedCollectionAt?.key === 'string' ?
    lastVerifiedCollectionAt.key.split(':') : [];
  const matched = inventory.runs.find(r => String(r.id) === priorRun)?.attempts?.find(a => String(a.number) === priorAttempt);
  const priorProof = lookup(collectionProofs, lastVerifiedCollectionAt?.key);
  const prior = object(lastVerifiedCollectionAt) && lastVerifiedCollectionAt.verified === true &&
    inventory.complete === true &&
    priorProof?.verified === true && priorProof.revisionMatches === true && priorProof.readback === true &&
    matched?.jobs?.find(job => job.name === 'collect')?.conclusion === 'success' &&
    matched.jobs.find(job => job.name === 'collect').completedAt === lastVerifiedCollectionAt.completedAt &&
    validTime(priorProof.readbackAt, matched.startedAt, lastVerifiedCollectionAt.completedAt) &&
    (priorProof.wrote === false && priorProof.persistedAt === null ||
      validTime(priorProof.persistedAt, matched.startedAt, priorProof.readbackAt)) &&
    timestamp(lastVerifiedCollectionAt.completedAt) &&
    Date.parse(lastVerifiedCollectionAt.completedAt) <= Date.parse(observationEndedAt) ?
    lastVerifiedCollectionAt.completedAt : null;
  return { runs, snapshotAt: observationEndedAt, observationStartedAt, observationEndedAt,
    asOfVerified: false, observationModel: observed ? 'reconciled' : null,
    atomicSnapshot: false, inventoryCutoffAt: validCutoff ? cutoffAt : null,
    inventoryComplete: inventory.complete === true,
    servedAt: null,
    lastVerifiedCollectionAt: prior };
}
