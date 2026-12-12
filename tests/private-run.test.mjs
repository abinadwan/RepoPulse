import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runPrivate } from '../src/automation/private-run.mjs';

const valid = JSON.stringify({ schemaVersion: 1, repositories: [{ owner: 'example', repo: 'project', expectedId: '42', enabled: true }] });
const environment = { REPOPULSE_GITHUB_TOKEN: 'synthetic-collection-marker', REPOPULSE_STORAGE_TOKEN: 'synthetic-storage-marker', REPOPULSE_TARGETS_JSON: valid, REPOPULSE_STORAGE_REPOSITORY: 'example/private-metrics', REPOPULSE_STORAGE_REPOSITORY_ID: '4123', REPOPULSE_STORAGE_BRANCH: 'data/archive+#1' };
for (const [code, overrides, directory] of [
  ['missing_targets', { REPOPULSE_TARGETS_JSON: '' }, '.'],
  ['missing_collection_token', { REPOPULSE_GITHUB_TOKEN: '' }, '.'],
  ['missing_storage_token', { REPOPULSE_STORAGE_TOKEN: '' }, '.'],
  ['invalid_collection_token', { REPOPULSE_GITHUB_TOKEN: 'synthetic invalid' }, '.'],
  ['invalid_storage_token', { REPOPULSE_STORAGE_TOKEN: 'synthetic invalid' }, '.'],
  ['credentials_not_separate', { REPOPULSE_STORAGE_TOKEN: environment.REPOPULSE_GITHUB_TOKEN }, '.'],
  ['invalid_targets', { REPOPULSE_TARGETS_JSON: '{synthetic-private-marker' }, '.'],
  ['invalid_targets', { REPOPULSE_TARGETS_JSON: '{"schemaVersion":2,"repositories":[]}' }, '.'],
  ['invalid_storage_destination', { REPOPULSE_STORAGE_REPOSITORY: undefined }, '.'],
  ['invalid_storage_destination', { REPOPULSE_STORAGE_REPOSITORY_ID: undefined }, '.'],
  ['invalid_storage_destination', { REPOPULSE_STORAGE_BRANCH: undefined }, '.'],
  ['invalid_storage_destination', { REPOPULSE_STORAGE_REPOSITORY: 'example/../synthetic-private-marker' }, '.'],
  ['invalid_storage_destination', { REPOPULSE_STORAGE_REPOSITORY_ID: '4.123e3' }, '.'],
  ['invalid_storage_destination', { REPOPULSE_STORAGE_REPOSITORY_ID: '9007199254740992' }, '.'],
  ['invalid_storage_destination', { REPOPULSE_STORAGE_BRANCH: 'refs/heads/main' }, '.'],
  ['history_directory_unusable', {}, fileURLToPath(import.meta.url)],
]) test(`private preflight reports ${code} before any storage access`, async () => {
  let contacted = false;
  const messages = [];
  assert.equal(await runPrivate({ args: [directory], env: { ...environment, ...overrides }, output: assert.fail, report: message => messages.push(JSON.parse(message)), storageFactory: () => { contacted = true; } }), 1);
  assert.equal(contacted, false);
  assert.deepEqual(messages, [{ status: 'failed', stage: 'preflight', code }]);
});

test('passes explicit storage identity and credentials only to their intended consumers', async () => {
  const env = { ...environment };
  let received, collectionToken;
  assert.equal(await runPrivate({
    args: ['.'], env, output: () => {}, report: assert.fail,
    storageFactory: (_, options) => { received = options; return { restore: async () => 'revision', save: async () => {} }; },
    collect: async (_, __, { collector }) => {
      assert.equal(env.REPOPULSE_STORAGE_TOKEN, undefined);
      collectionToken = collector.auth();
      return { available: 6, partial: 0, unavailable: 0 };
    },
  }), 0);
  assert.deepEqual(received, { token: 'synthetic-storage-marker', repository: 'example/private-metrics', repositoryId: 4123, branch: 'data/archive+#1' });
  assert.equal(collectionToken, 'synthetic-collection-marker');
});

for (const [stage, code] of [['restore', 'restore_failed'], ['collect', 'collection_failed'], ['save', 'save_failed']]) test(`private runner redacts the ${stage} failure`, async () => {
  const calls = [], messages = [];
  const step = (name, result) => async () => { calls.push(name); if (name === stage) throw Error('synthetic-private-marker'); return result; };
  assert.equal(await runPrivate({ args: ['.'], env: { ...environment }, output: assert.fail, report: message => messages.push(JSON.parse(message)), storageFactory: () => ({ restore: step('restore', 'revision'), save: step('save') }), collect: step('collect', { available: 6, partial: 0, unavailable: 0 }) }), 1);
  assert.deepEqual(calls, ['restore', 'collect', 'save'].slice(0, ['restore', 'collect', 'save'].indexOf(stage) + 1));
  assert.deepEqual(messages, [{ status: 'failed', stage, code }]);
});
