import { acquirePages, acquireWindow, reconcileInventory } from './acquire.mjs';
import { normalizeEvidence } from './normalize.mjs';

// Test authority configuration is a trusted composition action, not an ordinary
// adapter-input claim. These fixtures are not operational authentication.
const canonical = value => JSON.stringify(value);
const configured = new WeakMap();
const compositions = new WeakMap();
export function createSyntheticVerifier(reference) {
  if (!reference || !Array.isArray(reference.runs)) throw new TypeError('Invalid synthetic reference');
  const verifier = Object.freeze({});
  configured.set(verifier, structuredClone(reference));
  return verifier;
}
// Explicit trusted composition phase: construct before injecting an untrusted
// transport. An ordinary acquireSyntheticHealth invocation cannot select it.
export function configureSyntheticAdapter({ trustedFixture, expected }) {
  if (!trustedFixture || !expected) throw new TypeError('Invalid trusted synthetic composition');
  const fixed = structuredClone(trustedFixture);
  const pinned = structuredClone(expected);
  const verifier = createSyntheticVerifier(fixed);
  const composition = Object.freeze({ acquire: options => acquireSyntheticHealth({ ...options, expected: pinned,
    verifier, composition }) });
  compositions.set(composition, verifier);
  return composition;
}
const resourceRoutes = (run, attempt) => ({
  attempts: `/runs/${run}/attempts?page=1`, dispatch: `/runs/${run}/dispatch?page=1`,
  jobs: `/runs/${run}/attempts/${attempt}/jobs?page=1`,
  persistence: `/runs/${run}/attempts/${attempt}/persistence?page=1`,
  artifacts: `/runs/${run}/attempts/${attempt}/artifacts?page=1`,
  deployment: `/runs/${run}/attempts/${attempt}/deployment?page=1`,
  served: `/runs/${run}/attempts/${attempt}/served?page=1`
});
const historicalFact = (reference, expected, evaluationAt, ended) => {
  const h = reference?.historicalCollection;
  if (!h || typeof h.runId !== 'string' || !h.runId || !Number.isSafeInteger(h.attempt) || h.attempt < 1 ||
      typeof h.jobId !== 'string' || !h.jobId || typeof h.revision !== 'string' || !h.revision ||
      h.readbackRevision !== undefined && h.readbackRevision !== h.revision ||
      h.expectedRunId !== undefined && h.expectedRunId !== h.runId ||
      h.expectedAttempt !== undefined && h.expectedAttempt !== h.attempt ||
      h.expectedJobId !== undefined && h.expectedJobId !== h.jobId ||
      h.installation !== expected?.installation || h.repository !== expected?.repository ||
      h.workflow !== expected?.workflow || h.ref !== expected?.ref) return null;
  const times = [h.persistedAt, h.readbackAt, h.completedAt].map(value => Date.parse(value));
  if (times.some(time => !Number.isFinite(time)) || times[0] > times[1] || times[1] > times[2] ||
      times[2] > Date.parse(ended) || times[2] > Date.parse(evaluationAt)) return null;
  return h.completedAt;
};
const withheld = (runs, started, ended, historical = null) => ({ ...normalizeEvidence({ runs, observationStartedAt: started,
  observationEndedAt: ended }, null), lastVerifiedCollectionAt: historical });

export async function acquireSyntheticHealth({ transport, reconcileTransport = transport, clock, schedule, budgets = {},
  evaluationAt, observationStartedAt, observationEndedAt, expected, verifier, composition }) {
  if (typeof transport !== 'function' || typeof clock !== 'function' || typeof schedule !== 'function' ||
      !expected || !Number.isFinite(Date.parse(evaluationAt)) || !Number.isFinite(Date.parse(observationStartedAt)) ||
      !Number.isFinite(Date.parse(observationEndedAt))) throw new TypeError('Invalid synthetic adapter configuration');
  const collect = async sender => acquireWindow({ transport: sender, start: Date.parse(evaluationAt) - 30 * 86400000,
    end: Date.parse(evaluationAt), clock, schedule, budgets, shared });
  const shared = { start: clock(), pages: 0, requests: 0, bytes: 0 };
  const references = configured.get(verifier);
  const trusted = compositions.get(composition) === verifier;
  let historical = trusted ? historicalFact(references, expected, evaluationAt, observationEndedAt) : null;
  if (historical !== null && references.historicalResources !== undefined) {
    try {
      const h = references.historicalCollection;
      const routes = resourceRoutes(h.runId, h.attempt);
      const jobs = (await acquirePages({ transport, initial: routes.jobs, allowPrefixes: [routes.jobs.split('?')[0]],
        clock, schedule, budgets, shared })).records;
      const persistence = (await acquirePages({ transport, initial: routes.persistence,
        allowPrefixes: [routes.persistence.split('?')[0]], clock, schedule, budgets, shared })).records;
      const collection = jobs.find(job => job.id === h.jobId && job.runId === h.runId && job.attempt === h.attempt &&
        job.stage === 'collection' && job.conclusion === 'success' && job.completedAt === h.completedAt);
      const readback = persistence.find(record => record.runId === h.runId && record.attempt === h.attempt &&
        record.revision === h.revision && record.readbackRevision === h.revision &&
        record.persistedAt === h.persistedAt && record.readbackAt === h.readbackAt);
      if (canonical(jobs) !== canonical(references.historicalResources.jobs) ||
          canonical(persistence) !== canonical(references.historicalResources.persistence) || !collection || !readback)
        historical = null;
    } catch { historical = null; }
  }
  let first;
  try { first = await collect(transport); }
  catch { return withheld([], observationStartedAt, observationEndedAt, historical); }
  if (typeof reconcileTransport !== 'function') return withheld(first.records, observationStartedAt, observationEndedAt, historical);
  let second;
  try { second = await collect(reconcileTransport); }
  catch { return withheld(first.records, observationStartedAt, observationEndedAt, historical); }
  const reconciliation = reconcileInventory(first.records, second.records, expected);
  const exactRunFields = new Set(['id', 'workflow', 'ref', 'event', 'mode', 'createdAt', 'attempts', 'installation', 'repository', 'path']);
  if (first.records.some(run => Object.keys(run).some(key => !exactRunFields.has(key))))
    return withheld(first.records, observationStartedAt, observationEndedAt);
  if (!reconciliation.consistent || !trusted || !references || references.asOf !== true ||
      canonical(references.runs) !== canonical(first.records) || references.observationStartedAt !== observationStartedAt ||
      references.observationEndedAt !== observationEndedAt || references.evaluationAt !== evaluationAt ||
      Date.parse(observationStartedAt) > Date.parse(observationEndedAt) || Date.parse(observationEndedAt) > Date.parse(evaluationAt)) {
    return withheld(first.records, observationStartedAt, observationEndedAt);
  }
  const bindings = new Map();
  const acquireResource = async (route, sender = transport) => (await acquirePages({ transport: sender, initial: route,
    allowPrefixes: [route.split('?')[0]], clock, schedule, budgets, shared })).records;
  // A separately pinned synthetic historical record can stand in for the
  // temporary artifact only after its original verification is fully bound.
  const preservedPublication = (run, attempt, proof) => {
    const h = references.historicalPublication;
    if (!h || !proof) return false;
    const instant = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? Date.parse(value) : null;
    const times = [proof.persistence[0]?.readbackAt, attempt.collection?.completedAt, h.generatedAt,
      h.uploadedAt, h.verifiedAt, h.deployedAt, h.publishedAt, h.servedAt].map(instant);
    const expiry = instant(h.expiresAt), validFrom = h.validFrom === undefined ? null : instant(h.validFrom);
    return h.purpose === 'publication' && canonical(h.source) === canonical(expected) &&
      [proof.jobs, proof.persistence, proof.deployment, proof.served].every(items =>
        Array.isArray(items) && (items === proof.jobs ? items.length === 2 : items.length === 1) &&
        items.every(record => record.runId === run.id && record.attempt === attempt.number)) &&
      h.runId === run.id && h.attempt === attempt.number && h.collectionJobId === proof.jobs[0]?.id &&
      h.deploymentJobId === proof.jobs[1]?.id && proof.jobs[0]?.stage === 'collection' &&
      proof.jobs[0]?.conclusion === 'success' && proof.jobs[1]?.stage === 'deployment' &&
      proof.jobs[1]?.conclusion === 'success' && h.revision === proof.persistence[0]?.revision &&
      h.revision === proof.persistence[0]?.readbackRevision &&
      h.revision === proof.deployment[0]?.revision && h.artifactId === attempt.deployment?.publication?.artifactId &&
      h.uploadedArtifactId === attempt.deployment?.publication?.uploadedArtifactId &&
      h.digest === attempt.deployment?.publication?.generated && h.digest === proof.deployment[0]?.deployed &&
      h.deploymentId === proof.deployment[0]?.deploymentId &&
      h.deploymentId === attempt.deployment?.publication?.deploymentId &&
      h.servedId === proof.served[0]?.id && proof.served[0]?.historical === true &&
      (proof.deployment[0]?.purpose === undefined || proof.deployment[0].purpose === 'publication') &&
      (proof.served[0]?.purpose === undefined || proof.served[0].purpose === 'publication') &&
      h.digest === proof.served[0]?.digest && h.servedAt === proof.served[0]?.observedAt &&
      h.publishedAt === attempt.deployment?.completedAt &&
      times.every(time => time !== null) && expiry !== null &&
      (h.validFrom === undefined || validFrom !== null && validFrom <= times[4]) && times[4] < expiry &&
      times.every((time, index) => index === 0 || times[index - 1] <= time) &&
      Date.parse(observationStartedAt) <= times[7] &&
      times[7] <= Date.parse(observationEndedAt) && times[7] <= Date.parse(evaluationAt);
  };
  const observed = {};
  try {
    for (const run of first.records) {
      const routes = resourceRoutes(run.id, 1);
      const attemptRecords = await acquireResource(routes.attempts);
      const dispatchRecords = await acquireResource(routes.dispatch);
      const perAttempt = {};
      for (const attempt of run.attempts) {
        const attemptRoutes = resourceRoutes(run.id, attempt.number);
        perAttempt[attempt.number] = {};
        for (const family of ['jobs', 'persistence', 'artifacts', 'deployment', 'served']) {
          if (family === 'artifacts' &&
              references.historicalPublication !== undefined &&
              Array.isArray(references.resources?.[run.id]?.perAttempt?.[attempt.number]?.artifacts) &&
              references.resources[run.id].perAttempt[attempt.number].artifacts.length === 0) {
            perAttempt[attempt.number].artifacts = []; continue;
          }
          perAttempt[attempt.number][family] = await acquireResource(attemptRoutes[family]);
        }
      }
      observed[run.id] = { attempts: attemptRecords, dispatch: dispatchRecords, perAttempt };
    }
  } catch { return withheld(first.records, observationStartedAt, observationEndedAt); }
  if (canonical(references.resources) !== canonical(observed)) return withheld(first.records, observationStartedAt, observationEndedAt);
  const exact = (items, id, value) => Array.isArray(items) && items.length === 1 && items[0]?.[id] === value ? items[0] : null;
  // Optional synthetic publication event metadata is established by the trusted
  // composition and corroborated by a distinct resource, never raw flags alone.
  const publicationTimeline = (artifact, publication, served, persistence, attempt) => {
    const fields = [artifact?.generatedAt, artifact?.uploadedAt, artifact?.expiresAt,
      artifact?.verifiedAt, publication?.deployedAt, artifact?.purpose, publication?.purpose, served?.purpose];
    if (fields.every(value => value === undefined)) return true; // Earlier trusted fixtures retain their contract.
    const instant = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? Date.parse(value) : null;
    const [generated, uploaded, expiry, verified, deployed] = fields.slice(0, 5).map(instant);
    const validFrom = artifact.validFrom === undefined ? null : instant(artifact.validFrom);
    const readback = instant(persistence?.readbackAt), collection = instant(attempt.collection?.completedAt);
    const deployment = instant(attempt.deployment?.completedAt), observed = instant(served?.observedAt);
    return [generated, uploaded, expiry, verified, deployed, readback, collection, deployment, observed].every(x => x !== null) &&
      (artifact.validFrom === undefined || validFrom !== null && validFrom <= verified) && verified < expiry &&
      readback <= collection && collection <= generated && generated <= uploaded && uploaded <= verified &&
      verified <= deployed && deployed <= deployment && deployment <= observed &&
      artifact.purpose === 'publication' && publication.purpose === 'publication' && served.purpose === 'publication';
  };
  for (const run of first.records) {
    const evidence = observed[run.id];
    const dispatch = exact(evidence.dispatch, 'id', run.id);
    if (!dispatch || dispatch.mode !== run.mode || dispatch.event !== run.event ||
        !Array.isArray(evidence.attempts) || evidence.attempts.length !== run.attempts.length)
      return withheld(first.records, observationStartedAt, observationEndedAt);
    for (const attempt of run.attempts) {
      const specific = exact(evidence.attempts.filter(a => a.number === attempt.number), 'runId', run.id);
      const proof = evidence.perAttempt[attempt.number];
      if (!specific || specific.status !== attempt.status || specific.startedAt !== attempt.startedAt ||
          specific.completedAt !== attempt.completedAt || canonical(proof.jobs) !== canonical(attempt.jobs))
        return withheld(first.records, observationStartedAt, observationEndedAt);
    }
  }
  for (const run of first.records) for (const attempt of run.attempts) {
    const proof = observed[run.id].perAttempt[attempt.number];
    const persistence = exact(proof.persistence, 'runId', run.id);
    const artifact = exact(proof.artifacts, 'runId', run.id);
    const publication = exact(proof.deployment, 'runId', run.id);
    const served = exact(proof.served, 'runId', run.id);
    const collectionJob = proof.jobs.find(job => job.stage === 'collection');
    const deploymentJob = proof.jobs.find(job => job.stage === 'deployment');
    const linked = [persistence, artifact, publication, served].every(p => p && p.attempt === attempt.number);
    const collection = persistence?.attempt === attempt.number && collectionJob?.conclusion === 'success' && attempt.collection?.conclusion === 'success' &&
      typeof persistence?.revision === 'string' && persistence.revision.length > 0 &&
      persistence.revision === persistence.readbackRevision &&
      persistence.revision === attempt.collection?.persistence?.revision &&
      Number.isFinite(Date.parse(persistence.persistedAt)) && Number.isFinite(Date.parse(persistence.readbackAt)) &&
      Date.parse(attempt.startedAt) <= Date.parse(persistence.persistedAt) &&
      Date.parse(persistence.persistedAt) <= Date.parse(persistence.readbackAt) &&
      Date.parse(persistence.readbackAt) <= Date.parse(attempt.collection.completedAt);
    const historicalDeployment = collection && !artifact && preservedPublication(run, attempt, proof);
    const deployment = historicalDeployment || linked && collection && deploymentJob?.conclusion === 'success' && attempt.deployment?.conclusion === 'success' &&
      artifact.generated === attempt.deployment?.publication?.generated &&
      artifact.artifactId === attempt.deployment?.publication?.artifactId &&
      artifact.uploadedArtifactId === attempt.deployment?.publication?.uploadedArtifactId &&
      publication.deploymentId === attempt.deployment?.publication?.deploymentId &&
      served.digest === attempt.deployment?.publication?.served &&
      publication.revision === persistence.revision && artifact.revision === persistence.revision && artifact.artifactId &&
      artifact.uploadedArtifactId === artifact.artifactId && publication.deploymentId &&
      artifact.generated && artifact.generated === artifact.uploaded && artifact.uploaded === publication.deployed &&
      publication.deployed === served.digest && served.historical === true &&
      publicationTimeline(artifact, publication, served, persistence, attempt) &&
      Number.isFinite(Date.parse(served.observedAt)) &&
      Date.parse(attempt.deployment.completedAt) <= Date.parse(served.observedAt) &&
      Date.parse(observationStartedAt) <= Date.parse(served.observedAt) &&
      Date.parse(served.observedAt) <= Date.parse(observationEndedAt);
    bindings.set(`${run.id}:${attempt.number}`, { collection: !!collection, deployment: !!deployment,
      stateRevision: persistence?.revision, publicationIdentity: attempt.deployment?.publication?.generated });
  }
  return normalizeEvidence({ runs: first.records, observationStartedAt, observationEndedAt }, {
    evidenceIdentity: canonical(first.records), observationIdentity: canonical([observationStartedAt, observationEndedAt]),
    bindings, asOfVerified: true, inventoryComplete: true, historical: { verified: false } });
}
