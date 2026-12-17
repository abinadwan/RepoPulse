import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const target = { owner: 'Example', repo: 'App', expectedId: '42', enabled: true, publishFrom: '2026-01-02' };
const config = {schemaVersion: 1, repositories: [target]};

test('disclosure is explicit and duplicate keys and lossy numbers fail closed', async () => {
  const { parseJson, parseTargets } = await import('../src/automation/targets.mjs');
  assert.deepEqual(parseTargets(parseJson(JSON.stringify(config))), [
    {slug:'example/app', pin:'42', enabled:true, publishFrom:'2026-01-02'}
  ]);
  for (const publishFrom of [undefined, '', '2026-02-29']) {
    assert.throws(() => parseTargets({...config, repositories:[{...target,publishFrom}]}));
  }
  for (const text of ['{"nested":{"a":true,"\\u0061":false}}','[1e-500]', '1.00000000000000001']) assert.throws(() => parseJson(text));
  assert.deepEqual(parseJson('{"a:": [{"x":"y:\\""}]}'), {'a:':[{x:'y:"'}]});
});

test('one protected workflow handles schedule, initialization and deployment without event chaining', async () => {
  const workflow = await readFile(new URL('../.github/workflows/live-pages.yml', import.meta.url), 'utf8');
  for (const term of ['schedule:', 'workflow_dispatch:', 'initialize', 'cancel-in-progress: false', 'REPOPULSE_ENABLED',
    'refs/heads/main', 'environment: repopulse', 'permissions: {}', 'needs: collect', 'pages: write', 'id-token: write']) assert.ok(workflow.includes(term),term);
  assert.doesNotMatch(workflow, /workflow_run:|pull_request|FEED_READ_TOKEN|STORAGE_TOKEN|DISPATCH_TOKEN|repository_dispatch|github-token:|run-id:|repository:/);
  const [collect, deploy] = workflow.split(/\n  deploy:/);
  assert.match(collect,/contents: write/);
  assert.doesNotMatch(collect,/pages: write|id-token: write/);
  assert.deepEqual([...workflow.matchAll(/secrets\.(\w+)/g)].map(m=>m[1]).sort(),['REPOPULSE_GITHUB_TOKEN','REPOPULSE_TARGETS_JSON']);
  assert.doesNotMatch(deploy,/contents: write|REPOPULSE_GITHUB_TOKEN|REPOPULSE_TARGETS_JSON/);
  assert.match(deploy,/recheck[\s\S]*actions\/deploy-pages/);
  assert.match(deploy,/actions\/download-artifact@[a-f0-9]{40}[\s\S]*digest-mismatch: error/);
});

const now = () => Date.parse('2026-01-03T10:00:00Z');
const metadata = {id:42, full_name:'Example/App', node_id:'internal-marker', private:false, visibility:'public',
  stargazers_count:2, forks_count:0, subscribers_count:1};
const head = 'a'.repeat(40), revision = 'b'.repeat(40);
function fixture() {
  const db = { record: null, saves:0, api:0, meta:metadata, paths:new Set() };
  db.store = {
    async checkMain() {},
    async load({allowMissing}={}) { if (!db.record && !allowMissing) throw new Error('missing'); return db.record; },
    async save(history, base) {
      assert.equal(base,db.record?.revision??null);
      db.saves++;
      db.record = {history,revision}; return revision;
    },
    async head(){return db.record.revision;}
  };
  db.transport = async (url, options) => {
    db.api++;
    db.paths.add(url.pathname);
    assert.equal(options.method,'GET');
    assert.equal(options.headers.Authorization,'Bearer synthetic-read');
    if (db.failViews && url.pathname.endsWith('/views')) return new Response(null,{status:404});
    return Response.json({app:db.meta,views:{count:10,uniques:2,views:[
      {timestamp:'2026-01-01T00:00:00Z',count:8,uniques:1},
      {timestamp:'2026-01-02T00:00:00Z',count:2,uniques:1}]},
      clones:{count:0,uniques:0,clones:[{timestamp:'2026-01-02T00:00:00Z',count:0,uniques:0}]},
      paths:[],referrers:[],releases:[]}[url.pathname.split('/').at(-1)]);
  };
  db.run = async (mode, clock=now) => (await import('../src/automation/run.mjs')).run({mode, config, store:db.store, repository:'installer/site',repositoryId:'77',token:'synthetic-read',transport:db.transport,now:clock});
  return db;
}

test('refuse monitoring the writable installation, and suppress release on supersession', async () => {
  const {run}=await import('../src/automation/run.mjs');
  const db=fixture();
  for (const installer of [{repository:'EXAMPLE/app',repositoryId:'33'},{repository:'example/other',repositoryId:'42'}]) {
    await assert.rejects(run({mode:'initialize',config,store:db.store,token:'synthetic-read',...installer}));
  }
  assert.equal(db.saves,0);
  await db.run('initialize');
  db.store.checkMain=async()=>{if(db.saves>1) throw Error('superseded');};
  await assert.rejects(db.run('collect'),/superseded/);
});

test('fresh installation, approved dates, zero and repeat collection; initialize cannot reset', async () => {
  const db=fixture();
  await assert.rejects(db.run('collect'),/missing/);
  await db.run('initialize');
  assert.equal(db.api,0);
  await assert.rejects(db.run('initialize'));
  const result=await db.run('collect');
  assert.equal(Object.keys(db.record.history.repositories[42].series.views).length,1);
  assert.doesNotMatch(JSON.stringify(db.record),/internal-marker|2026-01-01|referrers|nodeId|synthetic-read|stargazers/);
  assert.deepEqual([...db.paths],['/repos/example/app','/repos/example/app/traffic/views','/repos/example/app/traffic/clones']);
  assert.doesNotMatch(result.json,/internal-marker|2026-01-01|referrers|nodeId|synthetic-read/);
  const [repo]=JSON.parse(result.json).repositories;
  assert.equal(repo.daily.length,1);
  assert.equal(repo.daily[0].views,2);
  assert.equal(repo.daily[0].clones,0);
  assert.equal((await db.run('collect')).json,result.json);
});

test('failed reads preserve last good traffic, incomplete run never publishes; revoked visibility is excluded', async () => {
  const db=fixture(); await db.run('initialize'); await db.run('collect');
  db.failViews=true;
  await assert.rejects(db.run('collect',()=>now()+3600000),/incomplete; state saved; publication withheld/);
  assert.equal(db.saves,3);
  assert.equal(db.record.history.repositories[42].series.clones['2026-01-02'].observedAt,new Date(now()+3600000).toISOString());
  assert.equal(db.record.history.repositories[42].series.views['2026-01-02'].value.count,2);
  db.failViews=false;
  db.meta={...metadata,private:true,visibility:'private'};
  db.paths.clear();
  const before=structuredClone(db.record);
  const newer=Date.parse('2026-01-04T10:00:00Z');
  const result=await db.run('collect',()=>newer);
  assert.deepEqual(JSON.parse(result.json).repositories,[]);
  assert.deepEqual(db.record,before);
  assert.deepEqual([...db.paths],['/repos/example/app']);
});

test('deployment rejects stale code, later state, private or replaced identities and corrupt feed; retry is read only',async t=>{
  const db=fixture(); await db.run('initialize');
  const result=await db.run('collect');
  const {recheck}=await import('../src/automation/run.mjs');
  const {mkdtemp,writeFile,rm,mkdir}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os'); const {join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'single-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const input=join(dir,'input');await mkdir(input);await writeFile(join(input,'feed.json'),result.json);
  const refs={main:head,'repopulse-state':revision};
  const checked=[];
  const request={...result,input,output:join(dir,'out'),repository:'installer/site',head,token:'native.token',now,
    transport:async (url,options)=>{
      assert.equal(options.headers.Authorization,'Bearer native.token');assert.equal(options.redirect,'error');
      if(url.pathname==='/repos/example/app')return Response.json(db.meta);
      const ref=url.pathname.split('/').at(-1);
      checked.push(ref);
      assert.equal(url.pathname,'/repos/installer/site/git/ref/heads/'+ref);
      return Response.json({ref:'refs/heads/'+ref,object:{type:'commit',sha:refs[ref]}});
    }};
  let attempt=0;
  const deny=async overrides=>{
    const output=join(dir,'refused-'+attempt++);
    await assert.rejects(recheck({...request,output,...overrides}),/validation failed|visibility|integrity|freshness/);
    await assert.rejects(readFile(join(output,'feed.json')),{code:'ENOENT'});
  };
  for(const meta of [{...metadata,id:43},{...metadata,private:true},{...metadata,visibility:'internal'},{...metadata,full_name:'Example/Other'}]){
    db.meta=meta;await deny();
  }
  db.meta=metadata;
  for(const ref of Object.keys(refs)){
    checked.length=0;
    const initial=refs[ref];refs[ref]='d'.repeat(40);await deny();refs[ref]=initial;
    assert.equal(checked.at(-1),ref);
  }
  await deny({digest:'0'.repeat(64)});
  await deny({now:()=>now()+49*3600000});
  await recheck({...request,output:join(dir,'retry')});
  assert.equal(await readFile(join(dir,'retry','feed.json'),'utf8'),result.json);
  assert.equal(db.saves,2);
});
