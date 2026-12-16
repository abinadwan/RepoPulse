import test from 'node:test';
import assert from 'node:assert/strict';
import { runMigration } from '../src/automation/migrate.mjs';
import { exportLiveFeed } from '../src/automation/export-live-feed.mjs';
import { emptyHistory, mergeCollection } from '../src/history/history.mjs';

const day = '2026-01-03', observedAt = `${day}T01:00:00.000Z`;
const row = (value, state = 'available') => ({ observedAt, state, value });
const approval = { schemaVersion: 1, repositories: [
  { owner: 'example', repo: 'renamed', expectedId: '42', enabled: true, publishFrom: '2026-02-01' },
  { owner: 'example', repo: 'disabled', expectedId: '43', enabled: false, publishFrom: '2026-01-01' },
] };
const repository = {
  identity: { id: '42', nodeId: 'fixture', slug: 'example/original', private: false, lastSeenAt: observedAt },
  series: {
    metrics: { [day]: row({ stars: 23781, forks: 0, subscribers: 1 }) },
    views: { '2026-01-01': row({ count: 0, uniques: 0 }), [day]: row({ count: 3, uniques: 1 }, 'partial') },
    clones: { '2026-01-01': row(null, 'unavailable'), '2026-01-02': row({ count: 1, uniques: 1 }) },
    referrers: { [day]: row({ windowDays: 14, items: [{ label: 'fixture.example', count: 2, uniques: 1 }] }) },
    paths: { [day]: row({ windowDays: 14, items: [] }) },
    releases: { [day]: row({ releases: [{ id: '7', nodeId: 'release', name: null, tag: 'v1', prerelease: false,
      publishedAt: observedAt, assets: [{ id: '8', nodeId: 'asset', name: 'fixture.zip', downloads: 2 }] }] }) },
  },
  health: { metadata: { attemptedAt: observedAt, lastSuccessAt: observedAt, outcome: 'available', error: null } },
  lastAssetSamples: { 8: { observedAt, downloads: 2 } }, assetDiscontinuities: {}, assetEvidence: { 8: [{ observedAt, downloads: 2 }] },
};
const selected = { ...emptyHistory('private'), repositories: { 42: repository } };
const source = { ...selected, repositories: { ...selected.repositories,
  43: { ...repository, identity: { ...repository.identity, id: '43', slug: 'example/disabled' } },
  44: { ...repository, identity: { ...repository.identity, id: '44', slug: 'example/omitted' } },
} };
const files = ['snapshot', 'approval'], apply = [...files, '--apply'];
const env = { GITHUB_REPOSITORY: 'example/dashboard', GITHUB_REPOSITORY_ID: '77', GITHUB_TOKEN: 'synthetic-token', REPOPULSE_HISTORY_KEY: 'synthetic-key' };
const revision = 'a'.repeat(40);
const encode = value => Buffer.isBuffer(value) ? value : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value, null, 2));

async function run({ args = apply, history = source, config = approval, existing = null, readback, fail } = {}) {
  const calls = [], messages = [];
  const record = text => messages.push(JSON.parse(text));
  let current = existing;
  const code = await runMigration({ args, env: args.includes('--apply') ? env : undefined, output: record, report: record,
    read: async file => encode(file === files[0] ? history : config),
    storageFactory(options) {
      calls.push(options);
      return {
        async load(options) {
          calls.push(['load', options]);
          if (fail === 'load') throw Error('fixture.example');
          return current;
        },
        async save(history, base) {
          calls.push(['save', history, base]);
          if (fail === 'save') throw Error('synthetic-token');
          current = readback === undefined ? { history: structuredClone(history), revision } : readback;
          return revision;
        },
      };
    },
  });
  assert.equal(messages.length, 1);
  return { code, calls, message: messages[0] };
}

test('dry run validates private approval offline without credentials, labels or values in its report', async () => {
  assert.deepEqual(await run({ args: files }), { code: 0, calls: [], message: { status: 'dry_run', validation: 'passed', totals: 'matched' } });
});

test('apply creates once, preserving all six private series, explicit zero, gaps, evidence and pre-cutoff rows by pin', async () => {
  const { code, calls, message } = await run();
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    { repository: env.GITHUB_REPOSITORY, repositoryId: env.GITHUB_REPOSITORY_ID, token: env.GITHUB_TOKEN, key: env.REPOPULSE_HISTORY_KEY },
    ['load', { allowMissing: true }], ['save', selected, null], ['load', undefined],
  ]);
  assert.deepEqual(message, { status: 'imported', verification: 'passed' });
});

test('imported history stays encrypted before approval, with inclusive publication and no future labels', async () => {
  const {calls}=await run();
  const imported=calls[2][1];
  const options={updatedAt:observedAt,resolve:async()=>({id:42,full_name:'example/renamed',private:false,visibility:'public'})};
  assert.deepEqual(JSON.parse(await exportLiveFeed(imported,approval,options)).repositories,[]);
  const approved=structuredClone(approval);
  approved.repositories[0].publishFrom='2026-01-02';
  const json=await exportLiveFeed(imported,approved,options);
  assert.doesNotMatch(json,/2026-01-01|fixture|original|disabled|omitted/);
  const [repo]=JSON.parse(json).repositories;
  assert.deepEqual(repo.daily.map(d=>[d.date,d.viewsState,d.clones]),[['2026-01-02','missing',1],[day,'partial',null]]);
  approved.repositories[0].owner='example';
  approved.repositories[0].repo='dashboard';
  const rejected=await run({config:approved});
  assert.equal(rejected.code,1);
  assert.deepEqual(rejected.calls,[]);
});

test('rejects invalid arguments, disabled-only selection, unknown enabled pins, ambiguous approvals and malformed dates before storage', async () => {
  for (const args of [[], ['snapshot'], [...files, '--other'], [...apply, '--apply'], ['--apply', ...files]]) {
    assert.deepEqual(await run({ args }), { code: 1, calls: [], message: { status: 'failed', stage: 'arguments' } });
  }
  const [enabled, disabled] = approval.repositories;
  for (const repositories of [[disabled], [enabled, { ...disabled, enabled: true, expectedId: '99' }], [enabled, enabled],
    [{ ...enabled, expectedId: 42 }], [{ ...enabled, publishFrom: undefined }], [{ ...enabled, publishFrom: '2026-02-29' }],
    [enabled, { ...disabled, publishFrom: '2026-1-1' }]]) {
    assert.deepEqual(await run({ config: { ...approval, repositories } }), { code: 1, calls: [], message: { status: 'failed', stage: 'approval' } });
  }
});

test('rejects duplicate JSON keys, including escaped nested names, and redacts parse errors', async () => {
  const history = JSON.stringify(source).replace('"stars":', '"st\\u0061rs":0,"stars":');
  const config = JSON.stringify(approval).replace('"enabled":true', '"enabled":false,"enabled":true');
  for (const options of [{ history }, { config }, { history: '{"fixture.example":' }]) {
    assert.deepEqual(await run(options), { code: 1, calls: [], message: { status: 'failed', stage: options.config ? 'approval' : 'history' } });
  }
});

test('malformed counts cannot round into a measured zero or integer before import', async () => {
  for (const count of ['1e-500', '1.0000000000000001', '-0']) {
    const history = JSON.stringify(source).replace('"count":0', `"count":${count}`);
    assert.deepEqual(await run({ history }), { code: 1, calls: [], message: { status: 'failed', stage: 'history' } });
  }
});

test('rejects invalid UTF-8 inside a field and oversized approval input before storage', async () => {
  const history = encode(source);
  history[history.indexOf('fixture')] = 0xff;
  assert.deepEqual(await run({ history }), { code: 1, calls: [], message: { status: 'failed', stage: 'history' } });
  const config = ' '.repeat(64 * 1024) + JSON.stringify(approval);
  assert.deepEqual(await run({ config }), { code: 1, calls: [], message: { status: 'failed', stage: 'approval' } });
});

test('rejects invalid v1 history, identity drift, null/zero substitution and unsafe finalized traffic totals', async () => {
  for (const mutate of [
    h => { h.datasetKind = 'synthetic'; }, h => { h.schemaVersion = 2; }, h => { h.repositories[42].identity.id = '43'; },
    h => { h.repositories[42].series.clones['2026-01-01'].value = { count: 0, uniques: 0 }; },
    h => { h.repositories[42].series.views['2026-01-01'].value = null; },
    h => { h.repositories[42].series.clones['2025-12-31'] = row({ count: Number.MAX_SAFE_INTEGER, uniques: 1 }); },
  ]) {
    const history = structuredClone(source);
    mutate(history);
    const result = await run({ history });
    assert.equal(result.code, 1);
    assert.deepEqual(result.calls, []);
  }
});

test('reapplying to exactly the selected history is a verified no-op', async () => {
  const result = await run({ existing: { history: structuredClone(selected), revision } });
  assert.equal(result.code, 0);
  assert.equal(result.calls.length, 2);
  assert.deepEqual(result.message, { status: 'already_imported', verification: 'passed' });
});

test('a later observation with changed finalized views is not a verified import', async () => {
  const history = structuredClone(selected);
  const finalized = history.repositories[42].series.views['2026-01-01'];
  finalized.value.count++;
  finalized.observedAt = '2026-01-03T02:00:00.000Z';
  history.repositories[42].identity.lastSeenAt = finalized.observedAt;
  const result = await run({ existing: { history, revision } });
  assert.equal(result.code, 1);
  assert.equal(result.calls.length, 2);
  assert.deepEqual(result.message, { status: 'failed', stage: 'existing' });
});

test('existing state with later collection, additional pins or missing records is never replaced', async () => {
  const later = '2026-01-04T01:00:00.000Z';
  const { lastSeenAt, ...identity } = repository.identity;
  const updated = mergeCollection(selected, { schemaVersion: 1, results: [{ expectedId: '42', identity, operations: {
    views: { attemptedAt: later, observedAt: later, lastSuccessAt: later, outcome: 'available', error: null,
      value: [{ date: day, state: 'available', value: { count: 5, uniques: 2 } }] },
  } }] });
  const conflict = structuredClone(selected);
  conflict.repositories[42].series.views['2026-01-01'].value.count++;
  const sameTotals = structuredClone(selected);
  sameTotals.repositories[42].series.metrics[day].value.stars++;
  for (const history of [updated, source, emptyHistory('private'), conflict, sameTotals, null]) {
    const result = await run({ existing: { history, revision } });
    assert.equal(result.code, 1);
    assert.equal(result.calls.length, 2);
    assert.deepEqual(result.message, { status: 'failed', stage: 'existing' });
  }
});

test('verifies exact revision, selected pins and traffic values after save, never retries or exposes raw errors', async () => {
  const altered = structuredClone(selected);
  altered.repositories[42].series.clones['2026-01-02'].value.count++;
  for (const readback of [null, { history: selected, revision: 'b'.repeat(40) }, { history: source, revision }, { history: altered, revision }]) {
    const result = await run({ readback });
    assert.equal(result.code, 1);
    assert.equal(result.calls.length, 4);
    assert.deepEqual(result.message, { status: 'failed', stage: 'verify' });
  }
  for (const fail of ['load', 'save']) {
    const result = await run({ fail });
    assert.equal(result.code, 1);
    assert.deepEqual(result.message, { status: 'failed', stage: fail });
  }
});
