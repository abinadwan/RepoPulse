import { normalizeApiTimestamp } from './api-timestamp.mjs';
import { calculateHealth } from './calculate.mjs';
import { bindCollectionJob } from '../automation/attempt-linkage.mjs';
import { checkCollectionPersistence } from '../automation/collection-persistence.mjs';
import { adaptOperationalHistory } from './operational-history.mjs';

const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? Date.parse(value) : null;
const actionTime = value => {
  const canonical = normalizeApiTimestamp(value);
  return canonical === null ? null : Date.parse(canonical);
};
const activeStatuses = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending']);
const positive = value => Number.isSafeInteger(value) && value > 0;
const terminal = new Set(['success', 'failure', 'cancelled', 'timed_out', 'skipped']);

// Caller supplies only authenticated fixed-route Actions metadata. These are
// execution observations, never assertions about persisted or served bytes.
export function observeAttemptExecution({ context, metadata, evaluationAt }) {
  const unknown = { collection: 'unknown', deployment: 'unknown', pipeline: 'unknown', active: false };
  const at = stamp(evaluationAt), run = metadata?.run, jobs = metadata?.jobs;
  if (at === null || !context || !positive(context.runId) || !positive(context.attempt) ||
      !positive(context.repositoryId) || !positive(context.workflowId) || !Array.isArray(jobs) ||
      metadata.repository?.id !== context.repositoryId ||
      metadata.repository.full_name !== 'abinadwan/RepoPulse' ||
      metadata.workflow?.id !== context.workflowId ||
      metadata.workflow.path !== '.github/workflows/live-pages.yml' ||
      run?.id !== context.runId || run.run_attempt !== context.attempt ||
      run.workflow_id !== context.workflowId || run.repository?.id !== context.repositoryId ||
      run.path !== '.github/workflows/live-pages.yml' || run.head_branch !== 'main' ||
      !['schedule', 'workflow_dispatch'].includes(run.event) ||
      run.head_sha !== context.headSha ||
      (context.collectionJobId != null && !positive(context.collectionJobId)) ||
      jobs.some(j => j.run_id !== context.runId || j.run_attempt !== context.attempt ||
        !['collect', 'deploy', 'inspect-evidence'].includes(j.name)) ||
      jobs.filter(j => j.name === 'collect').length > 1 ||
      jobs.filter(j => j.name === 'deploy').length > 1 ||
      jobs.filter(j => j.name === 'inspect-evidence').length > 1 ||
      context.collectionJobId != null && jobs.filter(j => j.name === 'collect').length === 1 &&
        jobs.find(j => j.name === 'collect').id !== context.collectionJobId) return unknown;
  const active = activeStatuses.has(run.status);
  if (active ? run.conclusion != null : run.status !== 'completed') return unknown;
  const stage = name => {
    const job = jobs.find(j => j.name === name);
    if (!job) return 'unknown';
    if (!positive(job.id)) return 'unknown';
    if (job.status === 'queued' && job.started_at === null && job.completed_at === null &&
        job.conclusion === null) return 'active';
    if (job.status === 'in_progress' && actionTime(job.started_at) !== null &&
        actionTime(job.started_at) <= at && job.completed_at === null &&
        job.conclusion === null) return 'active';
    if (job.status === 'completed' && job.conclusion === 'skipped' &&
        job.started_at === null && job.completed_at === null) return 'skipped';
    if (actionTime(job.started_at) === null || actionTime(job.started_at) > at) return 'unknown';
    if (job.status !== 'completed' || !terminal.has(job.conclusion) ||
        actionTime(job.completed_at) === null || actionTime(job.completed_at) < actionTime(job.started_at) ||
        actionTime(job.completed_at) > at) return 'unknown';
    return job.conclusion === 'failure' ? 'failed' : job.conclusion;
  };
  const collection = stage('collect'), deployment = stage('deploy');
  const collectionJob = jobs.find(j => j.name === 'collect');
  const deploymentJob = jobs.find(j => j.name === 'deploy');
  if (collectionJob && deploymentJob && collection === 'success' && deployment === 'success' &&
      actionTime(deploymentJob.started_at) < actionTime(collectionJob.completed_at)) return unknown;
  if (run.status === 'completed' &&
      [collection, deployment, stage('inspect-evidence')].includes('active')) return unknown;
  if (active) return { collection, deployment, pipeline: 'active', active };
  const pipeline = collection === 'unknown' || deployment === 'unknown' ? 'unknown' :
    collection === 'failed' || deployment === 'failed' ? 'failed' :
    collection === 'timed_out' || deployment === 'timed_out' ? 'timed_out' :
    collection === 'cancelled' || deployment === 'cancelled' ? 'cancelled' :
    collection === 'success' && deployment === 'success' ? 'success' :
    collection === 'skipped' || deployment === 'skipped' ? 'skipped' : 'unknown';
  return { collection, deployment, pipeline, active };
}

// Consumes results from the authenticated fixed-route reader and bounded
// served-byte verifier, not self-declared producer success flags. A single
// prospective observation is never a complete 30-day inventory or as-of proof.
export function calculateOperationalHealth({ context, evidence, metadata, publication, handoff,
  inventory, collectionProofs, publicationProofs, manualModes,
  observationStartedAt, observationEndedAt, lastVerifiedCollectionAt, evaluationAt }) {
  const at = stamp(evaluationAt);
  if (at === null) throw new TypeError('Invalid evaluation time');
  const identity = { repository: 'abinadwan/RepoPulse', repositoryId: context?.repositoryId,
    workflowId: context?.workflowId, runId: context?.runId, attempt: context?.attempt,
    jobName: 'collect', jobId: context?.collectionJobId };
  const job = Array.isArray(metadata?.jobs) ? metadata.jobs.filter(j => j.name === 'collect') : [];
  const record = evidence?.persistence;
  const start = actionTime(job[0]?.started_at), end = actionTime(job[0]?.completed_at);
  const persisted = stamp(record?.persistedAt), readback = stamp(record?.readbackAt);
  const collection = handoff?.accepted === true && job.length === 1 &&
    job[0].status === 'completed' && job[0].conclusion === 'success' &&
    (metadata?.run?.status === 'completed' ||
      activeStatuses.has(metadata?.run?.status) && metadata.run.conclusion == null) &&
    metadata.run.run_attempt === identity.attempt &&
    metadata.run.head_sha === context?.headSha && metadata.run.head_branch === 'main' &&
    ['schedule', 'workflow_dispatch'].includes(metadata.run.event) &&
    bindCollectionJob({ context: identity, repository: metadata.repository,
      workflow: metadata.workflow, run: metadata.run, jobs: metadata.jobs }).consistent &&
    checkCollectionPersistence(record, identity).consistent &&
    record.revision === context?.revision &&
    start !== null && end !== null && readback !== null &&
    start <= readback && readback <= end && end <= at &&
    (record.wrote === true && persisted !== null && start <= persisted && persisted <= readback ||
      record.wrote === false && record.persistedAt === null);
  const p = publication?.provenance;
  const publicationSupported = publication?.publicationVerified === true &&
    publication.servedDigestVerified === true && p?.source === 'authenticated-actions-metadata-and-served-bytes' &&
    p.repositoryId === identity.repositoryId && p.workflowId === identity.workflowId &&
    p.runId === identity.runId && p.attempt === identity.attempt &&
    p.collectionJobId === identity.jobId && p.artifactId === context.feedArtifactId &&
    p.deploymentId === context.deploymentId && p.feedDigest === context.feedDigest &&
    positive(p.deploymentJobId) && stamp(p.servedAt) !== null && stamp(p.servedAt) <= at;
  const historical = inventory && observationStartedAt && observationEndedAt ? adaptOperationalHistory({
    inventory, evaluationAt, observationStartedAt, observationEndedAt,
    collectionProofs, publicationProofs, manualModes, lastVerifiedCollectionAt,
    expectedWorkflowId: context?.workflowId, expectedRepositoryId: context?.repositoryId }) : null;
  const normalized = historical ?? { runs: [], snapshotAt: evaluationAt, observationStartedAt: evaluationAt,
    observationEndedAt: evaluationAt, asOfVerified: false, inventoryComplete: false,
    lastVerifiedCollectionAt: null, servedAt: null };
  const historicalTime = stamp(normalized.lastVerifiedCollectionAt);
  const currentTime = collection ? end : null;
  normalized.lastVerifiedCollectionAt = [historicalTime, currentTime].filter(x => x !== null && x <= at)
    .sort((a, b) => b - a).map(x => new Date(x).toISOString())[0] ?? null;
  normalized.servedAt = publicationSupported ? p.servedAt : null;
  return { execution: observeAttemptExecution({ context, metadata, evaluationAt }),
    facts: { collectionVerified: collection, publicationVerified: publicationSupported,
    collectionCompletedAt: collection ? new Date(end).toISOString() : null,
    servedAt: publicationSupported ? p.servedAt : null },
  health: calculateHealth(normalized, evaluationAt) };
}
