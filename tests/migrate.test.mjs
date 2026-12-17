import test from 'node:test';
import assert from 'node:assert/strict';
import { runMigration } from '../src/automation/migrate.mjs';
import { emptyHistory } from '../src/history/history.mjs';

const day = '2026-01-03', observedAt = `${day}T01:00:00.000Z`;
const row = (value, state = 'available') => ({ observedAt, state, value });
const approval = { schemaVersion: 1, repositories: [
  { owner: 'example', repo: 'renamed', expectedId: '42', enabled: true, publishFrom: '2026-01-01' },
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
const selected = { schemaVersion: 1, datasetKind: 'public-traffic', repositories: {
  42: { label: 'example/renamed', series: { views: repository.series.views, clones: repository.series.clones } },
} };
const source = { ...emptyHistory('private'), repositories: { 42: repository,
  43: { ...repository, identity: { ...repository.identity, id: '43', slug: 'example/disabled' } },
  44: { ...repository, identity: { ...repository.identity, id: '44', slug: 'example/omitted' } },
} };
const files = ['snapshot', 'approval'], apply = [...files, '--apply'];
const env = { GITHUB_REPOSITORY: 'example/dashboard', GITHUB_REPOSITORY_ID: '77', GITHUB_TOKEN: 'synthetic-token' };
const meta = { id: 42, full_name: 'example/renamed', private: false, visibility: 'public' };
const matched = { verification: 'passed', pins: 'matched', dates: 'matched', gaps: 'matched', zeros: 'matched', states: 'matched', totals: 'matched' };
const revision = 'a'.repeat(40);
const encode = value => Buffer.isBuffer(value) ? value : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value, null, 2));

async function run({ args = apply, history = source, config = approval, existing = null, readback, fail, metadata = meta, requests = [], credentials = env } = {}) {
  const calls = [], messages = [];
  const record = text => messages.push(JSON.parse(text));
  let current = existing;
  const code = await runMigration({ args, env: args.includes('--apply') ? credentials : undefined, output: record, report: record,
    now: () => Date.parse(observedAt),
    transport: async (url, options) => {
      requests.push([String(url), options.method, options.headers.Authorization, options.redirect]);
      return metadata instanceof Response ? metadata : Response.json(metadata);
    },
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
  const requests = [];
  assert.deepEqual(await run({ args: files, requests }), { code: 0, calls: [], message: { status: 'dry_run', ...matched } });
  assert.deepEqual(requests, []);
});

test('apply creates once with only public traffic, explicit zero, gaps and states by pin', async () => {
  const requests = [];
  const { code, calls, message } = await run({ requests });
  assert.equal(code, 0);
  assert.deepEqual(requests, [['https://api.github.com/repos/example/renamed', 'GET', 'Bearer synthetic-token', 'error']]);
  assert.deepEqual(calls, [
    { repository: env.GITHUB_REPOSITORY, repositoryId: env.GITHUB_REPOSITORY_ID, token: env.GITHUB_TOKEN },
    ['load', { allowMissing: true }], ['save', selected, null], ['load', undefined],
  ]);
  assert.deepEqual(message, { status: 'imported', ...matched });
});

test('cutoff is inclusive; no prior traffic, private records, future labels or unrelated fields', async () => {
  const approved=structuredClone(approval);
  approved.repositories[0].publishFrom='2026-01-02';
  approved.repositories.push({ ...approved.repositories[0], expectedId: '44', repo: 'omitted', publishFrom: '2026-02-01' });
  const history = structuredClone(source);
  history.repositories[42].series.views['2026-01-04'] = { observedAt: '2026-01-05T01:00:00.000Z', state: 'available', value: { count: 2, uniques: 1 } };
  history.repositories[45] = { ...repository, identity: { ...repository.identity, id: '45', private: true, slug: 'example/secret' } };
  approved.repositories.push({ ...approved.repositories[0], expectedId: '45', repo: 'secret' });
  const requests = [];
  const { calls } = await run({ config: approved, history, requests });
  assert.equal(requests.length, 1);
  const expected = structuredClone(selected);
  delete expected.repositories[42].series.views['2026-01-01'];
  delete expected.repositories[42].series.clones['2026-01-01'];
  assert.deepEqual(calls[2][1], expected);
  approved.repositories[0].owner='example';
  approved.repositories[0].repo='dashboard';
  const rejected=await run({config:approved});
  assert.equal(rejected.code,1);
  assert.deepEqual(rejected.calls,[]);
});

test('no public approved observations means failure without metadata or storage calls', async () => {
  for (const args of [files, apply]) for (const scenario of ['private', 'future', 'empty']) {
    const history = structuredClone(source), config = structuredClone(approval), requests = [];
    if (scenario === 'private') history.repositories[42].identity.private = true;
    if (scenario === 'future') config.repositories[0].publishFrom = '2026-02-01';
    if (scenario === 'empty') history.repositories[42].series.views = history.repositories[42].series.clones = {};
    const result = await run({ args, history, config, requests });
    assert.equal(result.code, 1);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(requests, []);
  }
});

test('recheck identity and visibility on every apply; no fallback, redirect, writes or sensitive output', async () => {
  for (const metadata of [{...meta,id:43}, {...meta,id:'42'}, {...meta,full_name:'example/other'}, {...meta,private:true},
    {...meta,visibility:'internal'}, {...meta,visibility:undefined}, Response.redirect('https://example.invalid'),
    new Response('fixture.example',{status:403}), new Response(JSON.stringify(meta).replace('"id":42', '"id":43,"id":42')),
    new Response(JSON.stringify(meta).replace('"id":42', '"id":42.00000000000000001'))]) {
    const requests = [];
    const result = await run({ metadata, requests, existing: {history:selected,revision} });
    assert.deepEqual(result, { code: 1, calls: [], message: { status:'failed', stage:'visibility' } });
    assert.equal(requests.length, 1);
  }
  const requests = [];
  const result = await run({ credentials: {...env, GITHUB_TOKEN: ''}, requests });
  assert.equal(result.code, 1);
  assert.deepEqual(requests, []);
  assert.deepEqual(result.calls, []);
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
    h => { h.repositories[42].series.clones['2026-01-01'] = row({ count: Number.MAX_SAFE_INTEGER, uniques: 1 }); },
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
  assert.deepEqual(result.message, { status: 'already_imported', ...matched });
});

test('a later observation with changed finalized views is not a verified import', async () => {
  const history = structuredClone(selected);
  const finalized = history.repositories[42].series.views['2026-01-01'];
  finalized.value.count++;
  finalized.observedAt = '2026-01-03T02:00:00.000Z';
  const result = await run({ existing: { history, revision } });
  assert.equal(result.code, 1);
  assert.equal(result.calls.length, 2);
  assert.deepEqual(result.message, { status: 'failed', stage: 'existing' });
});

test('existing state with later collection, additional pins or missing records is never replaced', async () => {
  const updated = structuredClone(selected);
  updated.repositories[42].series.views[day].observedAt = '2026-01-03T02:00:00.000Z';
  const conflict = structuredClone(selected);
  conflict.repositories[42].series.views['2026-01-01'].value.count++;
  const sameTotals = structuredClone(selected);
  delete sameTotals.repositories[42].series.clones['2026-01-01'];
  const extra = structuredClone(selected);
  extra.repositories[43] = { ...extra.repositories[42], label: 'example/extra' };
  for (const history of [updated, source, extra, emptyHistory('private'), conflict, sameTotals, null]) {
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
