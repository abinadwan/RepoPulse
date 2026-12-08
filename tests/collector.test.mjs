import test from 'node:test';
import assert from 'node:assert/strict';
import { collect } from '../src/github/collector.mjs';
const meta = { id: 42, node_id: 'synthetic', full_name: 'example/project', private: true, stargazers_count: 2, forks_count: 0, subscribers_count: 3 };
const config = { schemaVersion: 1, repositories: [{ owner: 'example', repo: 'project', expectedId: '42', enabled: true }] };
const release = { id: 7, node_id: 'synthetic', tag_name: 'v1', name: null, draft: false, prerelease: true, published_at: '2026-01-01T00:00:00Z' };
const asset = { id: 8, node_id: 'synthetic', name: 'bundle.zip', state: 'uploaded', download_count: 0 };
const options = handler => ({ now: () => Date.parse('2026-01-03T10:00:00Z'), auth: () => 'synthetic', transport: async url => handler(url.pathname, url) });
function fixture(path) {
  if (path.endsWith('/traffic/views')) return Response.json({ count: 0, uniques: 0, views: [{ timestamp: '2026-01-02T00:00:00Z', count: 0, uniques: 0 }] });
  if (path.endsWith('/traffic/clones')) return Response.json({ count: 0, uniques: 0, clones: [] });
  if (path.endsWith('/referrers')) return Response.json([{ referrer: 'example.net', count: 1, uniques: 1 }]);
  if (path.endsWith('/paths')) return Response.json([{ path: '/example/project?ignored=yes', title: 'discarded', count: 1, uniques: 1 }]);
  if (path.endsWith('/releases')) return Response.json([release, { ...release, id: 9, draft: true }]);
  if (path.endsWith('/assets')) return Response.json([asset]);
  return Response.json({ ...meta, temp_clone_token: 'not-to-be-copied' });
}
test('normalizes all seven GitHub endpoints', async () => {
  const { results: [result] } = await collect(config, options(fixture));
  assert.equal(result.identity.id, '42');
  const o = result.operations;
  assert.ok(Object.values(o).every(x => x.outcome === 'available'));
  assert.equal(o.metadata.value.subscribers, 3);
  assert.equal(o.views.value[0].value.count, 0);
  assert.deepEqual(o.clones.value, []);
  assert.equal(o.referrers.value.items[0].label, 'example.net');
  assert.equal(o.paths.value.items[0].path, '/example/project');
  assert.equal(o.releases.value.releases.length, 1);
  assert.equal(o.releases.value.releases[0].assets[0].downloads, 0);
  assert.equal(o.releases.value.releases[0].prerelease, true);
  assert.doesNotMatch(JSON.stringify(result), /not-to-be-copied|discarded/);
});
test('failed final identity check discards staged views', async () => {
  let bad = false;
  const { results: [result] } = await collect(config, options(path => {
    if (path.endsWith('/views')) { bad = true; return fixture(path); }
    if (path.endsWith('/project') && bad) { bad = false; return Response.json({ ...meta, id: 999 }); }
    return fixture(path);
  }));
  assert.equal(result.operations.views.error.kind, 'identity_mismatch');
  assert.equal(result.operations.views.value, null);
  assert.equal(result.operations.clones.outcome, 'available');
});
test('asset pagination cannot switch releases', async () => {
  const { results: [result] } = await collect(config, options(path => path.endsWith('/assets') ? Response.json([asset], { headers: { link: '</repos/example/project/releases/99/assets?page=2>; rel="next"' } }) : fixture(path)));
  const r = result.operations.releases;
  assert.equal(r.outcome, 'partial');
  assert.equal(r.value.releases[0].assets, null);
  assert.equal(r.value.releases[0].error.kind, 'invalid_response');
});
