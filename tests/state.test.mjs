import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers/git-fixture.mjs';

const blank = { schemaVersion: 1, datasetKind: 'public-traffic', repositories: {} };
function sample(hour = '10', count = 2) {
  const observedAt = '2026-01-03T' + hour + ':00:00.000Z';
  return { ...blank, repositories: { 42: { label: 'Example/App', series: {
    views: { '2026-01-02': { observedAt, state: 'available', value: { count, uniques: 1 } } },
    clones: { '2026-01-02': { observedAt, state: 'available', value: { count: 0, uniques: 0 } } },
  } } } };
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

test('only explicit initialization creates the orphan; canonical readable traffic round trips across runners', async () => {
  const history = sample(), db = fixture(), store = db.store();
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
  const next = sample('11', 3);
  const updated = await store.save(next, revision);
  assert.notEqual(updated, revision);
  assert.deepEqual(await store.load(), { history: next, revision: updated });
  const [raw, updatedRaw] = db.blobs.values();
  assert.deepEqual(JSON.parse(raw), history);
  assert.deepEqual(JSON.parse(updatedRaw), next);
  assert.match(raw.toString(), /\n  "repositories": \{/);
  assert.equal(raw.at(-1), 10);
  assert.doesNotMatch(raw.toString(), /fixture.token/);
  const copy = fixture();
  await copy.store().save({ repositories: history.repositories, datasetKind: blank.datasetKind, schemaVersion: 1 }, null);
  assert.deepEqual([...copy.blobs.values()][0], raw);
});

test('rejects invalid settings, private history and nonpublic fields before any request', async () => {
  const db = fixture();
  for (const override of [{ repository: 'x/..' }, { repository: 'x/y?z' }, { repositoryId: 345 }, { repositoryId: '000345' },
    { repositoryId: '9007199254740992' }, { token: undefined }, { token: '' }, { token: 'invalid\nheader' }]) assert.throws(() => db.store(override));
  for (const value of [{ ...blank, datasetKind: 'private' }, { ...blank, schemaVersion: 2 }, { ...blank, other: true }]) {
    await assert.rejects(db.store().save(value, null));
  }
  for (const mutate of [r => r.health = {}, r => r.series.paths = {}, r => r.series.metrics = {},
    r => r.nodeId = 'private-marker', r => r.series.views['2026-01-02'].value.private = true]) {
    const history = sample();
    mutate(history.repositories[42]);
    await assert.rejects(db.store().save(history, null));
  }
  assert.equal(db.calls.length, 0);
});

test('state commits override both default Git identities with generic no-reply metadata', async () => {
  const db = fixture(), store = db.store();
  await store.save(sample(), await store.save(blank, null));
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

test('rejects corrupt Git objects, repository substitution and non-state trees even during initialization', async () => {
  const db = fixture(), store = db.store();
  const first = await store.save(blank, null);
  db.metadata.id++;
  await assert.rejects(store.head());
  await assert.rejects(store.load({ allowMissing: true }));
  db.metadata.id--;
  const latest = await store.save(sample(), first);
  const commit = db.commits.get(latest), tree = db.trees.get(commit.tree.sha), entry = tree.tree[0];
  const reject = () => assert.rejects(store.load({ allowMissing: true }));
  const bytes = db.blobs.get(entry.sha);
  bytes[29] ^= 1;
  await reject();
  bytes[29] ^= 1;
  for (const [object, change] of [[commit, { sha: first }], [commit, { parents: [{sha:latest}] }], [commit, { parents: [{sha:first},{sha:first}] }],
    [entry, { path: 'other.json' }], [entry, { size: 48 * 1024 * 1024 + 1 }],
    [tree, { truncated: true }], [tree, { tree: [entry, entry] }], [tree, { sha: first }], [entry, { size: 1 }], [entry, { mode: '120000' }]]) {
    const before = { ...object };
    Object.assign(object, change);
    await reject();
    Object.assign(object, before);
  }
  assert.equal(await store.head(), latest);
});

test('rejects malformed, lossy, duplicate, noncanonical or private payloads even under matching Git hashes', async () => {
  const db = fixture();
  const bytes = JSON.stringify(blank, null, 2) + '\n';
  for (const text of [bytes.replace('1,', '1.00000000000000001,'), bytes.replace('1,', '1,"schemaVersion":1,'),
    bytes.trim(), bytes.replace('public-traffic', 'private'), bytes.replace('{}', '{"private-marker":1}'),
    Buffer.from([255]), '{"private-marker":']) {
    db.seed(Buffer.from(text));
    await assert.rejects(db.store().load({ allowMissing: true }), error => !error.message.includes('private-marker'));
  }
});

test('retains daily zeroes and observations while permitting later traffic corrections', async () => {
  const db = fixture(), store = db.store();
  const revision = await store.save(sample('11'), null);
  for (const change of [r => delete r.series.views['2026-01-02'], r => delete r.series.clones['2026-01-02'],
    r => r.series.views['2026-01-02'].value.count++, r => r.series.views['2026-01-02'].state = 'partial']) {
    const bad = sample('11');
    change(bad.repositories[42]);
    await assert.rejects(store.save(bad, revision));
  }
  await assert.rejects(store.save(blank, revision));
  await assert.rejects(store.save(sample(), revision));
  assert.equal(db.commits.size, 1);
  const next = sample('12', 5);
  await store.save(next, revision);
  assert.deepEqual((await store.load()).history, next);
});

test('save verifies newly written state by reading back exact revision and contents', async () => {
  const db = fixture();
  db.override = route => route.startsWith('GET /git/blobs/') && new Response('corrupt');
  await assert.rejects(db.store().save(blank, null));
  assert.equal(db.commits.size, 1);
  assert.equal(db.calls.filter(c => c.route === 'POST /git/refs').length, 1);
});

test('a changed or deleted head, mismatched returned SHA or non-fast-forward conflict never retries or recreates', async () => {
  const db = fixture(), store = db.store(), history = sample();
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
  await assert.rejects(store.save(sample(), revision));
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

test('invalid outbound state is rejected before any public Git request',async()=>{
  const db=fixture();
  const history=sample();
  history.repositories[42].series.views['2026-01-02'].value.count=Number.MAX_SAFE_INTEGER+1;
  await assert.rejects(db.store().save(history,null));
  assert.deepEqual(db.calls,[]);
});

test('oversized but valid public history is rejected before any Git object is created',async()=>{
  const db=fixture(), history={...blank,repositories:{}};
  const value={count:1,uniques:1};
  const start=Date.parse('2020-01-01T00:00:00.000Z');
  const days=Array.from({length:3600},(_,i)=>new Date(start+i*86400000).toISOString().slice(0,10));
  const rows=Object.fromEntries(days.map(date=>[date,{observedAt:'2030-01-01T00:00:00.000Z',state:'available',value}]));
  for(let i=1;i<=160;i++)history.repositories[String(i)]={label:`example/repo-${i}`,series:{views:rows,clones:rows}};
  await assert.rejects(db.store().save(history,null),/Invalid or changed RepoPulse state/);
  assert.deepEqual(db.calls,[]);
});

test('simultaneous state writers cannot silently replace the winner',async()=>{
  const db=fixture();
  const initial=await db.store().save(blank,null);
  const left=db.store(), right=db.store();
  let arrived=0, release;
  const gate=new Promise(resolve=>{release=resolve;});
  db.override=async(route)=>{
    if(route!=='GET /git/ref/heads/repopulse-state')return null;
    if(++arrived===2)release();
    if(arrived<=2)await gate;
    return null;
  };
  const outcomes=await Promise.allSettled([left.save(sample('10',2),initial),right.save(sample('11',3),initial)]);
  assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
  const winner=outcomes.find(x=>x.status==='fulfilled').value;
  assert.equal(db.head,winner);
  const current=await db.store().load();
  assert.equal(current.revision,winner);
  assert.ok([2,3].includes(current.history.repositories['42'].series.views['2026-01-02'].value.count));
});

test('lost update response is reconciled only against the exact verified committed state',async()=>{
  const db=fixture(), store=db.store();
  const first=await store.save(sample('10',2),null);
  const next=sample('11',3);
  let interrupted=false;
  db.override=(route,data)=>{
    if(route==='PATCH /git/refs/heads/repopulse-state'&&!interrupted){
      interrupted=true;
      const commit=db.commits.get(data.sha);
      assert.deepEqual(commit.parents,[{sha:db.head}]);
      db.head=data.sha;
      throw new Error('synthetic lost response');
    }
  };
  await assert.rejects(store.save(next,first));
  const recovered=await db.store().load();
  assert.deepEqual(recovered.history,next);
  assert.notEqual(recovered.revision,first);
  assert.equal(await db.store().save(next,recovered.revision),recovered.revision);
  assert.equal(db.calls.filter(c=>c.route.startsWith('PATCH ')).length,1);
  await assert.rejects(db.store().save(sample('10',2),first));
  assert.equal(db.head,recovered.revision);
});

test('recovery refuses a backup that would discard newer observations',async()=>{
  const db=fixture(), store=db.store();
  const backup=sample('10',2);
  const first=await store.save(backup,null);
  const newer=sample('11',3);
  const latest=await store.save(newer,first);
  await assert.rejects(store.save(backup,latest));
  assert.deepEqual(await store.load(),{history:newer,revision:latest});
  assert.equal(db.calls.filter(c=>c.route.startsWith('PATCH ')).length,1);
});

test('orphan Git objects from an interrupted update never reinitialize or reset the live ref',async()=>{
  const db=fixture(), store=db.store();
  const first=await store.save(sample('10',2),null);
  db.override=route=>route==='POST /git/commits'&&new Response(null,{status:503});
  await assert.rejects(store.save(sample('11',3),first));
  assert.equal(db.head,first);
  assert.equal(db.calls.filter(c=>c.route.startsWith('PATCH ')).length,0);
  await assert.rejects(db.store().save(blank,null));
  assert.equal(db.head,first);
  db.override=undefined;
  assert.equal((await db.store().load()).revision,first);
});
