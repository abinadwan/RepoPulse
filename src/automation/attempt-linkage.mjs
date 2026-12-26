import { checkCollectionPersistence } from './collection-persistence.mjs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalDigest } from './b5-rehearsal.mjs';

const positive = value => Number.isSafeInteger(value) && value > 0;
const instant = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// Authenticated GitHub metadata only. Bound body and a fixed route set; never
// log the token or raw API response. Missing/ambiguous identity is an error.
export async function resolveCollectionIdentity({ repository, repositoryId, runId, attempt,
  workflowRef, jobName, token, transport = fetch }) {
  if (repository !== 'abinadwan/RepoPulse' || !positive(repositoryId) || !positive(runId) ||
      !positive(attempt) || jobName !== 'collect' ||
      !/^abinadwan\/RepoPulse\/.github\/workflows\/live-pages\.yml@refs\/heads\/main$/.test(workflowRef ?? '') ||
      typeof token !== 'string' || !token) throw Error('Invalid execution context');
  const base = 'https://api.github.com/repos/abinadwan/RepoPulse';
  const read = async suffix => {
    const response = await transport(base + suffix, { redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json',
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
  const metadata = await read('');
  const run = await read(`/actions/runs/${runId}/attempts/${attempt}`);
  const workflow = await read(`/actions/workflows/${run.workflow_id}`);
  const jobs = await read(`/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100&page=1`);
  if (jobs.total_count !== jobs.jobs?.length || jobs.total_count > 100 ||
      jobs.jobs?.filter(x => x.name === 'collect').length !== 1) throw Error('Ambiguous collection job');
  const context = { repository, repositoryId, workflowId: run.workflow_id, runId, attempt,
    jobId: jobs.jobs.find(x => x.name === 'collect')?.id };
  if (!bindCollectionJob({ context, repository: metadata, workflow, run, jobs: jobs.jobs }).consistent)
    throw Error('Collection identity mismatch');
  return { ...context, jobName: 'collect' };
}

export async function resolveFeedArtifact({ identity, upload, token, transport = fetch }) {
  if (!identity || !positive(identity.runId) || !positive(identity.attempt) ||
      !positive(identity.jobId) || !positive(upload?.artifactId) ||
      !hex(upload.feedDigest) || canonicalDigest(upload.archiveDigest) === null ||
      typeof token !== 'string' || !token) return { consistent: false, verified: false };
  const base = `https://api.github.com/repos/abinadwan/RepoPulse/actions/runs/${identity.runId}`;
  const read = async suffix => {
    const response = await transport(base + suffix, { redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json',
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
  try {
    const jobs = await read(`/attempts/${identity.attempt}/jobs?per_page=100&page=1`);
    const artifacts = await read('/artifacts?per_page=100&page=1');
    if (jobs.total_count !== jobs.jobs?.length || jobs.total_count > 100 ||
        artifacts.total_count !== artifacts.artifacts?.length || artifacts.total_count > 100) return { consistent: false, verified: false };
    return bindFeedArtifact({ identity, upload, jobs: jobs.jobs, artifacts: artifacts.artifacts });
  } catch { return { consistent: false, verified: false }; }
}


// Job-list responses are acquired with the job-scoped Actions token. This
// function only checks identity consistency; it does not authenticate its input.
export function bindCollectionJob({ context, repository, workflow, run, jobs, record }) {
  const unknown = { consistent: false, verified: false };
  if (!context || !positive(context.repositoryId) || !positive(context.workflowId) ||
      !positive(context.runId) || !positive(context.attempt) ||
      repository?.id !== context.repositoryId || repository.full_name !== context.repository ||
      workflow?.id !== context.workflowId || workflow.path !== '.github/workflows/live-pages.yml' ||
      run?.id !== context.runId || run.workflow_id !== context.workflowId ||
      run.repository?.id !== context.repositoryId || run.run_attempt !== context.attempt ||
      !Array.isArray(jobs) || !positive(context.jobId)) return unknown;
  const matching = jobs.filter(job => job.name === 'collect');
  if (matching.length !== 1 || matching[0].id !== context.jobId ||
      matching[0].run_id !== context.runId || matching[0].run_attempt !== context.attempt) return unknown;
  const expected = { repository: context.repository, repositoryId: context.repositoryId,
    workflowId: context.workflowId, runId: context.runId, attempt: context.attempt,
    jobName: 'collect', jobId: context.jobId };
  if (record && !checkCollectionPersistence(record, expected).consistent) return unknown;
  return { consistent: true, verified: false, identity: expected };
}

// Upload step outputs are producer observations, not independently verified
// provenance. Require an exact attempt-specific name and temporal step/API
// corroboration; a run ID/head SHA or caller-supplied artifact ID is insufficient.
export function bindFeedArtifact({ identity, upload, jobs, artifacts }) {
  const unknown = { consistent: false, verified: false };
  if (!identity || !positive(identity.runId) || !positive(identity.attempt) ||
      !positive(identity.jobId) || !positive(upload?.artifactId) ||
      !hex(upload.feedDigest) || canonicalDigest(upload.archiveDigest) === null ||
      !Array.isArray(jobs) || !Array.isArray(artifacts)) return unknown;
  const expectedName = `feed-${identity.runId}-${identity.attempt}.json`;
  const job = jobs.find(x => x.id === identity.jobId);
  const matching = artifacts.filter(x => x.name === expectedName);
  const step = job?.steps?.find(x => x.name === 'Transfer only approved traffic within this run');
  const artifact = matching[0];
  const started = instant(step?.started_at), finished = instant(step?.completed_at);
  const created = instant(artifact?.created_at);
  if (jobs.filter(x => x.id === identity.jobId).length !== 1 ||
      job.run_id !== identity.runId || job.run_attempt !== identity.attempt ||
      job.name !== 'collect' || step?.conclusion !== 'success' ||
      matching.length !== 1 || artifact.id !== upload.artifactId ||
      artifact.workflow_run?.id !== identity.runId ||
      canonicalDigest(artifact.digest) !== canonicalDigest(upload.archiveDigest) || artifact.expired !== false ||
      upload.runId !== identity.runId || upload.attempt !== identity.attempt ||
      started === null || finished === null || created === null ||
      started > finished || created < started || created > finished + 60000) return unknown;
  return { consistent: true, verified: false, artifactId: artifact.id,
    feedDigest: upload.feedDigest, archiveDigest: canonicalDigest(artifact.digest) };
}

if (import.meta.main && ['capture', 'corroborate'].includes(process.argv[2])) {
  const env = process.env;
  const upload = { artifactId: Number(env.ARTIFACT_ID), archiveDigest: env.ARCHIVE_DIGEST,
    feedDigest: env.FEED_DIGEST, runId: Number(env.GITHUB_RUN_ID),
    attempt: Number(env.GITHUB_RUN_ATTEMPT) };
  if (!positive(upload.artifactId) || !positive(upload.runId) || !positive(upload.attempt) ||
      !hex(upload.feedDigest) || canonicalDigest(upload.archiveDigest) === null ||
      env.GITHUB_REPOSITORY !== 'abinadwan/RepoPulse') process.exitCode = 1;
  else {
    try {
      if (process.argv[2] === 'capture') await writeFile(join(env.RUNNER_TEMP, 'feed-upload-linkage.json'),
        JSON.stringify({ ...upload, archiveDigest: canonicalDigest(upload.archiveDigest),
          producerRecorded: true, verified: false }) + '\n',
        { flag: 'wx', mode: 0o600 });
      else {
        const identity = await resolveCollectionIdentity({ repository: env.GITHUB_REPOSITORY,
          repositoryId: Number(env.GITHUB_REPOSITORY_ID), runId: upload.runId,
          attempt: upload.attempt, workflowRef: env.GITHUB_WORKFLOW_REF,
          jobName: env.GITHUB_JOB, token: env.GITHUB_TOKEN });
        const link = await resolveFeedArtifact({ identity, upload, token: env.GITHUB_TOKEN });
        if (!link.consistent) throw Error('Artifact linkage unavailable');
        await writeFile(join(env.RUNNER_TEMP, 'feed-artifact-corroboration.json'),
          JSON.stringify({ ...link, runId: upload.runId, attempt: upload.attempt }) + '\n',
          { flag: 'wx', mode: 0o600 });
      }
    } catch { process.exitCode = 1; }
  }
}
