const sha = x => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x);
const validIdentity = x => x && typeof x.repository === 'string' && x.repository.length > 0 &&
  Number.isSafeInteger(x.repositoryId) && x.repositoryId > 0 &&
  Number.isSafeInteger(x.workflowId) && x.workflowId > 0 &&
  Number.isSafeInteger(x.runId) && x.runId > 0 &&
  Number.isSafeInteger(x.attempt) && x.attempt > 0 &&
  x.jobName === 'collect' && Number.isSafeInteger(x.jobId) && x.jobId > 0;

// Producer-side record, emitted only after an exact state write and full
// validated readback; a separate verifier must authenticate job provenance.
export async function recordCollectionPersistence({ store, identity, history, previousRevision }) {
  if (!validIdentity(identity) || typeof store?.saveObserved !== 'function') throw new Error('Invalid collection identity');
  const result = await store.saveObserved(history, previousRevision);
  if (result.wrote !== true && result.wrote !== false || !sha(result.revision) || result.readbackRevision !== result.revision ||
      result.wrote === false && result.persistedAt !== null ||
      result.wrote === true && !Number.isFinite(Date.parse(result.persistedAt)) ||
      !Number.isFinite(Date.parse(result.readbackAt)) ||
      result.wrote === true && Date.parse(result.persistedAt) > Date.parse(result.readbackAt)) throw new Error('Persistence readback unavailable');
  const { repository, repositoryId, workflowId, runId, attempt, jobName, jobId } = identity;
  return { repository, repositoryId, workflowId, runId, attempt, jobName, jobId,
    wrote: result.wrote, revision: result.revision, readbackRevision: result.readbackRevision,
    persistedAt: result.persistedAt, readbackAt: result.readbackAt,
    producerRecorded: true, verified: false };
}

// A producer can capture the exact observed revision without asserting an
// Actions job ID. The latter must be resolved by a separate authenticated
// attempt-job API read before any verified collection fact is possible.
export async function recordStateReadback({ store, history, previousRevision }) {
  if (typeof store?.saveObserved !== 'function') throw new Error('Invalid state store');
  const result = await store.saveObserved(history, previousRevision);
  if (!sha(result.revision) || result.readbackRevision !== result.revision ||
      result.wrote !== true && result.wrote !== false ||
      result.wrote === false && result.persistedAt !== null ||
      result.wrote === true && !Number.isFinite(Date.parse(result.persistedAt)) ||
      !Number.isFinite(Date.parse(result.readbackAt)) ||
      result.wrote === true && Date.parse(result.persistedAt) > Date.parse(result.readbackAt)) throw new Error('Persistence readback unavailable');
  return { ...result, producerRecorded: true, verified: false };
}

export function checkCollectionPersistence(record, expected) {
  const unknown = { consistent: false, verified: false };
  if (!validIdentity(expected) || !record || record.producerRecorded !== true ||
      record.wrote !== true && record.wrote !== false ||
      record.verified !== false || !sha(record.revision) || record.readbackRevision !== record.revision ||
      record.wrote === false && record.persistedAt !== null ||
      record.wrote === true && !Number.isFinite(Date.parse(record.persistedAt)) ||
      !Number.isFinite(Date.parse(record.readbackAt)) ||
      record.wrote === true && Date.parse(record.persistedAt) > Date.parse(record.readbackAt) ||
      ['repository', 'repositoryId', 'workflowId', 'runId', 'attempt', 'jobName', 'jobId']
        .some(key => record[key] !== expected[key])) return unknown;
  return { consistent: true, verified: false };
}
