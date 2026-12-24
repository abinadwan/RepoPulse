import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('dashboard fixture is synthetic and contains only public feed fields', async () => {
  const fixture = JSON.parse(await readFile(new URL('../dashboard/feed.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(fixture).sort(), ['datasetKind', 'health', 'repositories', 'schemaVersion']);
  assert.equal(fixture.datasetKind, 'synthetic');
  assert.equal(fixture.schemaVersion, 1);
  assert.deepEqual(Object.keys(fixture.health).sort(), ['freshness', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt', 'latest', 'overall', 'rates']);
  assert.equal(fixture.health.overall, 'degraded');
  assert.equal('coverage' in fixture.health, false);
  assert.equal('publishedRepositoryCount' in fixture.health, false);
  for (const repository of fixture.repositories) {
    assert.deepEqual(Object.keys(repository).sort(), ['daily', 'label']);
    for (const row of repository.daily) assert.deepEqual(Object.keys(row).sort(), ['clones', 'date', 'views']);
  }
});
