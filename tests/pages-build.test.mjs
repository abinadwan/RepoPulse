import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildSyntheticPages } from '../src/automation/pages.mjs';

test('packages only the dashboard, analytics module, and tracked synthetic feed into a fresh directory', async t => {
  const root = await mkdtemp(join(tmpdir(), 'repopulse-pages-'));
  t.after(() => rm(root, { recursive: true }));
  const output = join(root, 'site');
  await buildSyntheticPages(output);
  assert.deepEqual((await readdir(output)).sort(), ['LICENSE', 'feed.json', 'index.html', 'traffic-analytics.mjs']);
  assert.deepEqual(await readFile(join(output, 'LICENSE')), await readFile(new URL('../LICENSE', import.meta.url)));
  assert.deepEqual(await readFile(join(output, 'traffic-analytics.mjs')), await readFile(new URL('../dashboard/traffic-analytics.mjs', import.meta.url)));
  assert.equal(JSON.parse(await readFile(join(output, 'feed.json'), 'utf8')).datasetKind, 'synthetic');
  await assert.rejects(buildSyntheticPages(output), { code: 'EEXIST' });
});
