import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalDigest } from './b5-rehearsal.mjs';
import { checkCollectionPersistence } from './collection-persistence.mjs';
import { verifyPostDeployment } from '../health/post-deployment.mjs';
import { resolveDeploymentIdentity } from '../health/deployment-identity.mjs';
import { calculateOperationalHealth } from '../health/operational-integration.mjs';
import { acquireOperationalInventory, OperationalInventoryError } from '../health/operational-inventory.mjs';
import { normalizeApiTimestamp } from '../health/api-timestamp.mjs';
import { acquireHistoricalHealth, acquireHistoricalModes, listHistoricalArtifacts } from '../health/historical-artifacts.mjs';
import { matchHistoricalFacts } from '../health/operational-history.mjs';
import { readHistoricalArtifact } from '../health/historical-transport.mjs';

const positive = x => Number.isSafeInteger(x) && x > 0;
const sha = x => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const keys = (x, expected) => x && typeof x === 'object' && !Array.isArray(x) &&
  Object.keys(x).sort().join(',') === [...expected].sort().join(',');
export const evidenceFilename = (runId, attempt) => {
  if (!positive(runId) || !positive(attempt)) throw Error('Invalid attempt');
  return `collection-evidence-${runId}-${attempt}.json`;
};

export function packEvidence({ context, persistence, upload, corroboration, modeEvidence = null }) {
  if (!context || !persistence) throw Error('Missing producer evidence');
  const identity = { repository: persistence.repository, repositoryId: persistence.repositoryId,
    workflowId: persistence.workflowId, runId: persistence.runId, attempt: persistence.attempt,
    jobName: persistence.jobName, jobId: persistence.jobId, wrote: persistence.wrote,
    revision: persistence.revision, readbackRevision: persistence.readbackRevision,
    persistedAt: persistence.persistedAt, readbackAt: persistence.readbackAt,
    producerRecorded: persistence.producerRecorded, verified: false };
  const transfer = upload && { runId: upload.runId, attempt: upload.attempt,
    artifactId: upload.artifactId, feedDigest: upload.feedDigest,
    archiveDigest: canonicalDigest(upload.archiveDigest), producerRecorded: upload.producerRecorded,
    verified: false };
  const bound = corroboration && { runId: corroboration.runId, attempt: corroboration.attempt,
    artifactId: corroboration.artifactId, feedDigest: corroboration.feedDigest,
    archiveDigest: canonicalDigest(corroboration.archiveDigest), consistent: corroboration.consistent,
    verified: false };
  const mode = modeEvidence && { repository: modeEvidence.repository, repositoryId: modeEvidence.repositoryId,
    workflowId: modeEvidence.workflowId, headSha: modeEvidence.headSha, runId: modeEvidence.runId,
    attempt: modeEvidence.attempt, jobId: modeEvidence.jobId, event: modeEvidence.event, mode: modeEvidence.mode,
    producerRecorded: modeEvidence.producerRecorded, verified: false };
  const evidence = { schemaVersion: 1, purpose: 'prospective-collection',
    repositoryId: context.repositoryId, workflowId: context.workflowId,
    runId: context.runId, attempt: context.attempt, collectionJobId: context.jobId,
    persistence: identity, upload: transfer, corroboration: bound, mode };
  const bytes = JSON.stringify(evidence) + '\n';
  if (Buffer.byteLength(bytes) > 8192 || !validateEvidence(bytes, context).consistent)
    throw Error('Invalid producer evidence');
  return bytes;
}

export function validateEvidence(bytes, context) {
  const unknown = { consistent: false, verified: false };
  if (!context || typeof bytes !== 'string' || Buffer.byteLength(bytes) > 8192) return unknown;
  try {
    const e = JSON.parse(bytes);
    if (!keys(e, ['schemaVersion', 'purpose', 'repositoryId', 'workflowId', 'runId', 'attempt',
      'collectionJobId', 'persistence', 'upload', 'corroboration', 'mode']) || e.schemaVersion !== 1 ||
      e.purpose !== 'prospective-collection' || e.repositoryId !== context.repositoryId ||
      e.workflowId !== context.workflowId || e.runId !== context.runId || e.attempt !== context.attempt ||
      e.collectionJobId !== context.jobId || !positive(e.runId) || !positive(e.attempt) ||
       !positive(e.collectionJobId) || !positive(e.repositoryId) || !positive(e.workflowId) ||
       e.mode !== null && (!keys(e.mode, ['repository', 'repositoryId', 'workflowId', 'headSha', 'runId', 'attempt', 'jobId', 'event', 'mode', 'producerRecorded', 'verified']) ||
         e.mode.repository !== 'abinadwan/RepoPulse' || e.mode.repositoryId !== e.repositoryId ||
         e.mode.runId !== e.runId || e.mode.attempt !== e.attempt || e.mode.workflowId !== e.workflowId ||
         e.mode.headSha !== context.headSha || e.mode.jobId !== e.collectionJobId ||
         !sha(e.mode.headSha) ||
         e.mode.event !== 'workflow_dispatch' || !['collect', 'initialize'].includes(e.mode.mode) ||
         e.mode.producerRecorded !== true || e.mode.verified !== false) ||
      !keys(e.persistence, ['repository', 'repositoryId', 'workflowId', 'runId', 'attempt',
        'jobName', 'jobId', 'wrote', 'revision', 'readbackRevision', 'persistedAt',
        'readbackAt', 'producerRecorded', 'verified']) ||
      !checkCollectionPersistence(e.persistence, { repository: 'abinadwan/RepoPulse',
        repositoryId: e.repositoryId, workflowId: e.workflowId, runId: e.runId,
        attempt: e.attempt, jobName: 'collect', jobId: e.collectionJobId }).consistent ||
      context.revision != null && e.persistence.revision !== context.revision ||
      !sha(e.persistence.revision)) return unknown;
    const upload = e.upload;
    if (upload !== null && (!keys(upload, ['runId', 'attempt', 'artifactId', 'feedDigest',
      'archiveDigest', 'producerRecorded', 'verified']) || upload.runId !== e.runId ||
      upload.attempt !== e.attempt || !positive(upload.artifactId) ||
      context.feedArtifactId != null && upload.artifactId !== context.feedArtifactId ||
      !digest(upload.feedDigest) || context.feedDigest != null && upload.feedDigest !== context.feedDigest ||
      canonicalDigest(upload.archiveDigest) !== upload.archiveDigest ||
      upload.producerRecorded !== true || upload.verified !== false)) return unknown;
    const link = e.corroboration;
    if (link !== null && (!upload || !keys(link, ['runId', 'attempt', 'artifactId',
      'feedDigest', 'archiveDigest', 'consistent', 'verified']) || link.runId !== upload.runId ||
      link.attempt !== upload.attempt || link.artifactId !== upload.artifactId ||
      link.feedDigest !== upload.feedDigest || link.archiveDigest !== upload.archiveDigest ||
      link.consistent !== true || link.verified !== false)) return unknown;
    if (JSON.stringify(e) + '\n' !== bytes) return unknown;
    return { consistent: true, verified: false };
  } catch { return unknown; }
}

export async function verifyEvidenceHandoff({ bytes, context, artifactId, artifactDigest, metadata }) {
  const unknown = { accepted: false, verified: false };
  if (!context || !positive(context.runId) || !positive(context.attempt) ||
      typeof bytes !== 'string' || !positive(artifactId) ||
      canonicalDigest(artifactDigest) === null || metadata?.id !== artifactId ||
      metadata.name !== evidenceFilename(context.runId, context.attempt) ||
      metadata.workflow_run?.id !== context.runId || metadata.expired !== false ||
      canonicalDigest(metadata.digest) !== canonicalDigest(artifactDigest) ||
      createHash('sha256').update(bytes).digest('hex') !== canonicalDigest(artifactDigest).slice(7) ||
      !validateEvidence(bytes, context).consistent) return unknown;
  return { accepted: true, verified: false };
}

export async function executeEvidenceHandoff({ env = process.env, stage = process.argv[2],
  transport = fetch, now = Date.now, diagnostic = message => console.error(message) } = {}) {
  let checkpoint = 'scope';
  try {
    if (env.GITHUB_REPOSITORY !== 'abinadwan/RepoPulse' ||
        env.GITHUB_REF !== 'refs/heads/main' || !['pack', 'inspect', 'publish-check'].includes(stage)) throw Error('Scope');
    checkpoint = 'context';
    const context = { repositoryId: Number(env.GITHUB_REPOSITORY_ID), workflowId: Number(env.WORKFLOW_ID),
      runId: Number(env.GITHUB_RUN_ID), attempt: Number(env.GITHUB_RUN_ATTEMPT),
      jobId: Number(env.COLLECTION_JOB_ID), revision: env.STATE_REVISION,
      feedDigest: env.FEED_DIGEST, feedArtifactId: Number(env.FEED_ARTIFACT_ID), headSha: env.GITHUB_SHA };
    if (stage === 'pack') {
      checkpoint = 'pack';
      const read = async file => {
        try { return JSON.parse(await readFile(join(env.RUNNER_TEMP, file), 'utf8')); }
        catch { return null; }
      };
      const persistence = await read('collection-persistence.json');
      const upload = await read('feed-upload-linkage.json');
       const corroboration = await read('feed-artifact-corroboration.json');
       const modeEvidence = env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? {
         repository: env.GITHUB_REPOSITORY, repositoryId: Number(env.GITHUB_REPOSITORY_ID),
         runId: context.runId, attempt: context.attempt, workflowId: context.workflowId,
         headSha: env.GITHUB_SHA, jobId: context.jobId,
         event: env.GITHUB_EVENT_NAME, mode: env.MODE, producerRecorded: true } : null;
       const bytes = packEvidence({ context, persistence, upload, corroboration, modeEvidence });
      await writeFile(join(env.RUNNER_TEMP, evidenceFilename(context.runId, context.attempt)), bytes,
        { flag: 'wx', mode: 0o600 });
    } else if (stage === 'inspect') {
      checkpoint = 'handoff';
      const artifactId = Number(env.EVIDENCE_ARTIFACT_ID);
      if (!positive(artifactId) || typeof env.GITHUB_TOKEN !== 'string' || !env.GITHUB_TOKEN)
        throw Error('Missing authenticated evidence identity');
      const response = await transport(`https://api.github.com/repos/abinadwan/RepoPulse/actions/artifacts/${artifactId}`,
        { redirect: 'error', signal: AbortSignal.timeout(10000), headers: {
          authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json',
          'x-github-api-version': '2026-03-10' } });
      if (response.status !== 200 || response.redirected) throw Error('Evidence metadata unavailable');
      let size = 0; const chunks = [];
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > 16384) throw Error('Evidence metadata oversized');
        chunks.push(chunk);
      }
      const metadata = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const bytes = await readFile(join(env.RUNNER_TEMP, 'evidence-input',
        evidenceFilename(context.runId, context.attempt)), 'utf8');
      const result = await verifyEvidenceHandoff({ bytes, context, artifactId,
        artifactDigest: env.EVIDENCE_DIGEST, metadata });
      if (!result.accepted) throw Error('Evidence handoff unavailable');
    } else {
      checkpoint = 'evidence';
      const contextForCheck = { ...context, collectionJobId: context.jobId, headSha: env.GITHUB_SHA };
      const evidenceArtifactId = Number(env.EVIDENCE_ARTIFACT_ID);
      if (!positive(evidenceArtifactId)) throw Error('Evidence artifact identity unavailable');
      const bytes = await readFile(join(env.RUNNER_TEMP, 'evidence-input',
        evidenceFilename(context.runId, context.attempt)), 'utf8');
      if (!validateEvidence(bytes, context).consistent) throw Error('Evidence unavailable');
      const evidence = JSON.parse(bytes);
      const manualModes = evidence.mode ? new Map([[`${evidence.mode.runId}:${evidence.mode.attempt}`, {
        verified: true, mode: evidence.mode.mode, runId: evidence.mode.runId,
        attempt: evidence.mode.attempt, workflowId: evidence.mode.workflowId, headSha: evidence.mode.headSha
      }]]) : new Map();
      const base = 'https://api.github.com/repos/abinadwan/RepoPulse';
      const get = async suffix => {
        const response = await transport(base + suffix, { redirect: 'error', signal: AbortSignal.timeout(10000),
          headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json',
            'x-github-api-version': '2026-03-10' } });
        if (response.status !== 200 || response.redirected) throw Error('Actions metadata unavailable');
        let size = 0; const chunks = [];
        for await (const chunk of response.body) {
          size += chunk.byteLength;
          if (size > 262144) throw Error('Actions metadata oversized');
          chunks.push(chunk);
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
      };
      checkpoint = 'metadata';
      const [repository, run, workflow, jobsPage, artifactsPage, evidenceArtifact] = await Promise.all([
        get(''), get(`/actions/runs/${context.runId}/attempts/${context.attempt}`),
        get(`/actions/workflows/${context.workflowId}`),
        get(`/actions/runs/${context.runId}/attempts/${context.attempt}/jobs?per_page=100&page=1`),
        get(`/actions/runs/${context.runId}/artifacts?per_page=100&page=1`),
        get(`/actions/artifacts/${evidenceArtifactId}`)
      ]);
      if (jobsPage.total_count !== jobsPage.jobs?.length || jobsPage.total_count > 100 ||
          artifactsPage.total_count !== artifactsPage.artifacts?.length || artifactsPage.total_count > 100)
        throw Error('Ambiguous metadata inventory');
      checkpoint = 'deployment';
      const getDeployments = () => get('/deployments?environment=github-pages&per_page=100&page=1');
      const resolved = await resolveDeploymentIdentity({ context: contextForCheck,
        jobs: jobsPage.jobs, getDeployments, get });
      const deployments = resolved.deployments;
      contextForCheck.deploymentId = resolved.deploymentId;
      const statuses = resolved.statuses;
      checkpoint = 'handoff';
      const handoff = await verifyEvidenceHandoff({ bytes, context, artifactId: evidenceArtifactId,
        artifactDigest: env.EVIDENCE_DIGEST, metadata: evidenceArtifact });
      if (!handoff.accepted) throw Error('Evidence handoff unavailable');
      checkpoint = 'inventory';
      const inventoryStartedAt = new Date(now()).toISOString();
      const inventory = await acquireOperationalInventory({
        workflowId: context.workflowId, evaluationAt: new Date(now()).toISOString(), token: env.GITHUB_TOKEN,
        transport: async (route, options) => {
          const response = await transport(`https://api.github.com${route}`, { redirect: 'error', signal: options.signal,
            headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json',
              'x-github-api-version': '2026-03-10' } });
          if (response.status !== 200 || response.redirected) return { status: response.status };
          let size = 0; const chunks = [];
          for await (const chunk of response.body) {
            size += chunk.byteLength;
            if (size > 1048576) return { status: 413 };
            chunks.push(chunk);
          }
          return { status: 200, body: Buffer.concat(chunks).toString('utf8') };
        }
      });
      inventory.asOfVerified = false;
      const inventoryEndedAt = new Date(now()).toISOString();
      const historySignal = AbortSignal.timeout(10000);
      const readHistory = route => readHistoricalArtifact(route, env.GITHUB_TOKEN, historySignal, transport);
      // A failed optional history read cannot attest to historical eligibility.
      const artifacts = await listHistoricalArtifacts(readHistory).catch(() => null);
      const [prior, olderModes] = await Promise.all([
        acquireHistoricalHealth({ currentRunId: context.runId, now, transport: readHistory, artifacts }),
        acquireHistoricalModes({ currentRunId: context.runId, inventory, artifacts, transport: readHistory })
      ]);
      for (const [key, mode] of olderModes) manualModes.set(key, mode);
      const collectionProofs = new Map(), publicationProofs = new Map();
      let lastVerifiedCollectionAt = null;
      const priorFacts = matchHistoricalFacts(prior, inventory);
      if (priorFacts) {
        const { collection, publication } = priorFacts;
        const { runId, attempt, headSha, workflowId } = prior.context;
        const key = `${runId}:${attempt}`;
        if (collection) {
          collectionProofs.set(key, { verified: true, revisionMatches: true, readback: true,
            wrote: collection.wrote, persistedAt: collection.persistedAt, readbackAt: collection.readbackAt });
          lastVerifiedCollectionAt = { key, verified: true, completedAt: collection.completedAt };
          if (collection.manualMode && !manualModes.has(key)) manualModes.set(key, { verified: true, runId, attempt, headSha,
            workflowId, mode: collection.manualMode });
        }
        if (collection && publication) {
          const digest = publication.feedDigest;
          publicationProofs.set(key, { verified: true, generated: digest, uploaded: digest, deployed: digest,
            served: digest, deploymentSucceeded: true, revisionMatches: true,
            deploymentIdMatches: true, servedVerified: true });
        }
      }
      checkpoint = 'served-feed';
      const verdict = await verifyPostDeployment({ context: contextForCheck, evidence,
        metadata: { repository, run, workflow, jobs: jobsPage.jobs,
          artifacts: artifactsPage.artifacts, deployments, statuses }, transport, now });
      checkpoint = 'health';
      const evaluationAt = new Date(now()).toISOString();
      const internal = calculateOperationalHealth({ context: contextForCheck, evidence,
        metadata: { repository, run, workflow, jobs: jobsPage.jobs, artifacts: artifactsPage.artifacts },
        publication: verdict, handoff, inventory,
        observationStartedAt: inventoryStartedAt, observationEndedAt: inventoryEndedAt, manualModes,
        collectionProofs, publicationProofs, lastVerifiedCollectionAt,
        evaluationAt });
      const persistence = evidence.persistence;
      const provenance = verdict.provenance;
      const deployCompletedAt = normalizeApiTimestamp(jobsPage.jobs.find(job => job.id === provenance?.deploymentJobId)?.completed_at);
      const facts = {
        collection: internal.facts.collectionVerified ? { jobId: context.jobId, revision: persistence.revision,
          wrote: persistence.wrote, persistedAt: persistence.persistedAt, readbackAt: persistence.readbackAt,
          completedAt: internal.facts.collectionCompletedAt, manualMode: evidence.mode?.mode ?? null } : null,
        publication: internal.facts.publicationVerified && deployCompletedAt !== null ? {
          jobId: provenance.deploymentJobId, deploymentId: provenance.deploymentId, artifactId: provenance.artifactId,
          collectionJobId: provenance.collectionJobId, feedDigest: provenance.feedDigest, completedAt: deployCompletedAt,
          servedAt: provenance.servedAt, source: provenance.source } : null
      };
      const envelope = { schemaVersion: 2, purpose: 'verified-operational-health', facts,
         context: { repository: 'abinadwan/RepoPulse', repositoryId: contextForCheck.repositoryId,
           workflowId: contextForCheck.workflowId, runId: contextForCheck.runId, attempt: contextForCheck.attempt,
           headSha: contextForCheck.headSha },
         observation: { startedAt: inventoryStartedAt, endedAt: inventoryEndedAt }, health: internal.health };
      checkpoint = 'write-health';
      await writeFile(join(env.RUNNER_TEMP, 'internal-health.json'),
         JSON.stringify(envelope) + '\n', { flag: 'wx', mode: 0o600 });
      checkpoint = 'write-publication';
      if (verdict.servedDigestVerified) await writeFile(join(env.RUNNER_TEMP, 'prospective-publication.json'),
        JSON.stringify(verdict) + '\n', { flag: 'wx', mode: 0o600 });
      return { ok: true, internal, verdict, inventory };
    }
    return { ok: true };
  } catch (error) {
    // Report only fixed labels, even when a dependency throws an arbitrary error.
    const code = checkpoint === 'inventory' && error instanceof OperationalInventoryError &&
      ['run_identity', 'attempt_gap', 'job_identity', 'inventory_unreconciled', 'authentication',
        'upstream', 'transport', 'deadline', 'workflow_definition', 'search_limit'].includes(error.code) ? error.code : 'stage_failed';
    diagnostic(`Evidence handoff failed: ${checkpoint} (${code})`);
    return { ok: false, stage: checkpoint, code };
  }
}

if (import.meta.main) {
  const result = await executeEvidenceHandoff();
  if (!result.ok) process.exitCode = 1;
}
