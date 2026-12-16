import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { collect } from '../src/github/collector.mjs';
import { emptyHistory, mergeCollection } from '../src/history/history.mjs';
import { assertRetained, stateStore } from '../src/automation/state.mjs';

const options = { repository: 'example/dashboard', repositoryId: '345', token: 'fixture.token', key: randomBytes(32).toString('base64') };
const ref = 'refs/heads/repopulse-state';
const blank = emptyHistory('private');
const digest = (type, bytes) => createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex');

// Model immutable Git objects, independently calculating the SHA of each blob and tree.
function fixture() {
  const blobs = new Map(), trees = new Map(), commits = new Map(), calls = [];
  const db = {
    blobs, trees, commits, calls, head: null,
    metadata: { id: 345, full_name: options.repository, default_branch: 'main', archived: false },
    store: overrides => stateStore({ ...options, transport, ...overrides }),
  };
  const reference = () => ({ ref, object: { type: 'commit', sha: db.head } });
  async function transport(url, init) {
    const { method, body, redirect, signal, headers } = init;
    const base = `https://api.github.com/repos/${options.repository}`;
    assert.ok(url.startsWith(base));
    assert.equal(redirect, 'error');
    assert.equal(headers.authorization, 'Bearer fixture.token');
    assert.ok(signal instanceof AbortSignal);
    const route = `${method} ${url.slice(base.length)}`;
    const data = body && JSON.parse(body);
    calls.push({ route, data });
    const response = db.override?.(route, data);
    if (response) return response;
    const created = value => Response.json(value, { status: 201 });
    if (route === 'GET ') return Response.json(db.metadata);
    if (route === 'GET /git/ref/heads/repopulse-state') return db.head ? Response.json(reference()) : new Response(null, { status: 404 });
    const sha = route.split('/').at(-1);
    if (route.startsWith('GET /git/commits/')) return Response.json(commits.get(sha));
    if (route.startsWith('GET /git/trees/')) return Response.json(trees.get(sha));
    if (route.startsWith('GET /git/blobs/')) {
      assert.equal(headers.accept, 'application/vnd.github.raw+json');
      return new Response(blobs.get(sha));
    }
    if (route === 'POST /git/blobs') {
      assert.equal(data.encoding, 'base64');
      const bytes = Buffer.from(data.content, 'base64'), sha = digest('blob', bytes);
      blobs.set(sha, bytes);
      return created({ sha });
    }
    if (route === 'POST /git/trees') {
      const [entry] = data.tree;
      assert.deepEqual(data, { tree: [{ path: 'history.enc', mode: '100644', type: 'blob', sha: entry.sha }] });
      const sha = digest('tree', Buffer.concat([Buffer.from('100644 history.enc\0'), Buffer.from(entry.sha, 'hex')]));
      const tree = { sha, tree: [{ ...entry, size: blobs.get(entry.sha).length }], truncated: false };
      trees.set(sha, tree);
      return created(tree);
    }
    if (route === 'POST /git/commits') {
      const sha = digest('commit', Buffer.from(body));
      const commit = { sha, parents: data.parents.map(sha => ({ sha })), tree: { sha: data.tree } };
      commits.set(sha, commit);
      return created(commit);
    }
    if (route === 'POST /git/refs') {
      assert.deepEqual(data, { ref, sha: data.sha });
      assert.equal(db.head, null);
      assert.deepEqual(commits.get(data.sha).parents, []);
      db.head = data.sha;
      return created(reference());
    }
    assert.equal(route, 'PATCH /git/refs/heads/repopulse-state');
    assert.deepEqual(data, { sha: data.sha, force: false });
    assert.deepEqual(commits.get(data.sha).parents, [{ sha: db.head }]);
    db.head = data.sha;
    return Response.json(reference());
  }
  return db;
}

async function sample(history = blank, hour = '10', downloads = 3) {
  const configuration = { schemaVersion: 1, repositories: [{ owner: 'example', repo: 'target', expectedId: '42', enabled: true }] };
  const collection = await collect(configuration, {
    now: () => Date.parse(`2026-01-03T${hour}:00:00Z`), auth: () => 'isolated',
    transport: async ({ pathname }) => Response.json({
      target: { id: 42, node_id: 'synthetic', full_name: 'example/target', private: true, stargazers_count: 2, forks_count: 1, subscribers_count: 3 },
      views: { count: 2, uniques: 1, views: [{ timestamp: '2026-01-02T00:00:00Z', count: 2, uniques: 1 }] },
      clones: { count: 0, uniques: 0, clones: [] },
      referrers: [{ referrer: 'example.net', count: 1, uniques: 1 }], paths: [],
      releases: [{ id: 7, node_id: 'fixture', tag_name: 'v1', name: null, draft: false, prerelease: true, published_at: '2026-01-01T00:00:00Z' }],
      assets: [{ id: 8, node_id: 'fixture', name: 'bundle.zip', state: 'uploaded', download_count: downloads }],
    }[pathname.split('/').at(-1)]),
  });
  return mergeCollection(history, collection);
}

test('queued or retried workflow cannot save against an obsolete main or changed default branch',async()=>{
  const db=fixture(), main='c'.repeat(40);
  let active=main;
  db.override=route=>route==='GET /git/ref/heads/main' ? Response.json({ref:'refs/heads/main',object:{type:'commit',sha:active}}):null;
  const store=db.store({expectedMain:main});
  await store.checkMain();
  active='d'.repeat(40);
  await assert.rejects(store.checkMain());
  await assert.rejects(store.save(blank,null));
  assert.equal(db.head,null);
  active=main;
  db.metadata.default_branch='other';
  await assert.rejects(store.checkMain());
});

test('only explicit initialization creates the orphan; full private collector state round trips with fresh nonces', async () => {
  const history = await sample(), db = fixture(), store = db.store();
  assert.equal(history.repositories[42].lastAssetSamples[8].downloads, 3);
  await assert.rejects(store.load());
  await assert.rejects(store.load({ allowMissing: 'true' }));
  await assert.rejects(store.head());
  await assert.rejects(store.save(history));
  assert.equal(await store.load({ allowMissing: true }), null);
  assert.ok(db.calls.every(({ route }) => route.startsWith('GET')));
  const revision = await store.save(history, null);
  assert.equal(await store.head(), revision);
  assert.deepEqual(await db.store().load(), { history, revision });
  await assert.rejects(store.save(blank, null));
  assert.equal(await store.save(history, revision), revision);
  assert.equal(db.commits.size, 1);
  const next = await sample(history, '11', 1);
  const updated = await store.save(next, revision);
  assert.notEqual(updated, revision);
  assert.deepEqual(await store.load(), { history: next, revision: updated });
  for (const blob of db.blobs.values()) assert.doesNotMatch(blob.toString(), /schemaVersion|example\/target|bundle.zip/);
  assert.doesNotMatch(JSON.stringify(db.calls), /fixture.token|example\/target|bundle.zip/);
  const copy = fixture();
  await copy.store().save(history, null);
  const [raw] = copy.blobs.values();
  assert.notDeepEqual([...db.blobs.values()][0].subarray(1, 13), raw.subarray(1, 13));
  assert.equal(raw[0], 1);
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(options.key, 'base64'), raw.subarray(1, 13));
  cipher.setAuthTag(raw.subarray(13, 29));
  cipher.setAAD(Buffer.from('RepoPulse:v1:345:root'));
  assert.deepEqual(JSON.parse(Buffer.concat([cipher.update(raw.subarray(29)), cipher.final()])), history);
});

test('rejects weak, noncanonical or malformed configuration and non-private/invalid history before storage', async () => {
  const db = fixture();
  const key = randomBytes(32).toString('base64');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (const bad of ['', undefined, `${key}\n`, key.slice(0, -1), key.slice(0, -2) + alphabet[alphabet.indexOf(key.at(-2)) + 1] + '=',
    Buffer.alloc(32).toString('base64'), randomBytes(31).toString('base64'), randomBytes(33).toString('base64')]) assert.throws(() => db.store({ key: bad }));
  for (const override of [{ repository: 'x/..' }, { repository: 'x/y?z' }, { repositoryId: 345 }, { repositoryId: '000345' },
    { repositoryId: '9007199254740992' }, { token: options.key }, { token: '' }, { token: 'invalid\nheader' }]) assert.throws(() => db.store(override));
  for (const value of [emptyHistory('synthetic'), { ...blank, schemaVersion: 2 }, { ...blank, other: true }]) await assert.rejects(db.store().save(value, null));
  assert.equal(db.calls.length, 0);
});

test('state commits override both default Git identities with generic no-reply metadata', async () => {
  const db = fixture(), store = db.store();
  await store.save(await sample(), await store.save(blank, null));
  const commits = db.calls.filter(({ route }) => route === 'POST /git/commits');
  assert.equal(commits.length, 2);
  for (const { data } of commits) {
    assert.deepEqual(data.author, { name: 'RepoPulse', email: 'noreply@repopulse.invalid' });
    assert.deepEqual(data.committer, data.author);
  }
});

test('raw blob reads require exact bounded bytes and cancel oversized streams', async () => {
  const db = fixture(), store = db.store();
  await store.save(blank, null);
  const [bytes] = db.blobs.values();
  let cancelled = false;
  for (const invalid of [new Response(bytes.subarray(1)), Response.json({ content: bytes.toString('base64') }),
    new Response(new ReadableStream({
      start(controller) { controller.enqueue(bytes); controller.enqueue(new Uint8Array(1)); },
      cancel() { cancelled = true; },
    }))]) {
    db.override = route => route.startsWith('GET /git/blobs/') && invalid;
    await assert.rejects(store.load({ allowMissing: true }));
  }
  assert.equal(cancelled, true);
});

test('rejects corrupt ciphertext, wrong key, repository substitution, replay and non-state trees even during initialization', async () => {
  const db = fixture(), store = db.store();
  const first = await store.save(blank, null);
  await assert.rejects(db.store({ key: randomBytes(32).toString('base64') }).load());
  db.metadata.id++;
  await assert.rejects(store.head());
  await assert.rejects(db.store({ repositoryId: '346' }).load());
  db.metadata.id--;
  const latest = await store.save(await sample(), first);
  const commit = db.commits.get(latest), tree = db.trees.get(commit.tree.sha), entry = tree.tree[0];
  const reject = () => assert.rejects(store.load({ allowMissing: true }));
  const bytes = db.blobs.get(entry.sha);
  bytes[29] ^= 1;
  await reject();
  bytes[29] ^= 1;
  for (const [object, change] of [[commit, { sha: first }], [commit, { tree: db.commits.get(first).tree }], [commit, { parents: [] }],
    [tree, { truncated: true }], [tree, { tree: [entry, entry] }], [tree, { sha: first }], [entry, { size: 1 }], [entry, { mode: '120000' }]]) {
    const before = { ...object };
    Object.assign(object, change);
    await reject();
    Object.assign(object, before);
  }
  assert.equal(await store.head(), latest);
});

test('retains durable records, evidence and resets while permitting normal collector corrections', async () => {
  const initial = await sample(), history = await sample(initial, '11', 1), next = await sample(history, '12', 7);
  assertRetained(initial, next);
  assertRetained(history, next);
  const db = fixture(), store = db.store();
  const revision = await store.save(history, null);
  for (const change of [r => delete r.series.views['2026-01-02'], r => r.series.metrics['2026-01-03'].value.stars++,
    r => delete r.health.views, r => delete r.assetEvidence, r => r.assetEvidence[8].shift(), r => r.assetEvidence[8][0].downloads++,
    r => { delete r.assetEvidence; delete r.assetDiscontinuities[8]; }]) {
    const bad = structuredClone(history);
    change(bad.repositories[42]);
    await assert.rejects(store.save(bad, revision));
  }
  await assert.rejects(store.save(blank, revision));
  await assert.rejects(store.save(initial, revision));
  assert.equal(db.commits.size, 1);
});

test('legacy daily asset samples predating the last baseline survive supersession in evidence', async () => {
  const legacy = await sample(), repo = legacy.repositories[42];
  delete repo.assetEvidence;
  repo.lastAssetSamples[8] = { observedAt: '2026-01-03T11:00:00.000Z', downloads: 4 };
  assertRetained(legacy, structuredClone(legacy));
  const updated = await sample(legacy, '12', 6);
  assertRetained(legacy, updated);
  const evidence = updated.repositories[42].assetEvidence[8];
  assert.deepEqual(evidence.map(s => s.downloads), [3, 4, 6]);
  evidence[0].downloads = 2;
  assert.throws(() => assertRetained(legacy, updated));
  evidence.shift();
  assert.throws(() => assertRetained(legacy, updated));
});

test('a changed or deleted head, mismatched returned SHA or non-fast-forward conflict never retries or recreates', async () => {
  const db = fixture(), store = db.store(), history = await sample();
  const revision = await store.save(blank, null);
  db.head = null;
  await assert.rejects(store.save(history, revision));
  await assert.rejects(store.load({ allowMissing: true }));
  await assert.rejects(store.save(history, null));
  db.head = 'b'.repeat(40);
  await assert.rejects(store.save(history, revision));
  assert.equal(db.commits.size, 1);
  db.head = revision;
  for (const path of ['blobs', 'trees']) {
    db.override = route => route === `POST /git/${path}` && Response.json({ sha: revision }, { status: 201 });
    await assert.rejects(store.save(history, revision));
  }
  assert.equal(db.commits.size, 1);
  db.override = route => route.startsWith('PATCH ') && new Response('conflict', { status: 409 });
  await assert.rejects(store.save(history, revision));
  assert.equal(db.calls.filter(({ route }) => route.startsWith('PATCH ')).length, 1);
  assert.equal(db.head, revision);
});

test('rejects a racing initializer and a ref change between creating commit and updating branch', async () => {
  const db = fixture(), store = db.store();
  db.override = route => route === 'POST /git/refs' && new Response(null, { status: 422 });
  await assert.rejects(store.save(blank, null));
  assert.equal(db.calls.filter(({ route }) => route === 'POST /git/refs').length, 1);
  db.override = undefined;
  const revision = await store.save(blank, null);
  db.override = route => { if (route === 'POST /git/commits') db.head = 'a'.repeat(40); };
  await assert.rejects(store.save(await sample(), revision));
  assert.equal(db.calls.some(({ route }) => route.startsWith('PATCH ')), false);
});

test('storage bounds reads, verifies identity and refuses redirects, error bodies and ambiguous missing state', async () => {
  const db = fixture(), store = db.store();
  for (const override of [{ full_name: 'example/other' }, { id: '345' }, { archived: true }, { default_branch: 'repopulse-state' }]) {
    const original = db.metadata;
    db.metadata = { ...original, ...override };
    await assert.rejects(store.save(blank, null));
    db.metadata = original;
  }
  for (const failure of [() => { throw new Error('private-marker'); }, () => new Response('private-marker'),
    () => new Response(JSON.stringify(db.metadata) + ' '.repeat(2 ** 20)), () => Response.redirect('https://example.invalid/'),
    () => new Response('private-marker', { status: 404 }), () => new Response('private-marker', { status: 403 })]) {
    db.override = failure;
    await assert.rejects(store.load({ allowMissing: true }), error => !error.message.includes('private-marker'));
  }
  assert.ok(db.calls.every(({ route }) => route === 'GET '));
});
