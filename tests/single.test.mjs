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

test('own-target enrollment is explicit, exact, and reversible without erasing history', async () => {
  const {run}=await import('../src/automation/run.mjs');
  const db=fixture();
  const installer={repository:'Example/App',repositoryId:'42'};
  const own={...config,selfMonitoring:true};
  await assert.rejects(run({mode:'initialize',config,store:db.store,token:'synthetic-read',...installer}));
  for(const invalid of [false,null,'true',{},1]) {
    await assert.rejects(run({mode:'initialize',config:{...config,selfMonitoring:invalid},store:db.store,token:'synthetic-read',...installer}));
  }
  for(const identity of [{repository:'Example/App',repositoryId:'43'}, {repository:'Example/Other',repositoryId:'42'},
    {repository:'Example/App',repositoryId:undefined}]) {
    await assert.rejects(run({mode:'initialize',config:own,store:db.store,token:'synthetic-read',...identity}));
  }
  await assert.rejects(run({mode:'initialize',config:{...config,selfMonitoring:true},store:db.store,
    repository:'installer/site',repositoryId:'77',token:'synthetic-read'}));
  assert.equal(db.saves,0);
  await run({mode:'initialize',config:own,store:db.store,token:'synthetic-read',...installer});
  const result=await run({mode:'collect',config:own,store:db.store,token:'synthetic-read',transport:db.transport,now,...installer});
  assert.equal(JSON.parse(result.json).repositories[0].label,'Example/App');
  assert.equal(db.record.history.repositories['42'].series.views['2026-01-02'].value.count,2);
  const retained=structuredClone(db.record);
  await assert.rejects(run({mode:'collect',config:{...config,selfMonitoring:false},store:db.store,token:'synthetic-read',...installer}));
  assert.deepEqual(db.record,retained);
  assert.deepEqual([...db.paths],['/repos/example/app','/repos/example/app/traffic/views','/repos/example/app/traffic/clones']);
});

test('own-target authorization rejects duplicates, private identity and cutoff violations',async()=>{
  const {run}=await import('../src/automation/run.mjs');
  const db=fixture();const installer={repository:'example/app',repositoryId:'42'};
  const own={...config,selfMonitoring:true};
  for(const extra of [target,{...target,owner:'Other'}, {...target,expectedId:'43'}]) {
    await assert.rejects(run({mode:'initialize',config:{...own,repositories:[target,extra]},store:db.store,token:'synthetic-read',...installer}));
  }
  await run({mode:'initialize',config:own,store:db.store,token:'synthetic-read',...installer});
  db.meta={...metadata,private:true,visibility:'private'};
  const privateResult=await run({mode:'collect',config:own,store:db.store,token:'synthetic-read',transport:db.transport,now,...installer});
  assert.deepEqual(JSON.parse(privateResult.json).repositories,[]);
  assert.deepEqual(db.record.history.repositories,{});
  db.meta={...metadata,id:43};
  await assert.rejects(run({mode:'collect',config:own,store:db.store,token:'synthetic-read',transport:db.transport,now,...installer}));
  db.meta={...metadata,full_name:'Example/Renamed'};
  await assert.rejects(run({mode:'collect',config:own,store:db.store,token:'synthetic-read',transport:db.transport,now,...installer}));
  db.meta=metadata;
  const cutoff={...own,repositories:[{...target,publishFrom:'2026-01-03'}]};
  const result=await run({mode:'collect',config:cutoff,store:db.store,token:'synthetic-read',transport:db.transport,now,...installer});
  assert.deepEqual(JSON.parse(result.json).repositories[0].daily,[]);
  assert.deepEqual(db.record.history.repositories['42'].series.views,{});
});

test('own-target collection keeps read credential and state writer on separate routes',async()=>{
  const {run}=await import('../src/automation/run.mjs');
  const {fixture:gitFixture}=await import('./helpers/git-fixture.mjs');
  const db=fixture(), git=gitFixture();
  const store=git.store();
  const installer={repository:'example/dashboard',repositoryId:'345'};
  const own={schemaVersion:1,selfMonitoring:true,repositories:[{
    owner:'example',repo:'dashboard',expectedId:'345',enabled:true,publishFrom:'2026-01-02'}]};
  const transport=async(url,options)=>{
    assert.equal(options.method,'GET');
    assert.equal(options.headers.Authorization,'Bearer synthetic-read');
    assert.ok(url.pathname==='/repos/example/dashboard'||url.pathname.startsWith('/repos/example/dashboard/traffic/'));
    return Response.json(url.pathname.endsWith('/views')?{count:2,uniques:1,views:[{timestamp:'2026-01-02T00:00:00Z',count:2,uniques:1}]}:
      url.pathname.endsWith('/clones')?{count:0,uniques:0,clones:[{timestamp:'2026-01-02T00:00:00Z',count:0,uniques:0}]}:
      {id:345,full_name:'example/dashboard',private:false,visibility:'public'});
  };
  await run({mode:'initialize',config:own,store,token:'synthetic-read',...installer});
  const result=await run({mode:'collect',config:own,store,token:'synthetic-read',transport,now,...installer});
  assert.equal(JSON.parse(result.json).repositories[0].daily[0].views,2);
  assert.ok(git.calls.some(({route})=>route==='PATCH /git/refs/heads/repopulse-state'));
  assert.ok(git.calls.every(({route})=>!route.includes('traffic/') && !route.includes('/git/ref/heads/main')));
  assert.doesNotMatch(JSON.stringify(git.calls),/synthetic-read/);
  assert.doesNotMatch(JSON.stringify(await store.load()),/synthetic-read|fixture.token/);
});

test('own-target deployment rechecks public identity and current state revision',async t=>{
  const db=fixture();
  const own={...config,selfMonitoring:true};
  const installer={repository:'example/app',repositoryId:'42'};
  const {run,recheck}=await import('../src/automation/run.mjs');
  await run({mode:'initialize',config:own,store:db.store,token:'synthetic-read',...installer});
  const result=await run({mode:'collect',config:own,store:db.store,token:'synthetic-read',transport:db.transport,now,...installer});
  const {mkdtemp,writeFile,rm,mkdir}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'self-deploy-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const input=join(dir,'input');await mkdir(input);await writeFile(join(input,'feed.json'),result.json);
  const refs={main:head,'repopulse-state':result.revision};
  const request={...result,input,repository:installer.repository,head,token:'native.token',now,
    transport:async(url,options)=>{
      assert.equal(options.headers.Authorization,'Bearer native.token');
      if(url.pathname==='/repos/example/app')return Response.json(db.meta);
      const ref=url.pathname.split('/').at(-1);
      assert.equal(url.pathname,'/repos/example/app/git/ref/heads/'+ref);
      return Response.json({ref:'refs/heads/'+ref,object:{type:'commit',sha:refs[ref]}});
    }};
  refs['repopulse-state']='d'.repeat(40);
  await assert.rejects(recheck({...request,output:join(dir,'stale')}));
  refs['repopulse-state']=result.revision;
  db.meta={...metadata,visibility:'private',private:true};
  await assert.rejects(recheck({...request,output:join(dir,'private')}));
  db.meta=metadata;
  await recheck({...request,output:join(dir,'verified')});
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

test('UTC rollover during a slow traffic read keeps the new-day observation', async () => {
  const db=fixture(); await db.run('initialize');
  const before=Date.parse('2026-01-03T23:59:59Z');
  let clock=before;
  const transport=db.transport;
  db.transport=async (url,options)=>{
    if(url.pathname.endsWith('/views')) {
      clock=Date.parse('2026-01-04T00:00:01Z');
      return Response.json({count:3,uniques:1,views:[{timestamp:'2026-01-04T00:00:00Z',count:3,uniques:1}]});
    }
    if(url.pathname.endsWith('/clones')) return Response.json({count:0,uniques:0,clones:[]});
    return transport(url,options);
  };
  await db.run('collect',()=>clock);
  assert.deepEqual(db.record.history.repositories['42'].series.views['2026-01-04'].value,{count:3,uniques:1});
});

test('a later target metadata outage retains earlier valid observations but withholds publication', async () => {
  const db=fixture(); await db.run('initialize'); await db.run('collect');
  const old=structuredClone(db.record.history.repositories['42'].series.views);
  const multiple={schemaVersion:1,repositories:[target,{owner:'Example',repo:'Other',expectedId:'43',enabled:true,publishFrom:'2026-01-02'}]};
  const expectedOther={label:'Example/Other',series:{views:{'2026-01-02':old['2026-01-02']},clones:{}}};
  db.record.history.repositories['43']=expectedOther;
  const transport=async (url,options)=>{
    if(url.pathname==='/repos/example/other') return new Response(null,{status:404});
    return db.transport(url,options);
  };
  const {run}=await import('../src/automation/run.mjs');
  const partial=()=>run({mode:'collect',config:multiple,store:db.store,repository:'installer/site',repositoryId:'77',
    token:'synthetic-read',transport,now:()=>now()+3600000});
  await assert.rejects(partial(),/incomplete; state saved; publication withheld/);
  assert.equal(db.saves,3);
  assert.equal(db.record.history.repositories['42'].series.views['2026-01-02'].value.count,2);
  assert.deepEqual(db.record.history.repositories['43'],expectedOther);
  const snapshot=structuredClone(db.record.history);
  await assert.rejects(partial(),/incomplete; state saved; publication withheld/);
  assert.deepEqual(db.record.history,snapshot);
});

test('bounded metadata throttle preserves state and rejects ambiguous identity',async()=>{
  const db=fixture(); await db.run('initialize'); await db.run('collect');
  const snapshot=structuredClone(db.record.history);
  const multiple={schemaVersion:1,repositories:[target,{owner:'Example',repo:'Other',expectedId:'43',enabled:true,publishFrom:'2026-01-02'}]};
  const {run}=await import('../src/automation/run.mjs');
  const collect=transport=>run({mode:'collect',config:multiple,store:db.store,repository:'installer/site',repositoryId:'77',
    token:'synthetic-read',transport,now});
  let attempts=0;
  const saved=db.saves;
  await assert.rejects(collect(async(url,options)=>{
    if(url.pathname==='/repos/example/other'){
      attempts++;
      return new Response(null,{status:429,headers:{'retry-after':'120'}});
    }
    return db.transport(url,options);
  }),/throttled/);
  assert.equal(attempts,1);
  assert.deepEqual(db.record.history,snapshot);
  assert.equal(db.saves,saved);
  await assert.rejects(collect(async(url,options)=>url.pathname==='/repos/example/other'
    ? Response.json({id:44,full_name:'Example/Other',private:false,visibility:'public'})
    : db.transport(url,options)),/identity could not be verified/);
  assert.equal(db.saves,saved);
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
