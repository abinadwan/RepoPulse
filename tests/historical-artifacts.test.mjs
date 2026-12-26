import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { historicalEnvelope, historicalProducer as producer, zip } from './helpers/historical-health-fixture.mjs';
import { acquireHistoricalEvidenceArtifact, acquireHistoricalHealth, extractEvidenceZip } from '../src/health/historical-artifacts.mjs';

const filename = 'collection-evidence-42-2.json';
const sha = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const healthTransport = (metadata, body, run = producer, attempt = producer) => async route =>
  route.includes('/artifacts?') ? { status: 200, data: { total_count: 1, artifacts: [metadata] } } :
  route.endsWith('/zip') ? { status: 200, body } :
  route.endsWith('/attempts/1') ? { status: 200, data: attempt } :
  route.endsWith('/runs/42') ? { status: 200, data: run } : { status: 404 };
test('single bounded stored JSON ZIP is extracted, malformed archive refused', () => {
  const archive = zip('{"synthetic":true}\n', filename);
  assert.equal(extractEvidenceZip(archive, filename), '{"synthetic":true}\n');
  assert.equal(extractEvidenceZip(Buffer.concat([archive, archive]), filename), null);
  const corrupt = Buffer.from(archive); corrupt[30 + filename.length] ^= 1;
  assert.equal(extractEvidenceZip(corrupt, filename), null);
  assert.equal(extractEvidenceZip(archive, '../evil.json'), null);
});

test('authenticated exact artifact metadata and archive preserve partial evidence, not verified success', async () => {
  const archive = zip('{"synthetic":true}\n', filename);
  const route = '/repos/abinadwan/RepoPulse/actions/artifacts/77';
  const metadata = { id: 77, name: filename, workflow_run: { id: 42 }, expired: false,
    size_in_bytes: archive.length, digest: sha(archive) };
  const calls = [];
  const transport = async path => { calls.push(path); return path === route ? { status: 200, data: metadata } :
    path === `${route}/zip` ? { status: 200, body: archive } : { status: 404 }; };
  const args = { source: { owner: 'abinadwan', repo: 'RepoPulse' }, context: { runId: 42, attempt: 2 },
    artifactId: 77, transport };
  const result = await acquireHistoricalEvidenceArtifact(args);
  assert.deepEqual(calls, [route, `${route}/zip`]);
  assert.equal(result.state, 'partial');
  assert.equal(result.archiveVerified, true);
  assert.equal(result.evidence, null);
  assert.equal(result.handoff.accepted, false);
  assert.equal((await acquireHistoricalEvidenceArtifact({ ...args, transport: async () => ({ status: 404 }) })).state, 'unknown');
  assert.equal((await acquireHistoricalEvidenceArtifact({ ...args, transport: async path =>
    path === route ? { status: 200, data: { ...metadata, name: 'wrong' } } : { status: 200, body: archive } })).state, 'unknown');
  assert.equal((await acquireHistoricalEvidenceArtifact({ ...args, transport: async path =>
    path === route ? { status: 200, data: metadata } : { status: 200, body: Buffer.alloc(archive.length) } })).state, 'unknown');
});

test('valid retained health envelope is selected and invalid provenance is ignored', async () => {
  const envelope = historicalEnvelope;
  const body = Buffer.from(envelope), metadata = { id: 77, name: 'internal-health-42-1', workflow_run: { id: 42, head_sha: 'a'.repeat(40) }, expired: false, size_in_bytes: body.length, digest: sha(body), created_at: '2026-01-03T01:00:00.000Z' };
  const result = await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00.000Z'), transport: healthTransport(metadata, body) });
  assert.equal(result.state, 'accepted'); assert.equal(result.health.latest.deployment, 'success');
  const qualified = await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00.000Z'), transport: healthTransport(metadata, body,
    { ...producer, path: 'abinadwan/RepoPulse/.github/workflows/live-pages.yml@refs/heads/main' },
    { ...producer, path: 'abinadwan/RepoPulse/.github/workflows/live-pages.yml@refs/heads/main' }) });
  assert.equal(qualified.state, 'accepted');
  for (const [run, attempt] of [
    [{ ...producer, workflow_id: 123456 }, producer],
    [producer, { ...producer, workflow_id: 123456 }],
    [producer, { ...producer, run_attempt: 2 }],
    [producer, { ...producer, head_sha: 'b'.repeat(40) }]
  ]) assert.equal((await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00.000Z'),
    transport: healthTransport(metadata, body, run, attempt) })).state, 'unknown');
  const bad = await acquireHistoricalHealth({ currentRunId: 99, transport: healthTransport({ ...metadata, workflow_run: { id: 99 } }, body) });
  assert.equal(bad.state, 'unknown');
});

test('retained health ZIP uses the uploaded internal-health.json entry name', async () => {
  const envelope = historicalEnvelope;
  const archive = zip(envelope, 'internal-health.json', { deflate: true, streaming: true }), metadata = { id: 78, name: 'internal-health-42-1', workflow_run: { id: 42, head_sha: 'a'.repeat(40) }, expired: false, size_in_bytes: archive.length, digest: sha(archive), created_at: '2026-01-03T01:00:00.000Z' };
  const result = await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00.000Z'), transport: healthTransport(metadata, archive) });
  assert.equal(result.state, 'accepted');
});

const seconds = '2026-01-03T00:00:00Z';
const milliseconds = '2026-01-03T00:00:00.000Z';
for (const [description, runTime, attemptTime, expected] of [
  ['equivalent seconds and milliseconds', seconds, milliseconds, 'accepted'],
  ['equivalent milliseconds and seconds', milliseconds, seconds, 'accepted'],
  ['identical invalid calendar dates', '2026-02-30T00:00:00Z', '2026-02-30T00:00:00Z', 'unknown'],
  ['identical missing timestamps', undefined, undefined, 'unknown'],
  ['an invalid attempt timestamp', seconds, '2026-01-03T00:00:00.0Z', 'unknown'],
  ['attempt creation predating logical creation', milliseconds, '2026-01-02T23:59:59.999Z', 'unknown'],
  ['distinct first-attempt creation', seconds, '2026-01-03T00:00:01Z', 'accepted']
]) {
  test(`historical health handles ${description}`, async () => {
    const body = zip(historicalEnvelope, 'internal-health.json', { deflate: true });
    const metadata = { id: 78, name: 'internal-health-42-1', workflow_run: { id: 42, head_sha: producer.head_sha },
      expired: false, size_in_bytes: body.length, digest: sha(body), created_at: '2026-01-03T01:00:00.000Z' };
    const result = await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00Z'),
      transport: healthTransport(metadata, body, { ...producer, created_at: runTime },
        { ...producer, created_at: attemptTime }) });
    assert.equal(result.state, expected);
  });
}

test('attempt and artifact-name mismatches are rejected', async () => {
  const result = await acquireHistoricalHealth({ currentRunId: 99, transport: async route => route.includes('?') ? { status: 200, data: { artifacts: [{ id: 77, name: 'internal-health-42-2', workflow_run: { id: 42, repository_id: 1, workflow_id: 2, head_sha: 'a'.repeat(40), run_attempt: 2 }, expired: false, size_in_bytes: 1, digest: 'sha256:' + '0'.repeat(64), created_at: '2026-01-03T01:00:00.000Z' }] } } : { status: 200, body: Buffer.from('{}') } });
  assert.equal(result.state, 'unknown');
});

test('matching envelope and artifact from unapproved workflow are rejected', async () => {
  const health = { asOf: '2026-01-03T00:00:00.000Z', windowStart: '2025-12-04T00:00:00.000Z', snapshot: { ageHours: 1 }, served: { ageHours: 2 }, latest: { collection: 'success', deployment: 'success', pipeline: 'success', completeness: 'complete', metrics: { views: { state: 'available', value: 1 }, clones: { state: 'missing', value: null } } }, freshness: { status: 'fresh', ageHours: 1 }, rates: { active: 0, collection: { successful: 1, eligible: 1 }, deployment: { successful: 1, eligible: 1 }, pipeline: { successful: 1, eligible: 1 } } };
  const sha40 = 'a'.repeat(40);
  const body = Buffer.from(JSON.stringify({ schemaVersion: 1, purpose: 'verified-operational-health', context: { repository: 'abinadwan/RepoPulse', repositoryId: 1489047638, workflowId: 123456, runId: 42, attempt: 1, headSha: sha40 }, observation: { startedAt: '2026-01-03T00:00:00.000Z', endedAt: '2026-01-03T00:01:00.000Z' }, health }));
  const metadata = { id: 77, name: 'internal-health-42-1', workflow_run: { id: 42, repository_id: 1489047638, workflow_id: 123456, run_attempt: 1, head_sha: sha40 }, expired: false, size_in_bytes: body.length, digest: sha(body), created_at: '2026-01-03T01:00:00.000Z' };
  const result = await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00.000Z'), transport: async route => route.includes('/artifacts?') ? { status: 200, data: { total_count: 1, artifacts: [metadata] } } : route.endsWith('/zip') ? { status: 200, body } : { status: 200, data: { id: 42, run_attempt: 1, repository: { id: 1489047638, full_name: 'abinadwan/RepoPulse' }, workflow_id: 123456, head_sha: sha40, path: '.github/workflows/other.yml', head_branch: 'main', event: 'schedule' } } });
  assert.equal(result.state, 'unknown');
});

test('compressed evidence requires exact sizes, descriptor, CRC and a bounded single entry', () => {
  const text = '{"synthetic":true}';
  assert.equal(extractEvidenceZip(zip(text, filename, { deflate: true }), filename), text);
  const streaming = zip(text, filename, { deflate: true, streaming: true });
  assert.equal(extractEvidenceZip(streaming, filename), text);
  const end = streaming.length - 22;
  const central = streaming.readUInt32LE(end + 16);
  for (const mutate of [
    bytes => { bytes[central - 12] ^= 1; },
    bytes => { bytes[central - 1] ^= 1; },
    bytes => { bytes[30 + filename.length] ^= 1; },
    bytes => { bytes.writeUInt16LE(2, end + 10); },
    bytes => { bytes.writeUInt16LE(1, central + 8); },
  ]) {
    const corrupt = Buffer.from(streaming);
    mutate(corrupt);
    assert.equal(extractEvidenceZip(corrupt, filename), null);
  }
  assert.equal(extractEvidenceZip(zip('x'.repeat(8193), filename, { deflate: true, streaming: true }), filename), null);
  // A false low declared expansion must still hit the runtime inflation cap.
  const oversized = zip('x'.repeat(8193), filename, { deflate: true, streaming: true });
  const offset = oversized.readUInt32LE(oversized.length - 6);
  oversized.writeUInt32LE(128, offset - 4);
  oversized.writeUInt32LE(128, offset + 24);
  assert.equal(extractEvidenceZip(oversized, filename), null);
});
