import { bindCollectionJob, bindFeedArtifact } from '../automation/attempt-linkage.mjs';
import { verifyServedFeed, servedFeedURL } from './publication-proof.mjs';
import { canonicalDigest } from '../automation/b5-rehearsal.mjs';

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
  const raw = artifacts.filter(a => a.id === upload.artifactId);
  if (raw.length !== 1 || canonicalDigest(raw[0].digest) !== `sha256:${upload.feedDigest}` ||
      canonicalDigest(upload.archiveDigest) !== `sha256:${upload.feedDigest}`) return unknown;
  const deploy = jobs.filter(j => j.name === 'deploy');
  if (deploy.length !== 1 || deploy[0].run_id !== context.runId ||
      deploy[0].run_attempt !== context.attempt || deploy[0].conclusion !== 'success' ||
      !positive(deploy[0].id) || time(deploy[0].completed_at) === null) return unknown;
  const rawDigestStep = jobs.filter(j => j.id === context.collectionJobId)[0]?.steps?.filter(s =>
    s.name === 'Verify raw artifact digest');
  if (rawDigestStep?.length !== 1 || rawDigestStep[0].conclusion !== 'success') return unknown;
  // Observed production Pages statuses carry exact Actions run/job URLs, not
  // payload.run_attempt; authenticate attempt through the attempt-specific
  // Actions jobs list. The statuses endpoint itself is scoped to deploymentId.
  const matching = deployments.filter(d => d.id === context.deploymentId &&
    d.environment === 'github-pages' && d.sha === context.headSha && d.task === 'deploy');
  // A successful deployment for the same revision but a different attempt can
  // still be served; chronology and observed digest must identify this attempt.
  const competing = deployments.filter(d => d.id !== context.deploymentId &&
    d.environment === 'github-pages' && d.sha === context.headSha &&
    time(d.created_at) !== null && time(d.created_at) >= time(matching[0]?.created_at));
  const step = deploy[0].steps?.filter(s => s.name === 'Deploy verified live site');
  const started = time(step?.[0]?.started_at), finished = time(step?.[0]?.completed_at);
  const expectedURL = `https://github.com/abinadwan/RepoPulse/actions/runs/${context.runId}/job/${deploy[0].id}`;
  const success = statuses.filter(s => s.state === 'success' &&
    s.log_url === expectedURL && s.target_url === expectedURL &&
    s.environment_url === 'https://abinadwan.github.io/RepoPulse/');
  if (matching.length !== 1 || competing.length !== 0 ||
      !['main', context.headSha].includes(matching[0].ref) ||
      step?.length !== 1 || step[0].conclusion !== 'success' ||
      started === null || finished === null || started > finished ||
      success.length !== 1 || time(success[0].created_at) === null ||
      time(success[0].created_at) < started ||
      time(matching[0].created_at) === null ||
      time(success[0].created_at) < time(matching[0].created_at) ||
      time(success[0].created_at) < finished ||
      time(success[0].created_at) > time(deploy[0].completed_at) + 120000) return unknown;
  const observed = await verifyServedFeed({ url: servedFeedURL, digest: upload.feedDigest,
    transport, now });
  if (!observed.verified || time(observed.observedAt) < time(deploy[0].completed_at)) return unknown;
  return { publicationVerified: true, collectionVerified: false, servedDigestVerified: true,
    provenance: { repositoryId: context.repositoryId, workflowId: context.workflowId,
      runId: context.runId, attempt: context.attempt, collectionJobId: context.collectionJobId,
      deploymentJobId: deploy[0].id, artifactId: upload.artifactId,
      deploymentId: matching[0].id, feedDigest: upload.feedDigest,
      artifactArchiveDigest: artifacts.find(a => a.id === upload.artifactId).digest,
      servedAt: observed.observedAt, source: 'authenticated-actions-metadata-and-served-bytes' } };
}
