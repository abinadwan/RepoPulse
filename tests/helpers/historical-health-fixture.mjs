import { deflateRawSync } from 'node:zlib';

export const historicalProducer = {
  id: 42, workflow_id: 451487303, repository: { id: 1489047638, full_name: 'abinadwan/RepoPulse' },
  head_sha: 'a'.repeat(40), path: '.github/workflows/live-pages.yml', head_branch: 'main',
  event: 'schedule', created_at: '2026-01-02T23:00:00.000Z', run_attempt: 1
};

export const historicalEnvelope = JSON.stringify({
  schemaVersion: 1, purpose: 'verified-operational-health',
  context: { repository: 'abinadwan/RepoPulse', repositoryId: 1489047638,
    workflowId: 451487303, runId: 42, attempt: 1, headSha: 'a'.repeat(40) },
  observation: { startedAt: '2026-01-03T00:00:00.000Z', endedAt: '2026-01-03T00:01:00.000Z' },
  health: { asOf: '2026-01-03T00:00:00.000Z', windowStart: '2025-12-04T00:00:00.000Z',
    snapshot: { ageHours: 1 }, served: { ageHours: 2 },
    latest: { collection: 'success', deployment: 'success', pipeline: 'success', completeness: 'complete',
      metrics: { views: { state: 'available', value: 1 }, clones: { state: 'missing', value: null } } },
    freshness: { status: 'fresh', ageHours: 1 },
    rates: { active: 0, collection: { successful: 1, eligible: 1 },
      deployment: { successful: 1, eligible: 1 }, pipeline: { successful: 1, eligible: 1 } } }
}) + '\n';

export function zip(text, entry, { deflate = false, streaming = false } = {}) {
  const body = Buffer.from(text), name = Buffer.from(entry);
  let crc = 0xffffffff;
  for (const byte of body) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(body.length, 22); local.writeUInt16LE(name.length, 26);
  const compressed = deflate ? deflateRawSync(body) : body;
  const descriptor = Buffer.alloc(streaming ? 16 : 0);
  if (streaming) {
    local.writeUInt16LE(8, 6);
    central.writeUInt16LE(8, 8);
    local.fill(0, 14, 26);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc, 4);
    descriptor.writeUInt32LE(compressed.length, 8);
    descriptor.writeUInt32LE(body.length, 12);
  } else {
    local.writeUInt32LE(compressed.length, 18);
  }
  local.writeUInt16LE(deflate ? 8 : 0, 8);
  central.writeUInt16LE(deflate ? 8 : 0, 10);
  const centralAt = local.length + name.length + compressed.length + descriptor.length;
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(body.length, 24);
  central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(centralAt, 16);
  return Buffer.concat([local, name, compressed, descriptor, central, name, end]);
}
