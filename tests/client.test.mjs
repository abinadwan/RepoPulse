import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';

const load = async () => {
  const modules = await readdir(new URL('../src/github/', import.meta.url));
  assert.ok(modules.includes('client.mjs'), 'GitHub transport contract must exist');
  return import('../src/github/client.mjs');
};
const options = transport => ({ transport, auth: () => 'synthetic-token', sleep: async () => {}, now: () => 0 });

test('fixed-origin GET using manual redirects', async () => {
  const { createClient } = await load();
  const client = createClient(options(async (url, init) => {
    assert.equal(String(url), 'https://api.github.com/repos/example/project');
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers.Authorization, 'Bearer synthetic-token');
    return Response.json({ id: 42 });
  }));
  assert.deepEqual(await client.get('example/project', 'metadata'), { id: 42 });
});

test('rejects foreign redirect before forwarding credentials', async () => {
  const { createClient } = await load();
  let calls = 0;
  const client = createClient(options(async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: 'https://example.invalid/' } });
  }));
  await assert.rejects(client.get('example/project', 'metadata'), { kind: 'invalid_response' });
  assert.equal(calls, 1);
});

test('retries transient failures only three times and omits response text', async () => {
  const { createClient } = await load();
  let calls = 0;
  const client = createClient(options(async () => {
    calls++;
    return new Response('synthetic-token', { status: 503 });
  }));
  await assert.rejects(client.get('example/project', 'metadata'), error => error.kind === 'transient' && !JSON.stringify(error).includes('synthetic-token'));
  assert.equal(calls, 3);
});
