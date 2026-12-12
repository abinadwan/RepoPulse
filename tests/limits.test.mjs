import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient, limits } from '../src/github/client.mjs';
const slug = 'example/project';
const make = (transport, extra = {}) => createClient({ auth: () => 'mock', transport, ...extra });
for (const [status, kind] of [[401,'authentication'],[403,'forbidden'],[404,'inaccessible']]) test(`classifies ${status} without retry`, async () => {
  let calls = 0;
  await assert.rejects(make(async () => { calls++; return new Response('redacted', { status }); }).get(slug,'metadata'), {kind,httpStatus:status});
  assert.equal(calls,1);
});
for (const [status, headers, body, delay] of [[429, {'retry-after':'2'}, '', 2000], [403, {'x-ratelimit-remaining':'0','x-ratelimit-reset':'3'}, '', 3000], [403, {}, JSON.stringify({message:'secondary rate limit'}), 60000]]) test(`honors throttle wait ${delay}`, async () => {
  let time = 0, calls = 0;
  const client = make(async () => ++calls === 1 ? new Response(body,{status,headers}) : Response.json({}), {now:()=>time,sleep:async ms=>{assert.equal(ms,delay);time+=ms;}});
  await client.get(slug,'metadata');
  assert.equal(calls,2);
});
test('defers primary throttling when reset is later than Retry-After', async () => {
  let calls = 0;
  const client = make(async () => {
    calls++;
    return new Response(null, { status: 403, headers: { 'retry-after': '2', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '90' } });
  }, { now: () => 0, sleep: async () => assert.fail('must not retry before reset') });
  await assert.rejects(client.get(slug, 'metadata'), { kind: 'throttled', httpStatus: 403 });
  await assert.rejects(client.get(slug, 'views'), { kind: 'throttled' });
  assert.equal(calls, 1);
});

test('uses the conservative fallback when an exhausted quota reset is stale', async () => {
  let calls = 0, time = 3000;
  const client = make(async () => ++calls === 1
    ? new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2' } })
    : Response.json({}), {
    now: () => time,
    sleep: async ms => { assert.equal(ms, 60000); time += ms; },
  });
  await client.get(slug, 'metadata');
  assert.equal(calls, 2);
});

test('recognizes a primary rate-limit error without timing headers', async () => {
  let calls = 0, time = 0;
  const client = make(async () => ++calls === 1
    ? Response.json({ message: 'API rate limit exceeded for synthetic actor.' }, { status: 403 })
    : Response.json({ id: 42 }), {
    now: () => time,
    sleep: async ms => { assert.equal(ms, 60000); time += ms; },
  });
  assert.deepEqual(await client.get(slug, 'metadata'), { id: 42 });
  assert.equal(calls, 2);
});

test('bare HTTP 429 waits for the conservative fallback before retrying', async () => {
  let time = 0, calls = 0;
  const client = make(async () => ++calls === 1 ? new Response(null, { status: 429 }) : Response.json({}), {
    now: () => time,
    sleep: async ms => { assert.equal(ms, 60000); time += ms; },
  });
  await client.get(slug, 'metadata');
  assert.equal(calls, 2);
});

for (const [label, makeResponse] of [['malformed',()=>new Response('{')],['oversized',()=>new Response('x'.repeat(limits.bytes+1))],['depth',()=>new Response('['.repeat(limits.depth+2)+'0'+']'.repeat(limits.depth+2))],['array',()=>Response.json(Array(limits.array+1).fill(0))]]) test(`rejects ${label} payload`, async () => {
  await assert.rejects(make(async()=>makeResponse()).get(slug,'metadata'),{kind:'invalid_response'});
});
test('bounds pages, detects loops, rejects unexpected query', async () => {
  for (const mode of ['loop','cap','query']) {
    let calls=0;
    const client=make(async url=>{
      calls++;
      const next=mode==='loop'?url.href:mode==='query'?`${url.pathname}?page=2&token=synthetic`:`${url.pathname}?page=${calls+1}`;
      return Response.json([], {headers:{link:`<${next}>; rel="next"`}});
    });
    await assert.rejects(client.pages(slug,'releases'),{kind:mode==='query'?'invalid_response':'incomplete'});
    assert.equal(calls,mode==='cap'?limits.pages:1);
  }
});
test('caps requests and rejects exhausted deadline', async () => {
  let time=0, calls=0;
  const client=make(async()=>{calls++;return Response.json({});},{now:()=>time});
  for(let i=0;i<limits.requests;i++) await client.get(slug,'metadata');
  await assert.rejects(client.get(slug,'metadata'),{kind:'incomplete'});
  assert.equal(calls,limits.requests);
  const other=make(async()=>{throw new Error('must not execute');},{now:()=>time});
  time+=limits.duration;
  await assert.rejects(other.get(slug,'metadata'),{kind:'incomplete'});
});
test('timeouts abort each attempt with no real wait', async () => {
  let calls = 0;
  const client = make(async (_url, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  }, { sleep: async () => {}, schedule: callback => { queueMicrotask(callback); }, unschedule: () => {} });
  await assert.rejects(client.get(slug, 'metadata'), { kind: 'transient' });
  assert.equal(calls, 3);
});
test('only follows pin-bound metadata redirects', async () => {
  for (const pin of ['42','43']) {
    const calls = [];
    const client = make(async url => {
      calls.push(url.pathname);
      return calls.length === 1 ? new Response(null, {status:301, headers:{location:'/repositories/42'}}) : Response.json({id:42});
    });
    if (pin === '42') assert.equal((await client.resolve(slug,pin)).id,42);
    else await assert.rejects(client.resolve(slug,pin),{kind:'identity_mismatch'});
    assert.equal(calls.length,pin === '42' ? 2 : 1);
  }
});
test('parses multi-token Link relations and retries interrupted bodies', async () => {
  let calls = 0;
  const client = make(async url => {
    calls++;
    if (calls === 1) return new Response(new ReadableStream({start(c){c.error(new Error('socket'));}}));
    return url.searchParams.get('page') === '1' ? Response.json([1],{headers:{link:`<${url.pathname}?page=2>; title="a,b"; rel="alternate next"`}}) : Response.json([2]);
  }, {sleep: async () => {}});
  assert.deepEqual(await client.pages(slug,'releases'),[1,2]);
  assert.equal(calls,3);
});
test('retries an interrupted 403 body before classifying its permissions', async () => {
  let calls = 0;
  const client = make(async () => ++calls === 1
    ? new Response(new ReadableStream({ start(controller) { controller.error(new Error('synthetic interruption')); } }), { status: 403 })
    : new Response(null, { status: 403 }), { sleep: async () => {} });
  await assert.rejects(client.get(slug, 'metadata'), { kind: 'forbidden', httpStatus: 403, retryable: false });
  assert.equal(calls, 2);
});

test('retries a transport rejection without exposing its error', async () => {
  let calls=0;
  const client=make(async()=>{calls++;throw new Error('private-response');},{sleep:async()=>{}});
  await assert.rejects(client.get(slug,'metadata'),e=>e.kind==='transient'&&!String(e).includes('private-response'));
  assert.equal(calls,3);
});
