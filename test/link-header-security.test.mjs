import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/github/client.mjs';

const clientFor = link => createClient({
  auth: () => 'synthetic-token',
  transport: async () => new Response('[]', { headers: { link } }),
});

test('pagination rejects oversized Link headers', async () => {
  const link = '<https://api.github.com/repos/example/project/releases?per_page=100&page=2>; rel="prev"; title="' + 'a'.repeat(17000) + '"';
  await assert.rejects(clientFor(link).pages('example/project', 'releases'), { kind: 'invalid_response' });
});

test('pagination accepts quoted delimiters and escaped quotes', async () => {
  const link = '<https://api.github.com/repos/example/project/releases?per_page=100&page=2>; title="a,b;c"; rel="prev"';
  assert.deepEqual(await clientFor(link).pages('example/project', 'releases'), []);
});

test('pagination rejects unterminated quoted parameters', async () => {
  const link = '<https://api.github.com/repos/example/project/releases>; rel="prev';
  await assert.rejects(clientFor(link).pages('example/project', 'releases'), { kind: 'invalid_response' });
});
