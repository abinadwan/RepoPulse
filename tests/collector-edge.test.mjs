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
test('withholds cross-release duplicates in either order',async()=>{
  for(const ids of [[7,8],[8,7]]){
    const {results:[r]}=await run(async u=>u.pathname.endsWith('/project')?Response.json(meta()):u.pathname.endsWith('/releases')?Response.json(ids.map(rel)):u.pathname.endsWith('/assets')?Response.json(u.pathname.includes('/7/') ? [asset(9), {...asset(9),download_count:1}] : [asset(9)]):fallback(u));
    assert.equal(r.operations.releases.outcome,'partial');
    assert.ok(r.operations.releases.value.releases.every(x=>x.assetsState==='partial'&&x.assets.length===0));
  }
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
