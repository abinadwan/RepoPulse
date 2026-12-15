import { pathToFileURL } from 'node:url';
import { ApiError, repositorySlug, validToken } from '../github/client.mjs';
import { liveFeedBytes } from './export-live-feed.mjs';

const producerWorkflow = 'private-collection.yml';
const apiOrigin = 'https://api.github.com';
const digits = text => typeof text === 'string' && /^[1-9]\d{0,15}$/.test(text) && Number.isSafeInteger(Number(text));
const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const allowedEvent = event => event === 'schedule' || event === 'workflow_dispatch';
const bad = label => { throw new Error(label); };

export const publicationMaxAge = 48 * 60 * 60 * 1000;

export async function githubRead(path, token, transport = fetch) {
  const anonymous = token === null && typeof path === 'string' && /^\/repos\/[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(path);
  if ((!anonymous && !validToken(token)) || typeof path !== 'string' || !path.startsWith('/repos/')) bad('Invalid API request');
  const url = new URL(path, apiOrigin);
  if (url.origin !== apiOrigin) bad('Invalid API origin');
  const response = await transport(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    headers: { ...(anonymous ? {} : { Authorization: 'Bearer ' + token }), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' }
  });
  if (!response.ok) {
    const status = response.status;
    await response.body?.cancel().catch(() => {});
    const failure = new ApiError('Publication metadata HTTP ' + status, status);
    failure.quotaExhausted = response.headers.get('x-ratelimit-remaining') === '0';
    throw failure;
  }
  if (!response.body) bad('Publication metadata unavailable');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 1024 * 1024) bad('Publication metadata too large');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

export async function verifyDelivery(request, { read, sleep, now = Date.now, attempts = 20 }) {
  const { source, repositoryId, runId, attempt, artifactId, digest } = request;
  const repoPath = '/repos/' + repositorySlug(source);
  if (![repositoryId, runId, attempt, artifactId].every(digits) || !sha256(digest)) bad('Invalid dispatch fields');
  const repo = await read(repoPath);
  if (String(repo?.id) !== repositoryId || repo.private !== true || repo.visibility !== 'private' ||
      repo.default_branch !== 'main' || repo.archived !== false || repositorySlug(repo.full_name) !== repositorySlug(source)) {
    bad('Unverified source repository');
  }
  const workflow = await read(repoPath + '/actions/workflows/' + producerWorkflow);
  if (!Number.isSafeInteger(workflow?.id) || workflow.path !== '.github/workflows/' + producerWorkflow || workflow.state !== 'active') {
    bad('Unverified producer workflow');
  }

  let run;
  for (let poll = 0; poll < attempts; poll++) {
    run = await read(repoPath + '/actions/runs/' + runId);
    if (String(run?.id) !== runId || run.workflow_id !== workflow.id || run.head_branch !== 'main' ||
        String(run.head_repository?.id) !== repositoryId || String(run.repository?.id) !== repositoryId ||
        String(run.run_attempt) !== attempt || !allowedEvent(run.event) || !/^[a-f0-9]{40}$/.test(run.head_sha)) {
      bad('Unverified producer run');
    }
    if (run.status === 'completed') break;
    if (poll + 1 < attempts) await sleep(5_000);
  }
  if (run?.status !== 'completed' || run.conclusion !== 'success') bad('Collection or export did not succeed');
  const started = Date.parse(run.run_started_at);
  const age = now() - started;
  if (!Number.isFinite(age) || age < -60_000 || age > publicationMaxAge) bad('Producer run is outside the freshness window');
  const latest = await read(repoPath + '/actions/workflows/' + workflow.id + '/runs?branch=main&status=success&per_page=1');
  const first = latest?.workflow_runs?.[0];
  if (String(first?.id) !== runId || String(first.run_attempt) !== attempt) bad('Stale or superseded producer run');

  const artifact = await read(repoPath + '/actions/artifacts/' + artifactId);
  const artifactTime = Date.parse(artifact?.created_at);
  if (String(artifact?.id) !== artifactId || artifact.name !== 'feed.json' || artifact.expired !== false ||
      !Number.isSafeInteger(artifact.size_in_bytes) || artifact.size_in_bytes < 1 || artifact.size_in_bytes > liveFeedBytes ||
      !Number.isFinite(artifactTime) || artifactTime < started || artifactTime > now() + 60_000 ||
      artifact.digest !== 'sha256:' + digest || String(artifact.workflow_run?.id) !== runId ||
      String(artifact.workflow_run.repository_id) !== repositoryId || String(artifact.workflow_run.head_repository_id) !== repositoryId ||
      artifact.workflow_run.head_branch !== 'main' || artifact.workflow_run.head_sha !== run.head_sha) bad('Unverified producer artifact');
}

export async function dispatchFeed({ token, runId, attempt, artifactId, digest }, transport = fetch) {
  if (!validToken(token)) bad('Invalid dispatch credential');
  if (![runId, attempt, artifactId].every(digits) || !sha256(digest)) bad('Invalid dispatch configuration');
  let response;
  try {
    response = await transport(apiOrigin + '/repos/abinadwan/RepoPulse/actions/workflows/live-pages.yml/dispatches', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs: { run_id: runId, run_attempt: attempt, artifact_id: artifactId, feed_sha256: digest } })
    });
  } catch { bad('Dispatch transport failed'); }
  if (!response.ok) bad('Dispatch HTTP ' + response.status);
  await response.body?.cancel();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = process.env;
    if (process.argv[2] === 'verify') {
      await verifyDelivery({
        source: env.FEED_SOURCE, repositoryId: env.FEED_SOURCE_ID, runId: env.RUN_ID,
        attempt: env.RUN_ATTEMPT, artifactId: env.ARTIFACT_ID, digest: env.FEED_SHA256
      }, { read: path => githubRead(path, env.FEED_READ_TOKEN), sleep: ms => new Promise(resolve => setTimeout(resolve, ms)) });
    } else if (process.argv[2] === 'dispatch' && env.REPOPULSE_PUBLIC_EXPORT_ENABLED === 'true') {
      // The unarchived artifact digest must agree with the locally validated feed bytes.
      if (env.UPLOADED_SHA256 !== env.FEED_SHA256) bad('Upload digest mismatch');
      await dispatchFeed({ token: env.FEED_DISPATCH_TOKEN, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
        artifactId: env.ARTIFACT_ID, digest: env.FEED_SHA256 });
    } else bad('Unexpected publication operation');
  } catch (error) {
    const safe = /^(?:Dispatch HTTP [1-5]\d\d|Dispatch transport failed|Invalid dispatch (?:credential|configuration)|Upload digest mismatch)$/;
    console.error(process.argv[2] === 'dispatch' && safe.test(error?.message) ? error.message : 'Live delivery refused.');
    process.exitCode = 1;
  }
}
