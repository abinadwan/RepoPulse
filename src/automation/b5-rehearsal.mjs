import { createHash } from 'node:crypto';
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';

const base = 'https://api.github.com/repos/abinadwan/RepoPulse';
const name = (run, attempt) => `b5-synthetic-${run}-${attempt}.json`;
const positive = x => Number.isSafeInteger(x) && x > 0;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export function canonicalDigest(value) {
  if (typeof value !== 'string' || !/^(?:sha256:)?[a-f0-9]{64}$/.test(value)) return null;
  return `sha256:${value.replace(/^sha256:/, '')}`;
}
export const syntheticFilename = name;

export function syntheticPayload(runId, attempt) {
  if (!positive(runId) || !positive(attempt)) throw Error('Invalid rehearsal context');
  return Buffer.from(JSON.stringify({ kind: 'repopulse-b5-synthetic', runId, attempt,
    fixture: 'no-traffic-no-state-no-pages' }) + '\n');
}

// Read a fixed set of API endpoints with the Actions job token; report only
// validated scalar metadata, never raw API responses or credentials.
export async function inspectRehearsal({ repositoryId, runId, attempt, headSha, token, artifactId,
  artifactDigest, producerJobId, payload, event = 'workflow_dispatch', transport = fetch, stage }) {
  if (!positive(repositoryId) || !positive(runId) || !positive(attempt) ||
      !/^[a-f0-9]{40}$/.test(headSha ?? '') || !positive(artifactId) ||
      canonicalDigest(artifactDigest) === null ||
      typeof token !== 'string' || !token || !['observe', 'inspect'].includes(stage) ||
      stage === 'inspect' && (!positive(producerJobId) || !Buffer.isBuffer(payload) ||
        !payload.equals(syntheticPayload(runId, attempt)))) throw Error('Invalid rehearsal input');
  const read = async route => {
    const response = await transport(base + route, { redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json',
        'x-github-api-version': '2026-03-10' } });
    if (response.status !== 200 || response.redirected) throw Error('Metadata unavailable');
    let size = 0; const chunks = [];
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 262144) throw Error('Metadata exceeds bound');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  };
  const repo = await read('');
  const run = await read(`/actions/runs/${runId}/attempts/${attempt}`);
  const workflow = await read(`/actions/workflows/${run.workflow_id}`);
  const jobs = await read(`/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100&page=1`);
  const artifacts = await read(`/actions/runs/${runId}/artifacts?per_page=100&page=1`);
  if (repo.id !== repositoryId || repo.full_name !== 'abinadwan/RepoPulse' ||
      run.id !== runId || run.run_attempt !== attempt || run.repository?.id !== repositoryId ||
      run.head_sha !== headSha || run.event !== event ||
      !['push', 'workflow_dispatch'].includes(run.event) ||
      workflow.id !== run.workflow_id || workflow.path !== '.github/workflows/b5-rehearsal.yml' ||
      jobs.total_count !== jobs.jobs?.length || jobs.total_count > 100 ||
      artifacts.total_count !== artifacts.artifacts?.length || artifacts.total_count > 100) throw Error('Metadata ambiguity');
  const producer = jobs.jobs.filter(j => j.name === 'produce');
  const matching = artifacts.artifacts.filter(a => a.name === name(runId, attempt));
  if (producer.length !== 1 || producer[0].run_id !== runId || producer[0].run_attempt !== attempt ||
      stage === 'inspect' && producer[0].id !== producerJobId ||
      matching.length !== 1 || matching[0].id !== artifactId ||
      canonicalDigest(matching[0].digest) !== canonicalDigest(artifactDigest) ||
      matching[0].workflow_run?.id !== runId ||
      matching[0].workflow_run?.head_sha !== headSha ||
      !Number.isFinite(Date.parse(matching[0].created_at)) ||
      !Number.isFinite(Date.parse(matching[0].expires_at))) throw Error('Linkage mismatch');
  const upload = producer[0].steps?.filter(s => s.name === 'Upload synthetic observation');
  if (upload?.length !== 1 || !Number.isFinite(Date.parse(upload[0].started_at)) ||
      !Number.isFinite(Date.parse(upload[0].completed_at))) throw Error('Upload step unavailable');
  const effectiveRetentionHours = (Date.parse(matching[0].expires_at) -
    Date.parse(matching[0].created_at)) / 3600000;
  if (!Number.isFinite(effectiveRetentionHours) || effectiveRetentionHours <= 0) throw Error('Retention unavailable');
  return { repositoryId, workflowId: workflow.id, runId, attempt,
    producerJobId: producer[0].id, artifactId, archiveDigest: canonicalDigest(artifactDigest),
    artifactCreatedAt: matching[0].created_at, artifactExpiresAt: matching[0].expires_at,
    requestedRetentionDays: 45, observedRetentionHours: effectiveRetentionHours,
    uploadStartedAt: upload[0].started_at, uploadCompletedAt: upload[0].completed_at,
    uploadConclusion: upload[0].conclusion, crossJobTransfer: stage === 'inspect' &&
      payload.equals(syntheticPayload(runId, attempt)),
    syntheticDigest: sha256(syntheticPayload(runId, attempt)),
    evidenceKind: 'synthetic-rehearsal-only' };
}

if (import.meta.main) {
  const env = process.env, [stage] = process.argv.slice(2);
  try {
    if (env.GITHUB_REPOSITORY !== 'abinadwan/RepoPulse' ||
        !['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME) ||
        env.GITHUB_REF !== 'refs/heads/p03-02-operational-adapter' ||
        !['generate', 'observe', 'inspect'].includes(stage)) throw Error('Rehearsal scope refused');
    const runId = Number(env.GITHUB_RUN_ID), attempt = Number(env.GITHUB_RUN_ATTEMPT);
    if (stage === 'generate') await writeFile(join(env.RUNNER_TEMP, name(runId, attempt)),
      syntheticPayload(runId, attempt), { flag: 'wx', mode: 0o600 });
    else {
      const report = await inspectRehearsal({ repositoryId: Number(env.GITHUB_REPOSITORY_ID), runId, attempt,
        headSha: env.GITHUB_SHA, token: env.GITHUB_TOKEN, artifactId: Number(env.ARTIFACT_ID),
        artifactDigest: env.ARTIFACT_DIGEST, producerJobId: Number(env.PRODUCER_JOB_ID),
        event: env.GITHUB_EVENT_NAME,
        payload: stage === 'inspect' ? await readFile(join(env.RUNNER_TEMP, 'rehearsal-input', name(runId, attempt))) : null,
        stage });
      if (stage === 'observe') await appendFile(env.GITHUB_OUTPUT, `job-id=${report.producerJobId}\n`);
      // Only whitelisted scalars; no feed, response body, token or raw API JSON.
      console.log(JSON.stringify(report));
    }
  } catch { console.error('Synthetic rehearsal validation unavailable'); process.exitCode = 1; }
}
