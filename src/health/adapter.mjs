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
const withheld = (runs, started, ended) => normalizeEvidence({ runs, observationStartedAt: started,
  observationEndedAt: ended }, null);

export async function acquireSyntheticHealth({ transport, reconcileTransport = transport, clock, schedule, budgets = {},
  evaluationAt, observationStartedAt, observationEndedAt, expected, verifier, composition }) {
  if (typeof transport !== 'function' || typeof clock !== 'function' || typeof schedule !== 'function' ||
      !expected || !Number.isFinite(Date.parse(evaluationAt)) || !Number.isFinite(Date.parse(observationStartedAt)) ||
      !Number.isFinite(Date.parse(observationEndedAt))) throw new TypeError('Invalid synthetic adapter configuration');
  const collect = async sender => acquireWindow({ transport: sender, start: Date.parse(evaluationAt) - 30 * 86400000,
    end: Date.parse(evaluationAt), clock, schedule, budgets, shared });
  const shared = { start: clock(), pages: 0, requests: 0, bytes: 0 };
  let first;
  try { first = await collect(transport); }
  catch { return withheld([], observationStartedAt, observationEndedAt); }
  if (typeof reconcileTransport !== 'function') return withheld(first.records, observationStartedAt, observationEndedAt);
  let second;
  try { second = await collect(reconcileTransport); }
  catch { return withheld(first.records, observationStartedAt, observationEndedAt); }
  const reconciliation = reconcileInventory(first.records, second.records, expected);
  const references = configured.get(verifier);
  const exactRunFields = new Set(['id', 'workflow', 'ref', 'event', 'mode', 'createdAt', 'attempts', 'installation', 'repository', 'path']);
  if (first.records.some(run => Object.keys(run).some(key => !exactRunFields.has(key))))
    return withheld(first.records, observationStartedAt, observationEndedAt);
  if (!reconciliation.consistent || compositions.get(composition) !== verifier || !references || references.asOf !== true ||
      canonical(references.runs) !== canonical(first.records) || references.observationStartedAt !== observationStartedAt ||
      references.observationEndedAt !== observationEndedAt || references.evaluationAt !== evaluationAt ||
      Date.parse(observationStartedAt) > Date.parse(observationEndedAt) || Date.parse(observationEndedAt) > Date.parse(evaluationAt)) {
    return withheld(first.records, observationStartedAt, observationEndedAt);
  }
  const bindings = new Map();
  const acquireResource = async (route, sender = transport) => (await acquirePages({ transport: sender, initial: route,
    allowPrefixes: [route.split('?')[0]], clock, schedule, budgets, shared })).records;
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
          perAttempt[attempt.number][family] = await acquireResource(attemptRoutes[family]);
        }
      }
      observed[run.id] = { attempts: attemptRecords, dispatch: dispatchRecords, perAttempt };
    }
  } catch { return withheld(first.records, observationStartedAt, observationEndedAt); }
  if (canonical(references.resources) !== canonical(observed)) return withheld(first.records, observationStartedAt, observationEndedAt);
  const exact = (items, id, value) => Array.isArray(items) && items.length === 1 && items[0]?.[id] === value ? items[0] : null;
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
    const deployment = linked && collection && deploymentJob?.conclusion === 'success' && attempt.deployment?.conclusion === 'success' &&
      artifact.generated === attempt.deployment?.publication?.generated &&
      artifact.artifactId === attempt.deployment?.publication?.artifactId &&
      artifact.uploadedArtifactId === attempt.deployment?.publication?.uploadedArtifactId &&
      publication.deploymentId === attempt.deployment?.publication?.deploymentId &&
      served.digest === attempt.deployment?.publication?.served &&
      publication.revision === persistence.revision && artifact.revision === persistence.revision && artifact.artifactId &&
      artifact.uploadedArtifactId === artifact.artifactId && publication.deploymentId &&
      artifact.generated && artifact.generated === artifact.uploaded && artifact.uploaded === publication.deployed &&
      publication.deployed === served.digest && served.historical === true &&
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
