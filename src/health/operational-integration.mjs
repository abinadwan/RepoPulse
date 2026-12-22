import { calculateHealth } from './calculate.mjs';

const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? Date.parse(value) : null;
const positive = value => Number.isSafeInteger(value) && value > 0;

// Consumes results from the authenticated fixed-route reader and bounded
// served-byte verifier, not self-declared producer success flags. A single
// prospective observation is never a complete 30-day inventory or as-of proof.
export function calculateOperationalHealth({ context, evidence, metadata, publication, evaluationAt }) {
  const at = stamp(evaluationAt);
  if (at === null) throw new TypeError('Invalid evaluation time');
  const identity = { repository: 'abinadwan/RepoPulse', repositoryId: context?.repositoryId,
    workflowId: context?.workflowId, runId: context?.runId, attempt: context?.attempt,
    jobName: 'collect', jobId: context?.collectionJobId };
  // A current state ref and producer timestamps cannot independently attest
  // that the producer read back that revision at its claimed historical time.
  // This path has no trusted readback witness; collection/freshness stay unknown.
  const collection = false;
  const p = publication?.provenance;
  const publicationSupported = publication?.publicationVerified === true &&
    publication.servedDigestVerified === true && p?.source === 'authenticated-actions-metadata-and-served-bytes' &&
    p.repositoryId === identity.repositoryId && p.workflowId === identity.workflowId &&
    p.runId === identity.runId && p.attempt === identity.attempt &&
    p.collectionJobId === identity.jobId && p.artifactId === context.feedArtifactId &&
    p.deploymentId === context.deploymentId && p.feedDigest === context.feedDigest &&
    positive(p.deploymentJobId) && stamp(p.servedAt) !== null && stamp(p.servedAt) <= at;
  const normalized = { runs: [], snapshotAt: evaluationAt, observationStartedAt: evaluationAt,
    observationEndedAt: evaluationAt, asOfVerified: false, inventoryComplete: false,
    lastVerifiedCollectionAt: null,
    servedAt: publicationSupported ? p.servedAt : null };
  return { facts: { collectionVerified: collection, publicationVerified: publicationSupported,
    collectionCompletedAt: null,
    servedAt: publicationSupported ? p.servedAt : null },
  health: calculateHealth(normalized, evaluationAt) };
}
