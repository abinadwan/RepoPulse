import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm, rename, readdir, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectHistory, migrateHistory, readHistory, updateHistory } from '../src/history/store.mjs';

async function root(t) {
  const dir = await mkdtemp(join(tmpdir(), 'repopulse-fixture-'));
  t.after(() => rm(dir, { recursive: true }));
  return realpath(dir);
}
const dataset = kind => ({ schemaVersion: 1, datasetKind: kind, repositories: {} });

test('serializes competing writers and rejects without losing previous data', async t => {
  const dir = await root(t);
  let unlock, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const blocked = new Promise(resolve => { unlock = resolve; });
  const first = updateHistory(dir, 'synthetic', async history => { entered(); await blocked; return history; });
  try {
    await Promise.race([ready, first.then(() => assert.fail('writer completed prematurely'))]);
    await assert.rejects(updateHistory(dir, 'synthetic', () => assert.fail('overlapping writer')), { code: 'EEXIST' });
  } finally { unlock(); await first; }
  assert.deepEqual(await readHistory(dir), dataset('synthetic'));
});

test('a failed replacement retains validated data and its prior copy', async t => {
  const dir = await root(t);
  await updateHistory(dir, 'synthetic', history => history);
  const original = await readFile(join(dir, 'history.json'));
  await mkdir(join(dir, 'history.previous.json'));
  await assert.rejects(updateHistory(dir, 'synthetic', history => history, { rewrite: true }));
  assert.deepEqual(await readFile(join(dir, 'history.json')), original);
  await assert.rejects(updateHistory(dir, 'synthetic', () => { throw new Error('interrupted update'); }), /interrupted update/);
  assert.deepEqual(await readFile(join(dir, 'history.json')), original);
});

test('primary install failure leaves both validated copies and cleans temporary files', async t => {
  const dir = await root(t);
  const previous = JSON.stringify(dataset('synthetic'));
  await writeFile(join(dir, 'history.json'), previous);
  await assert.rejects(updateHistory(dir, 'synthetic', history => history, {
    rewrite: true,
    install: async (source, destination) => {
      if (destination === join(dir, 'history.json')) throw new Error('synthetic primary failure');
      await rename(source, destination);
    },
  }), /synthetic primary failure/);
  assert.equal(await readFile(join(dir, 'history.json'), 'utf8'), previous);
  assert.equal(await readFile(join(dir, 'history.previous.json'), 'utf8'), previous);
  assert.deepEqual((await readdir(dir)).sort(), ['history.json', 'history.previous.json']);
});

test('an unchanged update preserves formatting and recovery bytes', async t => {
  const dir = await root(t);
  const primary = JSON.stringify(dataset('synthetic'), null, 2);
  const recovery = JSON.stringify(dataset('synthetic'));
  await writeFile(join(dir, 'history.json'), primary);
  await writeFile(join(dir, 'history.previous.json'), recovery);
  await updateHistory(dir, 'synthetic', history => history);
  assert.equal(await readFile(join(dir, 'history.json'), 'utf8'), primary);
  assert.equal(await readFile(join(dir, 'history.previous.json'), 'utf8'), recovery);
});

test('explicit v1 migration validates input and retains the exact previous bytes', async t => {
  const dir = await root(t);
  const path = join(dir, 'history.json');
  await writeFile(path, JSON.stringify(dataset('synthetic')));
  assert.deepEqual(await migrateHistory(dir, 'synthetic'), dataset('synthetic'));
  assert.equal(await readFile(join(dir, 'history.previous.json'), 'utf8'), JSON.stringify(dataset('synthetic')));
  await writeFile(path, '{"schemaVersion":2}');
  await assert.rejects(migrateHistory(dir, 'synthetic'));
  assert.equal(await readFile(path, 'utf8'), '{"schemaVersion":2}');
});

test('integrates the real collector with an isolated synthetic transport and persisted history', async t => {
  const dir = await root(t);
  const configuration = { schemaVersion: 1, repositories: [{ owner: 'example', repo: 'project', enabled: true, expectedId: '42' }] };
  const options = { now: () => Date.parse('2026-01-03T01:00:00Z'), auth: () => 'fixture', transport: async url => {
    if (url.pathname === '/repos/example/project') return Response.json({ id: 42, node_id: 'fixture', full_name: 'example/project', private: false, stargazers_count: 4, forks_count: 2, subscribers_count: 1 });
    if (url.pathname.endsWith('/views')) return Response.json({ count: 4, uniques: 2, views: [{ timestamp: '2026-01-02T00:00:00Z', count: 4, uniques: 2 }] });
    if (url.pathname.endsWith('/clones')) return Response.json({ count: 0, uniques: 0, clones: [] });
    return Response.json([]);
  } };
  const history = await collectHistory(dir, configuration, { datasetKind: 'synthetic', collector: options });
  assert.deepEqual(await readHistory(dir), history);
  assert.equal(history.repositories['42'].series.views['2026-01-02'].value.count, 4);
  assert.deepEqual(await collectHistory(dir, configuration, { datasetKind: 'synthetic', collector: options }), history);
});
