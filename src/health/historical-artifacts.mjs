import { createHash } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';
import { evidenceFilename, validateEvidence } from '../automation/evidence-handoff.mjs';
import { canonicalDigest } from '../automation/b5-rehearsal.mjs';
import { validateHealthResult } from './calculate.mjs';
import { normalizeApiTimestamp } from './api-timestamp.mjs';

const positive = n => Number.isSafeInteger(n) && n > 0;
const digest = value => canonicalDigest(value) !== null;
const hash = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const APPROVED_REPOSITORY_ID = 1489047638;
const APPROVED_WORKFLOW_ID = 451487303;
const APPROVED_WORKFLOW_PATH = '.github/workflows/live-pages.yml';

// Accept one bounded JSON entry, stored or deflated, with an optional signed
// data descriptor from streaming ZIP writers. Never write archive contents to disk.
export function extractEvidenceZip(bytes, filename, maxBytes = 65536) {
  if (!Buffer.isBuffer(bytes) || bytes.length > maxBytes || bytes.length < 98 ||
      bytes.readUInt32LE(0) !== 0x04034b50 || typeof filename !== 'string' || !/^[a-z0-9-]+\.json$/.test(filename)) return null;
  const eocd = bytes.length - 22;
  const central = bytes.readUInt32LE(eocd + 16);
  const name = Buffer.from(filename);
  if (bytes.readUInt32LE(eocd) !== 0x06054b50 || bytes.readUInt32LE(eocd + 4) !== 0 ||
      bytes.readUInt16LE(eocd + 8) !== 1 || bytes.readUInt16LE(eocd + 10) !== 1 ||
      bytes.readUInt16LE(eocd + 20) !== 0 || central < 30 + name.length ||
      central + 46 + name.length !== eocd || bytes.readUInt32LE(eocd + 12) !== eocd - central ||
      bytes.readUInt32LE(central) !== 0x02014b50 || !bytes.subarray(central + 46, eocd).equals(name)) return null;

  const flags = bytes.readUInt16LE(6), method = bytes.readUInt16LE(8);
  const hasDescriptor = (flags & 8) !== 0;
  const expectedCrc = bytes.readUInt32LE(central + 16);
  const compressed = bytes.readUInt32LE(central + 20), expanded = bytes.readUInt32LE(central + 24);
  const maxEntryBytes = 8192;
  const start = 30 + name.length, end = start + compressed;
  if ((flags & ~0x0808) !== 0 || (method !== 0 && method !== 8) ||
      expanded > maxEntryBytes || (method === 0 && expanded !== compressed) ||
      end + (hasDescriptor ? 16 : 0) !== central ||
      bytes.readUInt16LE(26) !== name.length || bytes.readUInt16LE(28) !== 0 ||
      !bytes.subarray(30, start).equals(name) ||
      bytes.readUInt16LE(central + 8) !== flags || bytes.readUInt16LE(central + 10) !== method ||
      bytes.readUInt16LE(central + 28) !== name.length || bytes.readUInt16LE(central + 30) !== 0 ||
      bytes.readUInt16LE(central + 32) !== 0 || bytes.readUInt16LE(central + 34) !== 0 ||
      bytes.readUInt32LE(central + 42) !== 0) return null;
  if (hasDescriptor) {
    if (bytes.readUInt32LE(14) !== 0 || bytes.readUInt32LE(18) !== 0 || bytes.readUInt32LE(22) !== 0 ||
        bytes.readUInt32LE(end) !== 0x08074b50 || bytes.readUInt32LE(end + 4) !== expectedCrc ||
        bytes.readUInt32LE(end + 8) !== compressed || bytes.readUInt32LE(end + 12) !== expanded) return null;
  } else if (bytes.readUInt32LE(14) !== expectedCrc || bytes.readUInt32LE(18) !== compressed ||
             bytes.readUInt32LE(22) !== expanded) return null;

  try {
    let content = bytes.subarray(start, end);
    if (method === 8) {
      const inflated = inflateRawSync(content, { maxOutputLength: maxEntryBytes, info: true });
      if (inflated.engine.bytesWritten !== compressed) return null;
      content = inflated.buffer;
    }
    // The authenticated archive digest is checked by the caller before extraction.
    if (content.length !== expanded || crc32(content) !== expectedCrc) return null;
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content);
  } catch { return null; }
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
    // The workflow uploads unarchived JSON; also accept a verified single-entry ZIP.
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
      const runCreatedAt = normalizeApiTimestamp(run?.created_at);
      const attemptCreatedAt = normalizeApiTimestamp(attempt?.created_at);
      if (!trusted(run) || !trusted(attempt) || !positive(run.run_attempt) ||
          run.run_attempt < context.attempt || attempt.run_attempt !== context.attempt ||
          runCreatedAt === null || attemptCreatedAt !== runCreatedAt || attempt.event !== run.event) continue;
      return { state: 'accepted', health: envelope.health, observedAt: interval.endedAt, artifactId: metadata.id };
    }
  } catch { return unknown; }
  return unknown;
}
