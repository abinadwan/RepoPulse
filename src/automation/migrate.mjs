import { lstat, readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { emptyHistory, maxHistoryBytes, validateHistory } from '../history/history.mjs';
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

function verify(source, pins, history) {
  validateHistory(history);
  check(history.datasetKind === 'private' && Object.keys(history.repositories).length === pins.length);
  for (const pin of pins) {
    const before = source.repositories[pin], after = history.repositories[pin];
    for (const name of ['views', 'clones']) {
      check(isDeepStrictEqual(totals(before.series[name]), totals(after.series[name])));
    }
    // Preserve every normalized record, including gaps, partial rows and reset evidence.
    check(isDeepStrictEqual(before, after));
  }
}

export async function runMigration({ args, env, output, report, read = readSnapshot, storageFactory }) {
  let stage = 'arguments';
  try {
    const [snapshot, approval, flag] = args;
    check(args.length === 2 || (args.length === 3 && flag === '--apply'));
    check([snapshot, approval].every(path => path && !path.startsWith('-')));
    stage = 'history';
    const source = validateHistory(await readJson(read, snapshot, maxHistoryBytes));
    check(source.datasetKind === 'private');
    stage = 'approval';
    const targets = parseTargets(await readJson(read, approval, 64 * 1024));
    const pins = targets.filter(target => target.enabled).map(target => target.pin);
    check(pins.length && pins.every(pin => Object.hasOwn(source.repositories, pin)));

    // The stable ID follows renames. publishFrom governs public projection, never private retention.
    stage = 'validation';
    const selected = emptyHistory('private');
    for (const pin of pins) selected.repositories[pin] = source.repositories[pin];
    const history = JSON.parse(JSON.stringify(selected));
    verify(source, pins, history);
    if (!flag) {
      output(JSON.stringify({ status: 'dry_run', validation: 'passed', totals: 'matched' }));
      return 0;
    }

    stage = 'load';
    checkDestination(targets, env.GITHUB_REPOSITORY, env.GITHUB_REPOSITORY_ID);
    const { stateStore } = await import('./state.mjs');
    const store = (storageFactory ?? stateStore)({ repository: env.GITHUB_REPOSITORY, repositoryId: env.GITHUB_REPOSITORY_ID,
      token: env.GITHUB_TOKEN, key: env.REPOPULSE_HISTORY_KEY });
    const current = await store.load({ allowMissing: true });
    if (current !== null) {
      // Only an exact replay proves the import. Even normal later collection
      // changes must fail closed, without merging or replacing existing state.
      stage = 'existing';
      verify(source, pins, current.history);
      output(JSON.stringify({ status: 'already_imported', verification: 'passed' }));
      return 0;
    }

    stage = 'save';
    const revision = await store.save(history, null);
    stage = 'verify';
    const stored = await store.load();
    check(typeof revision === 'string' && /^[0-9a-f]{40}$/.test(revision) && stored.revision === revision);
    verify(source, pins, stored.history);
    output(JSON.stringify({ status: 'imported', verification: 'passed' }));
    return 0;
  } catch {
    report(JSON.stringify({ status: 'failed', stage }));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await runMigration({ args: process.argv.slice(2), env: process.env, output: console.log, report: console.error });
}
