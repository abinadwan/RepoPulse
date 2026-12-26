import { createHash } from 'node:crypto';
import { evidenceFilename, validateEvidence } from '../automation/evidence-handoff.mjs';
import { canonicalDigest } from '../automation/b5-rehearsal.mjs';
import { validateHealthResult } from './calculate.mjs';

const positive = n => Number.isSafeInteger(n) && n > 0;
const digest = value => canonicalDigest(value) !== null;
const hash = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const APPROVED_REPOSITORY_ID = 1489047638;
const APPROVED_WORKFLOW_ID = 451487303;
const APPROVED_WORKFLOW_PATH = '.github/workflows/live-pages.yml';

// Only stored (method 0), single-file ZIP archives are supported. Reject ambiguous
// archives, data descriptors, ZIP64, paths, trailing bytes and oversized entries.
export function extractEvidenceZip(bytes, filename, maxBytes = 65536) {
  if (!Buffer.isBuffer(bytes) || bytes.length > maxBytes || bytes.length < 30 ||
      bytes.readUInt32LE(0) !== 0x04034b50 || !/^[a-z0-9-]+\.json$/.test(filename)) return null;
  const flags = bytes.readUInt16LE(6), method = bytes.readUInt16LE(8);
  const compressed = bytes.readUInt32LE(18), expanded = bytes.readUInt32LE(22);
  const nameLength = bytes.readUInt16LE(26), extraLength = bytes.readUInt16LE(28);
  const start = 30 + nameLength + extraLength, end = start + compressed;
  if (flags !== 0 || method !== 0 || compressed !== expanded || compressed > 8192 ||
      start > bytes.length || end > bytes.length || bytes.subarray(30, 30 + nameLength).toString('utf8') !== filename ||
      bytes.subarray(30 + nameLength, start).length !== 0 || end + 46 > bytes.length ||
      bytes.readUInt32LE(end) !== 0x02014b50 || bytes.readUInt16LE(end + 8) !== 0 ||
      bytes.readUInt16LE(end + 10) !== 0 || bytes.readUInt16LE(end + 12) !== 0 ||
      bytes.readUInt32LE(end + 16) !== bytes.readUInt32LE(14) ||
      bytes.readUInt32LE(end + 20) !== compressed || bytes.readUInt32LE(end + 24) !== expanded ||
      bytes.readUInt16LE(end + 28) !== nameLength || bytes.readUInt16LE(end + 30) !== 0 ||
      bytes.readUInt16LE(end + 32) !== 0 || bytes.readUInt16LE(end + 34) !== 0 ||
      bytes.readUInt32LE(end + 42) !== 0) return null;
  const centralEnd = end + 46 + nameLength;
  if (centralEnd + 22 !== bytes.length || bytes.subarray(end + 46, centralEnd).toString('utf8') !== filename ||
      bytes.readUInt32LE(centralEnd) !== 0x06054b50 || bytes.readUInt16LE(centralEnd + 4) !== 0 ||
      bytes.readUInt16LE(centralEnd + 6) !== 0 || bytes.readUInt16LE(centralEnd + 8) !== 1 ||
      bytes.readUInt16LE(centralEnd + 10) !== 1 || bytes.readUInt32LE(centralEnd + 12) !== centralEnd - end ||
      bytes.readUInt32LE(centralEnd + 16) !== end || bytes.readUInt16LE(centralEnd + 20) !== 0) return null;
  const content = bytes.subarray(start, end);
  // CRC32 is an integrity check, not authentication; authentication belongs to
  // the externally obtained metadata digest and authenticated transport.
  let crc = 0xffffffff;
  for (const octet of content) {
    crc ^= octet;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  if (((crc ^ 0xffffffff) >>> 0) !== bytes.readUInt32LE(14)) return null;
  const text = content.toString('utf8');
  return Buffer.from(text, 'utf8').equals(content) ? text : null;
}

// The caller injects an authenticated, read-only Actions transport returning
// {status, data} for metadata or {status, body: Buffer} for the ZIP. The route
// is constructed here, never from untrusted metadata. No producer assertions
// or artifact listings alone establish a verified historical collection.
export async function acquireHistoricalEvidenceArtifact({ source, context, artifactId, transport,
  budgets = {} }) {
  const unknown = { state: 'unknown', archiveVerified: false, handoff: { accepted: false, verified: false }, evidence: null };
  if (source?.owner !== 'abinadwan' || source.repo !== 'RepoPulse' || !positive(context?.runId) ||
      !positive(context?.attempt) || !positive(artifactId) || typeof transport !== 'function') return unknown;
  const maxBytes = budgets.maxBytes ?? 65536, maxDurationMs = budgets.maxDurationMs ?? 10000;
  if (!positive(maxBytes) || maxBytes > 1048576 || !positive(maxDurationMs) || maxDurationMs > 60000) return unknown;
  const route = `/repos/${source.owner}/${source.repo}/actions/artifacts/${artifactId}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), maxDurationMs);
  try {
    const cancelled = new Promise((_resolve, reject) => controller.signal.addEventListener('abort', () => reject(Error('deadline')), { once: true }));
    const metadataResponse = await Promise.race([transport(route, { signal: controller.signal }), cancelled]);
    const metadata = metadataResponse?.data;
    if (metadataResponse?.status !== 200 || !metadata || metadata.id !== artifactId ||
        metadata.name !== evidenceFilename(context.runId, context.attempt) ||
        metadata.workflow_run?.id !== context.runId || metadata.expired !== false ||
        !digest(metadata.digest) || !positive(metadata.size_in_bytes) || metadata.size_in_bytes > maxBytes ||
        controller.signal.aborted) return unknown;
    const zipResponse = await Promise.race([transport(`${route}/zip`, { signal: controller.signal }), cancelled]);
    const archive = zipResponse?.body;
    if (zipResponse?.status !== 200 || !Buffer.isBuffer(archive) || archive.length > maxBytes ||
       archive.length !== metadata.size_in_bytes || controller.signal.aborted || hash(archive) !== canonicalDigest(metadata.digest))
      return unknown;
    // The workflow uploads unarchived JSON; also accept a verified stored ZIP.
    // Never reinterpret an unsupported archive as JSON.
    const raw = archive[0] === 0x7b && archive.length <= 8192;
    const bytes = raw ? archive.toString('utf8') : extractEvidenceZip(archive, metadata.name, maxBytes);
    if (bytes === null) return { ...unknown, state: 'partial', archiveVerified: true };
    if (raw && !Buffer.from(bytes, 'utf8').equals(archive))
      return { ...unknown, state: 'partial', archiveVerified: true };
    // The authenticated API digest identifies the archive, not the extracted
    // JSON. Match the exact archive first, then validate the contained record.
    // No producer-provided JSON hash substitutes for archive authentication.
    const accepted = validateEvidence(bytes, context).consistent === true;
    return { state: accepted ? 'accepted' : 'partial', archiveVerified: true,
      handoff: { accepted, verified: false }, evidence: accepted ? JSON.parse(bytes) : null };
  } catch { return unknown; }
  finally { clearTimeout(timeout); }
}

// Read the newest retained, independently produced health envelope from this
// repository. Artifact integrity is only the transport boundary; the envelope
// still needs its producer identity, observation interval and health schema.
export async function acquireHistoricalHealth({ currentRunId, transport, now = Date.now,
  budgets = {} } = {}) {
  const unknown = { state: 'unknown', health: null };
  if (!positive(currentRunId) || typeof transport !== 'function') return unknown;
  const maxBytes = budgets.maxBytes ?? 65536;
  if (!positive(maxBytes) || maxBytes > 1048576) return unknown;
  try {
    const listed = await transport('/repos/abinadwan/RepoPulse/actions/artifacts?per_page=100&page=1');
    const artifacts = listed?.status === 200 ? listed.data?.artifacts : null;
    if (!Array.isArray(artifacts)) return unknown;
    const candidates = artifacts.filter(item => item?.expired === false &&
      /^internal-health-\d+-\d+$/.test(item.name) && item.workflow_run?.id !== currentRunId &&
      digest(item.digest) && positive(item.size_in_bytes) && item.size_in_bytes <= maxBytes &&
      Number.isFinite(Date.parse(item.created_at)) && Date.parse(item.created_at) <= now())
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    for (const metadata of candidates) {
      if (!positive(metadata.id) || !positive(metadata.workflow_run?.id)) continue;
      const route = `/repos/abinadwan/RepoPulse/actions/artifacts/${metadata.id}`;
      const response = await transport(`${route}/zip`);
      if (response?.status !== 200 || !Buffer.isBuffer(response.body) || response.body.length !== metadata.size_in_bytes ||
          hash(response.body) !== canonicalDigest(metadata.digest)) continue;
      const filename = 'internal-health.json';
      const text = response.body[0] === 0x7b ? response.body.toString('utf8') : extractEvidenceZip(response.body, filename, maxBytes);
      if (typeof text !== 'string') continue;
      let envelope;
      try { envelope = JSON.parse(text); } catch { continue; }
      const context = envelope?.context, interval = envelope?.observation;
      const producer = metadata.workflow_run;
      let validHealth = false;
      try { validHealth = Boolean(validateHealthResult(envelope?.health)); } catch { /* Try an older artifact. */ }
      if (envelope?.schemaVersion !== 1 || envelope.purpose !== 'verified-operational-health' ||
          metadata.name !== `internal-health-${context?.runId}-${context?.attempt}` ||
          context?.repository !== 'abinadwan/RepoPulse' || !positive(context.runId) || !positive(context.attempt) ||
          context.runId !== producer?.id || context.repositoryId !== APPROVED_REPOSITORY_ID ||
          context.workflowId !== APPROVED_WORKFLOW_ID || context.headSha !== producer?.head_sha ||
          !/^[0-9a-f]{40}$/.test(context.headSha ?? '') ||
          !stamp(interval?.startedAt) || !stamp(interval?.endedAt) || Date.parse(interval.startedAt) > Date.parse(interval.endedAt) ||
          !validHealth) continue;
      const runRoute = `/repos/abinadwan/RepoPulse/actions/runs/${context.runId}`;
      const attemptRoute = `${runRoute}/attempts/${context.attempt}`;
      const [runResponse, attemptResponse] = await Promise.all([transport(runRoute), transport(attemptRoute)]);
      const run = runResponse?.status === 200 ? runResponse.data : null;
      const attempt = attemptResponse?.status === 200 ? attemptResponse.data : null;
      const trusted = record => record?.id === context.runId && record.workflow_id === APPROVED_WORKFLOW_ID &&
        record.repository?.id === APPROVED_REPOSITORY_ID && record.repository?.full_name === context.repository &&
        record.head_sha === context.headSha && (record.path === APPROVED_WORKFLOW_PATH ||
          record.path === `abinadwan/RepoPulse/${APPROVED_WORKFLOW_PATH}@refs/heads/main`) &&
        record.head_branch === 'main' && ['schedule', 'workflow_dispatch'].includes(record.event);
      if (!trusted(run) || !trusted(attempt) || !positive(run.run_attempt) ||
          run.run_attempt < context.attempt || attempt.run_attempt !== context.attempt ||
          attempt.created_at !== run.created_at || attempt.event !== run.event) continue;
      return { state: 'accepted', health: envelope.health, observedAt: interval.endedAt, artifactId: metadata.id };
    }
  } catch { return unknown; }
  return unknown;
}
