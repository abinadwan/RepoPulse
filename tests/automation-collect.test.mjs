import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectPrivate } from '../src/automation/collect.mjs';
import { readHistory } from '../src/history/store.mjs';

test('automation persists history and reports only operation totals', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'repopulse-automation-'));
  t.after(() => rm(dir, { recursive: true }));
  const root = await realpath(dir);
  const config = join(root, 'config.json');
  await writeFile(config, JSON.stringify({ schemaVersion: 1, repositories: [{ owner: 'example', repo: 'project', expectedId: '42', enabled: true }] }));
  const totals = await collectPrivate(root, config, { datasetKind: 'synthetic', collector: {
    auth: () => 'fixture', now: () => Date.parse('2026-01-03T01:00:00Z'),
    transport: async url => {
      if (url.pathname.endsWith('/project')) return Response.json({ id: 42, full_name: 'example/project', node_id: 'fixture', private: true, stargazers_count: 0, forks_count: 0, subscribers_count: 0 });
      if (url.pathname.endsWith('/views')) return new Response('private fixture detail', { status: 404 });
      if (url.pathname.endsWith('/clones')) return Response.json({ count: 0, uniques: 0, clones: [] });
      return Response.json([]);
    },
  } });
  assert.deepEqual(totals, { available: 5, partial: 0, unavailable: 1 });
  assert.equal((await readHistory(root)).repositories['42'].health.views.error.kind, 'inaccessible');
});
