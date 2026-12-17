import { lstat, readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { maxHistoryBytes, validateHistory } from '../history/history.mjs';
import { projectPublic, validatePublic } from './public-history.mjs';
import { checkDestination, parseJson, parseTargets } from './targets.mjs';

function check(ok) {
  if (!ok) throw new Error('Migration check failed');
}

async function readSnapshot(path, limit) {
  const info = await lstat(path);
  check(info.isFile() && info.nlink === 1 && info.size <= limit);
  const bytes = await readFile(path);
  check(bytes.length === info.size);
  return bytes;
}

async function readJson(read, path, limit) {
  const bytes = await read(path, limit);
  check(bytes.length <= limit);
  return parseJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

// Only finalized traffic is additive. No observations is not a measured zero.
function totals(records) {
  let days = 0, count = 0, sumOfDailyUniques = 0;
  for (const row of Object.values(records)) {
    if (row.state !== 'available') continue;
    days++;
    count += row.value.count;
    sumOfDailyUniques += row.value.uniques;
  }
  check(Number.isSafeInteger(count) && Number.isSafeInteger(sumOfDailyUniques));
  return days ? { days, count, sumOfDailyUniques } : null;
}

// Reconstruct the expected series independently of the projection. Exact row
// equality checks absent dates, zeroes, observation timestamps and all states.
function verify(source, approvals, today, history) {
  validatePublic(history);
  check(Object.keys(history.repositories).length === approvals.length);
  for (const { pin, label, publishFrom } of approvals) {
    const before = source.repositories[pin], after = history.repositories[pin];
    check(before.identity.private === false && after.label === label);
    for (const name of ['views', 'clones']) {
      const rows = Object.fromEntries(Object.entries(before.series[name]).filter(([date]) => date >= publishFrom && date <= today));
      check(isDeepStrictEqual(totals(rows), totals(after.series[name])));
      check(isDeepStrictEqual(rows, after.series[name]));
    }
  }
}

async function verifyVisibility(approvals, token, transport) {
  check(typeof token === 'string' && /^[!-~]{1,4096}$/.test(token));
  for (const { pin, slug, label } of approvals) {
    const response = await transport(new URL('https://api.github.com/repos/' + slug), {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' }
    });
    if (response.status !== 200 || response.redirected) {
      await response.body?.cancel();
      throw new Error('Metadata unavailable');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      check(size <= 1024 * 1024);
      chunks.push(chunk);
    }
    const metadata = parseJson(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    check(metadata.id === Number(pin) && metadata.full_name === label && metadata.private === false && metadata.visibility === 'public');
  }
}

export async function runMigration({ args, env, output, report, read = readSnapshot, storageFactory, transport = fetch, now = Date.now }) {
  const success = status => output(JSON.stringify({ status, verification: 'passed', pins: 'matched', dates: 'matched',
    gaps: 'matched', zeros: 'matched', states: 'matched', totals: 'matched' }));
  let stage = 'arguments';
  try {
    const [snapshot, approval, flag] = args;
    check(args.length === 2 || (args.length === 3 && flag === '--apply'));
    check([snapshot, approval].every(path => path && !path.startsWith('-')));
    stage = 'history';
    const source = validateHistory(await readJson(read, snapshot, maxHistoryBytes));
    check(source.datasetKind === 'private');
    stage = 'approval';
    const config = await readJson(read, approval, 64 * 1024);
    const targets = parseTargets(config);
    const today = new Date(now()).toISOString().slice(0, 10);
    const approvals = [];
    for (const [index, { enabled, pin, slug, publishFrom }] of targets.entries()) {
      if (!enabled) continue;
      const record = source.repositories[pin];
      check(record);
      if (record.identity.private !== false || publishFrom > today) continue;
      if (!['views', 'clones'].some(name => Object.keys(record.series[name]).some(date => date >= publishFrom && date <= today))) continue;
      const { owner, repo } = config.repositories[index];
      approvals.push({ pin, slug, publishFrom, label: `${owner}/${repo}` });
    }
    check(approvals.length);
    stage = 'validation';
    const history = projectPublic(source, approvals, today);
    verify(source, approvals, today, history);
    if (!flag) {
      success('dry_run');
      return 0;
    }

    stage = 'load';
    checkDestination(targets, env.GITHUB_REPOSITORY, env.GITHUB_REPOSITORY_ID);
    stage = 'visibility';
    await verifyVisibility(approvals, env.GITHUB_TOKEN, transport);
    stage = 'load';
    const { stateStore } = await import('./state.mjs');
    const store = (storageFactory ?? stateStore)({ repository: env.GITHUB_REPOSITORY, repositoryId: env.GITHUB_REPOSITORY_ID,
      token: env.GITHUB_TOKEN });
    const current = await store.load({ allowMissing: true });
    if (current !== null) {
      // Only an exact replay proves the import. Even normal later collection
      // changes must fail closed, without merging or replacing existing state.
      stage = 'existing';
      verify(source, approvals, today, current.history);
      success('already_imported');
      return 0;
    }

    stage = 'save';
    const revision = await store.save(history, null);
    stage = 'verify';
    const stored = await store.load();
    check(typeof revision === 'string' && /^[0-9a-f]{40}$/.test(revision) && stored.revision === revision);
    verify(source, approvals, today, stored.history);
    success('imported');
    return 0;
  } catch {
    report(JSON.stringify({ status: 'failed', stage }));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await runMigration({ args: process.argv.slice(2), env: process.env, output: console.log, report: console.error });
}
