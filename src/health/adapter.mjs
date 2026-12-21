import { acquirePages, reconcileInventory } from './acquire.mjs';
import { normalizeEvidence } from './normalize.mjs';

// The reference set is configured by the synthetic test operator, never taken from
// a transport response. This is not authentication of operational GitHub evidence.
const canonical = value => JSON.stringify(value);
const configured = new WeakMap();
export function createSyntheticVerifier(reference) {
  if (!reference || !Array.isArray(reference.runs)) throw new TypeError('Invalid synthetic reference');
  const verifier = Object.freeze({});
  configured.set(verifier, structuredClone(reference));
  return verifier;
}
const withheld = (runs, started, ended) => normalizeEvidence({ runs, observationStartedAt: started,
  observationEndedAt: ended }, null);

export async function acquireSyntheticHealth({ transport, reconcileTransport = transport, clock, schedule, budgets = {},
  evaluationAt, observationStartedAt, observationEndedAt, expected, verifier }) {
  if (typeof transport !== 'function' || typeof clock !== 'function' || typeof schedule !== 'function' ||
      !expected || !Number.isFinite(Date.parse(evaluationAt)) || !Number.isFinite(Date.parse(observationStartedAt)) ||
      !Number.isFinite(Date.parse(observationEndedAt))) throw new TypeError('Invalid synthetic adapter configuration');
  const collect = async sender => acquirePages({ transport: sender, initial: '/runs?page=1',
    allowPrefixes: ['/runs'], clock, schedule, budgets, shared });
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
  if (!reconciliation.consistent || !references || references.asOf !== true ||
      canonical(references.runs) !== canonical(first.records) || references.observationStartedAt !== observationStartedAt ||
      references.observationEndedAt !== observationEndedAt || references.evaluationAt !== evaluationAt ||
      Date.parse(observationStartedAt) > Date.parse(observationEndedAt) || Date.parse(observationEndedAt) > Date.parse(evaluationAt)) {
    return withheld(first.records, observationStartedAt, observationEndedAt);
  }
  const bindings = new Map();
  for (const run of first.records) for (const attempt of run.attempts) {
    const persistence = attempt.collection?.persistence, publication = attempt.deployment?.publication;
    const collectionJob = attempt.jobs.find(job => job.stage === 'collection');
    const deploymentJob = attempt.jobs.find(job => job.stage === 'deployment');
    const collection = collectionJob?.conclusion === 'success' && attempt.collection?.conclusion === 'success' &&
      typeof persistence?.revision === 'string' && persistence.revision.length > 0 &&
      persistence.revision === persistence.readbackRevision &&
      Number.isFinite(Date.parse(persistence.persistedAt)) && Number.isFinite(Date.parse(persistence.readbackAt)) &&
      Date.parse(attempt.startedAt) <= Date.parse(persistence.persistedAt) &&
      Date.parse(persistence.persistedAt) <= Date.parse(persistence.readbackAt) &&
      Date.parse(persistence.readbackAt) <= Date.parse(attempt.collection.completedAt);
    const deployment = collection && deploymentJob?.conclusion === 'success' && attempt.deployment?.conclusion === 'success' &&
      publication?.revision === persistence.revision && publication?.artifactId &&
      publication.uploadedArtifactId === publication.artifactId && publication?.deploymentId &&
      publication.generated && publication.generated === publication.uploaded && publication.uploaded === publication.deployed &&
      publication.deployed === publication.served && publication.historical === true &&
      Number.isFinite(Date.parse(publication.servedObservationAt)) &&
      Date.parse(attempt.deployment.completedAt) <= Date.parse(publication.servedObservationAt) &&
      Date.parse(observationStartedAt) <= Date.parse(publication.servedObservationAt) &&
      Date.parse(publication.servedObservationAt) <= Date.parse(observationEndedAt);
    bindings.set(`${run.id}:${attempt.number}`, { collection: !!collection, deployment: !!deployment,
      stateRevision: persistence?.revision, publicationIdentity: publication?.generated });
  }
  return normalizeEvidence({ runs: first.records, observationStartedAt, observationEndedAt }, {
    evidenceIdentity: canonical(first.records), observationIdentity: canonical([observationStartedAt, observationEndedAt]),
    bindings, asOfVerified: true, inventoryComplete: true, historical: { verified: false } });
}
