import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { acquireHistoricalEvidenceArtifact, acquireHistoricalHealth, extractEvidenceZip } from '../src/health/historical-artifacts.mjs';

const filename = 'collection-evidence-42-2.json';
const sha = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const producer = { id: 42, workflow_id: 451487303, repository: { id: 1489047638, full_name: 'abinadwan/RepoPulse' },
  head_sha: 'a'.repeat(40), path: '.github/workflows/live-pages.yml', head_branch: 'main',
  event: 'schedule', created_at: '2026-01-02T23:00:00.000Z', run_attempt: 1 };
const healthTransport = (metadata, body, run = producer, attempt = producer) => async route =>
  route.includes('/artifacts?') ? { status: 200, data: { artifacts: [metadata] } } :
  route.endsWith('/zip') ? { status: 200, body } :
  route.endsWith('/attempts/1') ? { status: 200, data: attempt } :
  route.endsWith('/runs/42') ? { status: 200, data: run } : { status: 404 };
function zip(text, entry = filename) {
  const body = Buffer.from(text), name = Buffer.from(entry);
  let crc = 0xffffffff;
  for (const byte of body) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(body.length, 22); local.writeUInt16LE(name.length, 26);
  const centralAt = local.length + name.length + body.length;
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20); central.writeUInt32LE(body.length, 24);
  central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(centralAt, 16);
  return Buffer.concat([local, name, body, central, name, end]);
}

test('single bounded stored JSON ZIP is extracted, malformed archive refused', () => {
  const archive = zip('{"synthetic":true}\n');
  assert.equal(extractEvidenceZip(archive, filename), '{"synthetic":true}\n');
  assert.equal(extractEvidenceZip(Buffer.concat([archive, archive]), filename), null);
  const corrupt = Buffer.from(archive); corrupt[30 + filename.length] ^= 1;
  assert.equal(extractEvidenceZip(corrupt, filename), null);
  assert.equal(extractEvidenceZip(archive, '../evil.json'), null);
});

test('authenticated exact artifact metadata and archive preserve partial evidence, not verified success', async () => {
  const archive = zip('{"synthetic":true}\n');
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
  const health = { asOf: '2026-01-03T00:00:00.000Z', windowStart: '2025-12-04T00:00:00.000Z',
    snapshot: { ageHours: 1 }, served: { ageHours: 2 }, latest: { collection: 'success', deployment: 'success', pipeline: 'success', completeness: 'complete', metrics: { views: { state: 'available', value: 1 }, clones: { state: 'missing', value: null } } },
    freshness: { status: 'fresh', ageHours: 1 }, rates: { active: 0, collection: { successful: 1, eligible: 1 }, deployment: { successful: 1, eligible: 1 }, pipeline: { successful: 1, eligible: 1 } } };
  const envelope = JSON.stringify({ schemaVersion: 1, purpose: 'verified-operational-health', context: { repository: 'abinadwan/RepoPulse', repositoryId: 1489047638, workflowId: 451487303, runId: 42, attempt: 1, headSha: 'a'.repeat(40) }, observation: { startedAt: '2026-01-03T00:00:00.000Z', endedAt: '2026-01-03T00:01:00.000Z' }, health }) + '\n';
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
  const health = { asOf: '2026-01-03T00:00:00.000Z', windowStart: '2025-12-04T00:00:00.000Z', snapshot: { ageHours: 1 }, served: { ageHours: 2 }, latest: { collection: 'success', deployment: 'success', pipeline: 'success', completeness: 'complete', metrics: { views: { state: 'available', value: 1 }, clones: { state: 'missing', value: null } } }, freshness: { status: 'fresh', ageHours: 1 }, rates: { active: 0, collection: { successful: 1, eligible: 1 }, deployment: { successful: 1, eligible: 1 }, pipeline: { successful: 1, eligible: 1 } } };
  const envelope = JSON.stringify({ schemaVersion: 1, purpose: 'verified-operational-health', context: { repository: 'abinadwan/RepoPulse', repositoryId: 1489047638, workflowId: 451487303, runId: 42, attempt: 1, headSha: 'a'.repeat(40) }, observation: { startedAt: '2026-01-03T00:00:00.000Z', endedAt: '2026-01-03T00:01:00.000Z' }, health }) + '\n';
  const archive = zip(envelope, 'internal-health.json'), metadata = { id: 78, name: 'internal-health-42-1', workflow_run: { id: 42, head_sha: 'a'.repeat(40) }, expired: false, size_in_bytes: archive.length, digest: sha(archive), created_at: '2026-01-03T01:00:00.000Z' };
  const result = await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00.000Z'), transport: healthTransport(metadata, archive) });
  assert.equal(result.state, 'accepted');
});

test('attempt and artifact-name mismatches are rejected', async () => {
  const result = await acquireHistoricalHealth({ currentRunId: 99, transport: async route => route.includes('?') ? { status: 200, data: { artifacts: [{ id: 77, name: 'internal-health-42-2', workflow_run: { id: 42, repository_id: 1, workflow_id: 2, head_sha: 'a'.repeat(40), run_attempt: 2 }, expired: false, size_in_bytes: 1, digest: 'sha256:' + '0'.repeat(64), created_at: '2026-01-03T01:00:00.000Z' }] } } : { status: 200, body: Buffer.from('{}') } });
  assert.equal(result.state, 'unknown');
});

test('matching envelope and artifact from unapproved workflow are rejected', async () => {
  const health = { asOf: '2026-01-03T00:00:00.000Z', windowStart: '2025-12-04T00:00:00.000Z', snapshot: { ageHours: 1 }, served: { ageHours: 2 }, latest: { collection: 'success', deployment: 'success', pipeline: 'success', completeness: 'complete', metrics: { views: { state: 'available', value: 1 }, clones: { state: 'missing', value: null } } }, freshness: { status: 'fresh', ageHours: 1 }, rates: { active: 0, collection: { successful: 1, eligible: 1 }, deployment: { successful: 1, eligible: 1 }, pipeline: { successful: 1, eligible: 1 } } };
  const sha40 = 'a'.repeat(40);
  const body = Buffer.from(JSON.stringify({ schemaVersion: 1, purpose: 'verified-operational-health', context: { repository: 'abinadwan/RepoPulse', repositoryId: 1489047638, workflowId: 123456, runId: 42, attempt: 1, headSha: sha40 }, observation: { startedAt: '2026-01-03T00:00:00.000Z', endedAt: '2026-01-03T00:01:00.000Z' }, health }));
  const metadata = { id: 77, name: 'internal-health-42-1', workflow_run: { id: 42, repository_id: 1489047638, workflow_id: 123456, run_attempt: 1, head_sha: sha40 }, expired: false, size_in_bytes: body.length, digest: sha(body), created_at: '2026-01-03T01:00:00.000Z' };
  const result = await acquireHistoricalHealth({ currentRunId: 99, now: () => Date.parse('2026-01-04T00:00:00.000Z'), transport: async route => route.includes('/artifacts?') ? { status: 200, data: { artifacts: [metadata] } } : route.endsWith('/zip') ? { status: 200, body } : { status: 200, data: { id: 42, run_attempt: 1, repository: { id: 1489047638, full_name: 'abinadwan/RepoPulse' }, workflow_id: 123456, head_sha: sha40, path: '.github/workflows/other.yml', head_branch: 'main', event: 'schedule' } } });
  assert.equal(result.state, 'unknown');
});
