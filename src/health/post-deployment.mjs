import { bindCollectionJob, bindFeedArtifact } from '../automation/attempt-linkage.mjs';
import { verifyServedFeed, servedFeedURL } from './publication-proof.mjs';

const positive = n => Number.isSafeInteger(n) && n > 0;
const sha = x => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
const time = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? Date.parse(x) : null;

// Inputs must come from the authenticated fixed-route API reader in the
// isolated consumer. Producer evidence is never itself an authentication root.
export async function verifyPostDeployment({ context, evidence, metadata, transport, now = Date.now }) {
  const unknown = { publicationVerified: false, collectionVerified: false, provenance: null };
  if (!context || !evidence || !metadata || typeof transport !== 'function' ||
      !positive(context.runId) || !positive(context.attempt) || !positive(context.repositoryId) ||
      !positive(context.workflowId) || !positive(context.collectionJobId) ||
      !positive(context.feedArtifactId) || !positive(context.deploymentId) || !sha(context.headSha)) return unknown;
  const { repository, workflow, run, jobs, artifacts, deployments, statuses } = metadata;
  const identity = { repository: 'abinadwan/RepoPulse', repositoryId: context.repositoryId,
    workflowId: context.workflowId, runId: context.runId, attempt: context.attempt,
    jobId: context.collectionJobId };
  const linked = bindCollectionJob({ context: identity, repository, workflow, run, jobs,
    record: evidence.persistence });
  if (!linked.consistent || run.head_sha !== context.headSha ||
      run.path !== '.github/workflows/live-pages.yml' || run.head_branch !== 'main' ||
      !['schedule', 'workflow_dispatch'].includes(run.event) ||
      !Array.isArray(artifacts) || !Array.isArray(deployments) || !Array.isArray(statuses)) return unknown;
  const upload = evidence.upload;
  if (!upload || upload.artifactId !== context.feedArtifactId ||
      !bindFeedArtifact({ identity: linked.identity, upload, jobs, artifacts }).consistent) return unknown;
  const deploy = jobs.filter(j => j.name === 'deploy');
  if (deploy.length !== 1 || deploy[0].run_id !== context.runId ||
      deploy[0].run_attempt !== context.attempt || deploy[0].conclusion !== 'success' ||
      !positive(deploy[0].id) || time(deploy[0].completed_at) === null) return unknown;
  // Pages deployment payload attempt fields are not yet established by an
  // accepted production observation. Even a structurally matching payload is
  // insufficient to promote an exact-attempt publication fact.
  const matching = deployments.filter(d => d.environment === 'github-pages' &&
    d.ref === context.headSha && d.payload?.run_id === context.runId &&
    d.payload?.run_attempt === context.attempt && d.task === 'deploy');
  if (matching.length !== 1 || matching[0].id !== context.deploymentId ||
      statuses.filter(s => s.deployment_id === matching[0].id && s.state === 'success' &&
        time(s.created_at) !== null && time(s.created_at) <= time(deploy[0].completed_at)).length !== 1) return unknown;
  const observed = await verifyServedFeed({ url: servedFeedURL, digest: upload.feedDigest,
    transport, now });
  if (!observed.verified || time(observed.observedAt) < time(deploy[0].completed_at)) return unknown;
  return { publicationVerified: false, collectionVerified: false, servedDigestVerified: true,
    provenance: { repositoryId: context.repositoryId, workflowId: context.workflowId,
      runId: context.runId, attempt: context.attempt, collectionJobId: context.collectionJobId,
      deploymentJobId: deploy[0].id, artifactId: upload.artifactId,
      deploymentId: matching[0].id, feedDigest: upload.feedDigest,
      artifactArchiveDigest: artifacts.find(a => a.id === upload.artifactId).digest,
      servedAt: observed.observedAt, source: 'authenticated-actions-metadata-and-served-bytes' } };
}
