import test from 'node:test';
import assert from 'node:assert/strict';
import { collect } from '../src/github/collector.mjs';
import { limits } from '../src/github/client.mjs';
const target = (repo = 'project', expectedId = '42') => ({owner:'example',repo,expectedId,enabled:true});
const run = (transport, repositories = [target()]) => collect({schemaVersion:1,repositories},{transport,auth:()=> 'fixture',now:()=> Date.parse('2026-01-03T00:00:00Z')});
const meta = (repo='project',id=42) => ({id,node_id:'fixture',full_name:`example/${repo}`,private:false,stargazers_count:0,forks_count:0,subscribers_count:0});
const rel = id => ({id,node_id:'fixture',tag_name:`v${id}`,name:null,draft:false,prerelease:false,published_at:'2026-01-01T00:00:00Z'});
const asset = id => ({id,node_id:'fixture',name:'demo.zip',state:'uploaded',download_count:0});
function fallback(url){
  for(const op of ['views','clones']) if(url.pathname.endsWith(`/${op}`)) return Response.json({count:0,uniques:0,[op]:[]});
  return Response.json([]);
}
test('isolates rename, slug reuse and separate repository IDs',async()=>{
  const {results}=await run(async u=>{
    if(u.pathname==='/repos/example/project') return new Response(null,{status:301,headers:{location:'/repositories/42'}});
    if(['/repositories/42','/repos/example/renamed'].includes(u.pathname)) return Response.json(meta('renamed'));
    if(u.pathname==='/repos/example/other') return Response.json(meta('other',43));
    if(u.pathname==='/repos/example/reused') return Response.json(meta('reused',99));
    return fallback(u);
  },[target(),target('other','43'),target('reused','44')]);
  assert.deepEqual(results.map(r=>r.identity?.id),['42','43',undefined]);
  assert.equal(results[0].identity.slug,'example/renamed');
  assert.equal(results[2].operations.views.error.kind,'identity_mismatch');
});
test('rejects invalid configuration before consulting authentication or transport', async () => {
  for (const configuration of [
    { schemaVersion: 2, repositories: [target()] },
    { schemaVersion: 1, repositories: [{ ...target(), extra: true }] },
    { schemaVersion: 1, repositories: [target(), { ...target('PROJECT', '43'), enabled: false }] },
    { schemaVersion: 1, repositories: [target(), target('other')] },
    { schemaVersion: 1, repositories: [target('other', '9007199254740992')] },
    { schemaVersion: 1, repositories: [{ ...target(), owner: 'example/project', repo: '' }] },
    { schemaVersion: 1, repositories: Array(1) },
  ]) {
    let calls = 0;
    await assert.rejects(collect(configuration, {
      auth: () => { calls++; return 'fixture'; },
      transport: async () => { calls++; return Response.json({}); },
    }), { kind: 'invalid_response' });
    assert.equal(calls, 0);
  }
});

test('paginates releases and assets without mixing repositories', async () => {
  const handler = async u => {
    const [, , , repo] = u.pathname.split('/');
    assert.ok(['project', 'other'].includes(repo));
    const first = repo === 'project';
    if (u.pathname.endsWith(`/${repo}`)) return Response.json(meta(repo, first ? 42 : 43));
    const next = { headers: { link: `<${u.pathname}?page=2>; rel=next` } };
    if (u.pathname.endsWith('/releases')) {
      return u.searchParams.get('page') === '1' ? Response.json([rel(first ? 7 : 17)], next) : Response.json([rel(first ? 8 : 18)]);
    }
    if (u.pathname.endsWith('/assets')) {
      const parent = Number(u.pathname.split('/').at(-2));
      return u.searchParams.get('page') === '1' ? Response.json([asset(parent * 10)], next) : Response.json([asset(parent * 10 + 1)]);
    }
    return fallback(u);
  };
  const targets = [target(), target('other', '43')];
  const { results } = await run(handler, targets);
  assert.deepEqual(await run(handler, targets), { schemaVersion: 1, results });
  assert.deepEqual(results.map(r => r.identity.id), ['42', '43']);
  assert.deepEqual(results.map(r => r.operations.releases.outcome), ['available', 'available']);
  assert.deepEqual(results.map(r => r.operations.releases.value.releases.map(x => [x.id, x.assets.map(a => a.id)])), [
    [['7', ['70', '71']], ['8', ['80', '81']]],
    [['17', ['170', '171']], ['18', ['180', '181']]],
  ]);
});

test('withholds cross-release duplicates in either order',async()=>{
  for(const ids of [[7,8],[8,7]]){
    const {results:[r]}=await run(async u=>u.pathname.endsWith('/project')?Response.json(meta()):u.pathname.endsWith('/releases')?Response.json(ids.map(rel)):u.pathname.endsWith('/assets')?Response.json(u.pathname.includes('/7/') ? [asset(9), {...asset(9),download_count:1}] : [asset(9)]):fallback(u));
    assert.equal(r.operations.releases.outcome,'partial');
    assert.ok(r.operations.releases.value.releases.every(x=>x.assetsState==='partial'&&x.assets.length===0));
  }
});
test('does not attribute an uploaded asset also observed open under another release', async () => {
  const { results: [r] } = await run(async u => {
    if (u.pathname.endsWith('/project')) return Response.json(meta());
    if (u.pathname.endsWith('/releases')) return Response.json([rel(7), rel(8)]);
    if (u.pathname.endsWith('/7/assets')) return Response.json([{ id: 9, state: 'open' }]);
    if (u.pathname.endsWith('/8/assets')) return Response.json([asset(9), asset(10)]);
    return fallback(u);
  });
  const releases = r.operations.releases;
  assert.equal(releases.outcome, 'partial');
  assert.equal(releases.value.releases[0].assetsState, 'partial');
  assert.equal(releases.value.releases[1].assetsState, 'partial');
  assert.deepEqual(releases.value.releases[1].assets.map(x => x.id), ['10']);
});

test('discards the staged release series on a repository rename redirect during asset collection', async () => {
  const paths = [];
  const { results: [r] } = await run(async u => {
    paths.push(u.pathname);
    if (u.pathname.endsWith('/project')) return Response.json(meta());
    if (u.pathname.endsWith('/releases')) return Response.json([rel(7), rel(8), rel(9)]);
    if (u.pathname.endsWith('/8/assets')) return new Response(null, {
      status: 301, headers: { location: '/repos/example/renamed/releases/8/assets?per_page=100' },
    });
    if (u.pathname.endsWith('/assets')) return Response.json([asset(70)]);
    return fallback(u);
  });
  const releases = r.operations.releases;
  assert.equal(releases.outcome, 'unavailable');
  assert.equal(releases.value, null);
  assert.equal(releases.error.kind, 'identity_mismatch');
  assert.ok(paths.includes('/repos/example/project/releases/7/assets'));
  assert.ok(!paths.some(path => path.includes('/renamed/') || path.endsWith('/9/assets')));
});

test('preserves verified partial release results at the request cap',async()=>{
  let calls=0;
  const {results:[r]}=await run(async u=>{
    calls++;
    if(u.pathname.endsWith('/project')) return Response.json(meta());
    if(u.pathname.endsWith('/releases')) return u.searchParams.get('page')==='1'?Response.json(Array.from({length:100},(_,i)=>rel(i+1)),{headers:{link:`<${u.pathname}?page=2>; rel=next`}}):Response.json(Array.from({length:40},(_,i)=>rel(i+101)));
    return fallback(u);
  });
  assert.equal(calls,limits.requests);
  assert.equal(r.operations.releases.outcome,'partial');
  const releases=r.operations.releases.value.releases;
  assert.equal(releases.length,140);
  assert.ok(releases.some(x=>x.assetsState==='available'));
  assert.ok(releases.some(x=>x.assetsState==='unavailable'));
});
