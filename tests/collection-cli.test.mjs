import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const preload = new URL('./helpers/collection-cli-fetch.mjs', import.meta.url).href;
const cli = fileURLToPath(new URL('../src/automation/run.mjs', import.meta.url));

function invoke(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), 'repopulse-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'outputs');
  const env = {
    ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot }),
    FIXTURE_SCENARIO: scenario, MODE: 'collect', RUNNER_TEMP: dir,
    GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: 'abinadwan/RepoPulse',
    GITHUB_REPOSITORY_ID: '21', GITHUB_RUN_ID: '101', GITHUB_RUN_ATTEMPT: '2', GITHUB_JOB: 'collect',
    GITHUB_WORKFLOW_REF: 'abinadwan/RepoPulse/.github/workflows/live-pages.yml@refs/heads/main',
    GITHUB_SHA: 'a'.repeat(40), GITHUB_OUTPUT: output, GITHUB_TOKEN: 'synthetic-native-token',
    REPOPULSE_GITHUB_TOKEN: 'synthetic-collector-token',
    REPOPULSE_TARGETS_JSON: JSON.stringify({ schemaVersion: 1, repositories: [
      { owner: 'Example', repo: 'App', expectedId: '42', enabled: true, publishFrom: '2025-01-01' }
    ] })
  };
  const child = spawnSync(process.execPath, ['--import', preload, cli, 'run'],
    { env, encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (child.error) throw child.error;
  const trace = join(dir, 'requests.json');
  assert.ok(existsSync(trace), child.stderr);
  const { requests, unexpected } = JSON.parse(readFileSync(trace, 'utf8'));
  assert.deepEqual(unexpected, []);
  const feedPath = join(dir, 'feed-101-2.json');
  const recordPath = join(dir, 'collection-persistence.json');
  return { status: child.status, stderr: child.stderr.trim(), requests,
    outputs: existsSync(output) ? readFileSync(output, 'utf8') : '',
    feed: existsSync(feedPath) ? readFileSync(feedPath, 'utf8') : null,
    persistence: existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, 'utf8')) : null };
}

for (const scenario of ['list-unavailable', 'redirect-oversized', 'unsafe-redirect']) {
  test(`collection CLI persists and emits a digest-bound feed when history is optional: ${scenario}`, t => {
    const result = invoke(t, scenario);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.ok(result.requests.some(([, , path]) => path.endsWith('/actions/artifacts')));
    assert.equal(result.requests.some(([, host]) => host === 'synthetic.blob.core.windows.net'),
      scenario === 'redirect-oversized');
    assert.ok(result.requests.some(([method]) => method === 'PATCH'));
    assert.match(result.outputs, /^collection-job-id=991\nworkflow-id=81\n/m);
    assert.equal(result.persistence.wrote, true);
    assert.equal(result.persistence.revision, result.persistence.readbackRevision);
    assert.ok(result.outputs.includes(`revision=${result.persistence.revision}\n`));
    const digest = createHash('sha256').update(result.feed).digest('hex');
    assert.ok(result.outputs.includes(`digest=${digest}\n`));
    assert.equal(JSON.parse(result.feed).health.latest.deployment, 'unknown');
  });
}

test('collection CLI publishes verified historical health from a redirected Deflate archive', t => {
  const result = invoke(t, 'redirect-valid');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.requests.some(([, host]) => host === 'synthetic.blob.core.windows.net'));
  assert.ok(result.requests.some(([, , path]) => path.endsWith('/runs/42/attempts/1')));
  const health = JSON.parse(result.feed).health;
  assert.deepEqual(health.latest, { collection: 'unknown', deployment: 'unknown', pipeline: 'unknown' },
    'an active producer cannot relabel its archived predecessor as its own completed deployment');
  assert.equal(health.overall, 'unknown');
  assert.equal(health.statusObservedAt, null);
  assert.equal(health.freshness, 'unknown');
  assert.deepEqual(health.rates, { collection: null, deployment: null, pipeline: null });
});

test('collection CLI rejects invalid mandatory job identity before history or state access', t => {
  const result = invoke(t, 'wrong-attempt');
  assert.equal(result.status, 1);
  assert.equal(result.stderr, 'Collection or storage refused [collection-identity]');
  assert.equal(result.outputs, '');
  assert.equal(result.feed, null);
  assert.equal(result.persistence, null);
  assert.ok(result.requests.every(([method, host, path]) =>
    method === 'GET' && host === 'api.github.com' && !path.includes('/git/') && !path.includes('/actions/artifacts')));
});

test('collection CLI refuses publication when mandatory persistence readback fails', t => {
  const result = invoke(t, 'bad-readback');
  assert.equal(result.status, 1);
  assert.equal(result.stderr, 'Collection or storage refused [collect-and-persist]');
  assert.doesNotMatch(result.stderr, /synthetic|Error:|https:/);
  assert.ok(result.requests.some(([method]) => method === 'PATCH'));
  assert.equal(result.persistence, null);
  assert.equal(result.feed, null);
  assert.doesNotMatch(result.outputs, /digest=|revision=|proof=/);
});

test('collection CLI saves valid observations but withholds the feed when mandatory traffic is incomplete', t => {
  const result = invoke(t, 'partial-traffic');
  assert.equal(result.status, 2);
  assert.equal(result.persistence.wrote, true);
  assert.equal(result.feed, null);
  assert.doesNotMatch(result.outputs, /digest=|revision=|proof=/);
});
