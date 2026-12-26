import { createHash } from 'node:crypto';
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ApiError, createClient, repositorySlug, validToken } from '../github/client.mjs';
import { traffic } from '../github/normalize.mjs';
import { emptyPublic, mergePublic } from './public-history.mjs';
import { stateStore } from './state.mjs';
import { checkDestination, parseJson, parseTargets } from './targets.mjs';
import { exportLiveFeed, matchRepository } from './export-live-feed.mjs';
import { buildLivePages } from './pages.mjs';
import { recordCollectionPersistence, recordStateReadback } from './collection-persistence.mjs';
import { resolveCollectionIdentity } from './attempt-linkage.mjs';
import { projectPublicHealth } from '../health/public-projection.mjs';
import { acquireHistoricalHealth } from '../health/historical-artifacts.mjs';

const requireValid = condition => { if (!condition) throw new Error('RepoPulse validation failed'); };
const hash = value => createHash('sha256').update(value).digest('hex');
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);

class Incomplete extends Error {}

// Never stage a raw response or use the installation writer for traffic.
// Verify public visibility on both sides of each request, then again before persistence.
async function sample(targets, client, now) {
  const incoming = emptyPublic();
  let incomplete = false;
  for (const target of targets) {
    const { slug, pin, publishFrom } = target;
    if (publishFrom > new Date(now()).toISOString().slice(0, 10)) continue;
    const verify = async () => matchRepository(target, await client.get(slug, 'metadata'));
    let label;
    try { label = await verify(); }
    catch (error) {
      if (!(error instanceof ApiError) || ['identity_mismatch', 'invalid_response'].includes(error.kind)) throw error;
      incomplete = true;
      continue;
    }
    if (!label) continue;
    const series = { views: {}, clones: {} };
    for (const metric of Object.keys(series)) {
      try {
        const response = await client.get(slug, metric);
        const observedAt = new Date(now()).toISOString();
        const rows = traffic(metric, response, observedAt.slice(0, 10));
        for (const { date, state, value } of rows) {
          if (date >= publishFrom) series[metric][date] = { state, value, observedAt };
        }
      } catch { incomplete = true; }
      requireValid(await verify() === label);
    }
    incoming.repositories[pin] = { label, series };
  }
  return { incoming, incomplete };
}

export async function run({ mode, config, token, store, repository, repositoryId, collectionIdentity,
  onPersistence, health = null, historicalHealth = null, transport = fetch, now = Date.now }) {
  const targets = parseTargets(config).filter(target => target.enabled);
  requireValid(targets.length && validToken(token));
  await store.checkMain();
  checkDestination(targets, repository, repositoryId, config.selfMonitoring === true);
  if (mode === 'initialize') {
    requireValid(await store.load({ allowMissing: true }) === null);
    const revision = await store.save(emptyPublic(), null);
    requireValid((await store.load()).revision === revision);
    return null;
  }
  requireValid(mode === 'collect');
  const previous = await store.load();
  const client = createClient({ auth: () => token, transport, now });
  const { incoming, incomplete } = await sample(targets, client, now);
  const history = mergePublic(previous.history, incoming);
  for (const target of targets) {
    const added = incoming.repositories[target.pin];
    if (added) requireValid(matchRepository(target, await client.get(target.slug, 'metadata')) === added.label);
  }
  // Keep valid observations from partial runs but never present them as a fresh site.
  const persistence = typeof store.saveObserved === 'function' ?
    collectionIdentity ? await recordCollectionPersistence({ store, identity: collectionIdentity,
      history, previousRevision: previous.revision }) :
      await recordStateReadback({ store, history, previousRevision: previous.revision }) : null;
  const revision = persistence?.revision ?? await store.save(history, previous.revision);
  requireValid(sha(revision));
  if (persistence) await onPersistence?.(persistence);
  if (incomplete) {
    throw new Incomplete('Collection incomplete; state saved; publication withheld');
  }
  const automaticHealth = health ?? historicalHealth?.health ?? {
    latest: { collection: incomplete ? 'failed' : persistence ? 'success' : 'unknown', deployment: 'unknown', pipeline: 'unknown' },
    freshness: { status: persistence && !incomplete ? 'fresh' : 'unknown' },
    lastSuccessfulCollectionAt: persistence && !incomplete ? new Date(now()).toISOString() : null,
    lastSuccessfulDeploymentAt: null,
    rates: { collection: null, deployment: null, pipeline: null }
  };
  const json = await exportLiveFeed(history, config, {
    resolve: client.resolve, updatedAt: new Date(now()).toISOString(),
    health: projectPublicHealth({ health: automaticHealth, asOf: new Date(now()).toISOString() })
  });
  const pins = new Map(targets.map(t => [t.slug, t.pin]));
  const identities = JSON.parse(json).repositories.map(({ label }) => [repositorySlug(label), pins.get(repositorySlug(label))]);
  requireValid(await store.head() === revision);
  await store.checkMain();
  return { json, digest: hash(json), revision, proof: hash(JSON.stringify(identities)), persistence };
}

// Deployment has no target configuration or collection credential.
// Reconstruct the identity proof independently, after any environment approval.
export async function recheck({ input, output, digest, revision, proof, head, repository, token,
  filename = 'feed.json', transport = fetch, now }) {
  requireValid(sha(revision) && sha(head) && typeof token === 'string' && /^[!-~]{1,4096}$/.test(token));
  const slug = repositorySlug(repository);
  async function read(path) {
    const response = await transport(new URL('https://api.github.com/repos/' + path), {
      redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' }
    });
    if (response.status !== 200 || response.redirected) {
      await response.body?.cancel().catch(() => {});
      const failure = new ApiError('Publication metadata unavailable', response.status);
      failure.quotaExhausted = response.headers.get('x-ratelimit-remaining') === '0';
      throw failure;
    }
    let length = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      length += chunk.length;
      requireValid(length <= 1024 * 1024);
      chunks.push(chunk);
    }
    return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks)));
  }
  const identities = [];
  await buildLivePages(output, input, digest, { now, filename, verifyPublic: async label => {
    const route = repositorySlug(label);
    const meta = await read(route);
    identities.push([route, String(meta.id)]);
    return Number.isSafeInteger(meta.id) && meta.private === false && meta.visibility === 'public' &&
      repositorySlug(meta.full_name) === route;
  }, beforeWrite: async () => {
    requireValid(hash(JSON.stringify(identities)) === proof);
    for (const [branch, expected] of [['main', head], ['repopulse-state', revision]]) {
      const ref = await read(`${slug}/git/ref/heads/${branch}`);
      requireValid(ref.ref === `refs/heads/${branch}` && ref.object?.type === 'commit' && ref.object.sha === expected);
    }
  }});
}

async function readHistoricalArtifact(route, token, signal) {
  const download = /^\/repos\/abinadwan\/RepoPulse\/actions\/artifacts\/[1-9]\d*\/zip$/.test(route);
  let response = await fetch(`https://api.github.com${route}`, { redirect: download ? 'manual' : 'error', signal,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2026-03-10' } });
  if (download && response.status === 302 && !response.redirected) {
    const location = URL.parse(response.headers.get('location') ?? '');
    void response.body?.cancel().catch(() => {});
    // Follow the Actions storage redirect explicitly, without API headers or credentials.
    if (location?.protocol !== 'https:' || location.port || location.username || location.password || location.hash ||
        !/^[a-z0-9]+\.blob\.core\.windows\.net$/.test(location.hostname)) return { status: 302 };
    response = await fetch(location, { redirect: 'error', signal });
  }
  if (response.status !== 200 || response.redirected || !response.body) {
    void response.body?.cancel().catch(() => {});
    return { status: response.redirected ? 302 : response.status };
  }
  const limit = download ? 65536 : 1048576;
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) return { status: 413 };
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks, size);
  return download ? { status: 200, body } :
    { status: 200, data: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) };
}

if (import.meta.main) {
  const env = process.env;
  const repository = env.GITHUB_REPOSITORY, token = env.GITHUB_TOKEN;
  const [command] = process.argv.slice(2);
  let stage = 'preflight';
  try {
    requireValid(env.GITHUB_REF === 'refs/heads/main' && process.argv.length === 3);
    if (command === 'recheck') {
      stage = 'pages-recheck';
      await recheck({ token, repository, head: env.GITHUB_SHA, revision: env.STATE_REVISION,
        proof: env.IDENTITY_PROOF, digest: env.FEED_DIGEST, input: join(env.RUNNER_TEMP, 'input'),
        output: join(env.RUNNER_TEMP, 'site'), filename: `feed-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}.json` });
    } else {
      const mode = env.GITHUB_EVENT_NAME === 'schedule' ? 'collect' : env.MODE;
      requireValid(command === 'run' && ['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME));
      requireValid(env.REPOPULSE_TARGETS_JSON && Buffer.byteLength(env.REPOPULSE_TARGETS_JSON) <= 48 * 1024);
      requireValid(token !== env.REPOPULSE_GITHUB_TOKEN);
      const repositoryId = env.GITHUB_REPOSITORY_ID;
      requireValid(sha(env.GITHUB_SHA));
      const store = stateStore({ repository, repositoryId, token, expectedMain: env.GITHUB_SHA });
      stage = 'collection-identity';
      const collectionIdentity = mode === 'collect' ? await resolveCollectionIdentity({
        repository, repositoryId: Number(repositoryId), runId: Number(env.GITHUB_RUN_ID),
        attempt: Number(env.GITHUB_RUN_ATTEMPT), workflowRef: env.GITHUB_WORKFLOW_REF,
        jobName: env.GITHUB_JOB, token }) : null;
      if (collectionIdentity) await appendFile(env.GITHUB_OUTPUT,
        `collection-job-id=${collectionIdentity.jobId}\nworkflow-id=${collectionIdentity.workflowId}\n`);
      stage = 'collect-and-persist';
      let historicalHealth = null;
      if (collectionIdentity) {
        const signal = AbortSignal.timeout(10000);
        historicalHealth = await acquireHistoricalHealth({ currentRunId: collectionIdentity.runId, now: Date.now,
          transport: route => readHistoricalArtifact(route, token, signal) });
      }
      const result = await run({ mode, store, repository, repositoryId, collectionIdentity, historicalHealth,
        onPersistence: evidence => writeFile(join(env.RUNNER_TEMP, 'collection-persistence.json'),
          JSON.stringify(evidence) + '\n', { flag: 'wx', mode: 0o600 }),
        config: parseJson(env.REPOPULSE_TARGETS_JSON), token: env.REPOPULSE_GITHUB_TOKEN });
      if (result) {
        stage = 'feed-output';
        await writeFile(join(env.RUNNER_TEMP, `feed-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}.json`),
          result.json, { flag: 'wx', mode: 0o600 });
        await appendFile(env.GITHUB_OUTPUT, `revision=${result.revision}\ndigest=${result.digest}\nproof=${result.proof}\n`);
      }
    }
  } catch (error) {
    const status = error instanceof ApiError ? error.httpStatus : null;
    const detail = Number.isInteger(status) && status >= 100 && status <= 599
      ? ` (HTTP ${status}${error.quotaExhausted ? '; quota exhausted' : ''})` : '';
    const message = command === 'recheck' ? 'Pages verification refused' : 'Collection or storage refused';
    console.error(error instanceof Incomplete ? error.message : `${message} [${stage}]${detail}`);
    process.exitCode = error instanceof Incomplete ? 2 : 1;
  }
}
