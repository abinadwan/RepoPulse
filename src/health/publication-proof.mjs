import { createHash } from 'node:crypto';

export const servedFeedURL = 'https://abinadwan.github.io/RepoPulse/feed.json';
const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? Date.parse(value) : null;
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// The transport is injected. Never expose or retain the public feed body, and
// never redirect outside the one approved publication origin.
export async function verifyServedFeed({ url, digest, transport, now = Date.now, maxBytes = 16 * 1024 * 1024,
  maxDurationMs = 10000 }) {
  const unknown = { verified: false };
  if (url !== servedFeedURL || !hex(digest) || typeof transport !== 'function' || typeof now !== 'function' ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 16 * 1024 * 1024 ||
      !Number.isSafeInteger(maxDurationMs) || maxDurationMs < 1 || maxDurationMs > 10000) return unknown;
  const started = now();
  if (!Number.isSafeInteger(started)) return unknown;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(Error('deadline')), maxDurationMs);
  const cancelled = new Promise((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
  });
  try {
    const response = await Promise.race([transport(url, { signal: controller.signal, redirect: 'error' }), cancelled]);
    if (response?.status !== 200 || response.redirected !== false ||
        !/^application\/json(?:;|$)/i.test(response.headers?.get?.('content-type') ?? '') || !response.body) return unknown;
    const hash = createHash('sha256'); let length = 0;
    const reader = response.body[Symbol.asyncIterator]?.();
    if (!reader) return unknown;
    while (true) {
      const step = await Promise.race([reader.next(), cancelled]);
      if (step.done) break;
      const chunk = step.value;
      if (!(chunk instanceof Uint8Array) || (length += chunk.byteLength) > maxBytes) return unknown;
      hash.update(chunk);
    }
    const observed = now();
    return length > 0 && hash.digest('hex') === digest && Number.isSafeInteger(observed) &&
      observed >= started && observed - started <= maxDurationMs ?
      { verified: true, digest, observedAt: new Date(observed).toISOString() } : unknown;
  } catch { return unknown; }
  finally { clearTimeout(timeout); controller.abort(Error('finished')); }
}

// Structural consistency is not authentication. No caller-provided proof can
// promote operational publication without a separately trusted verification root.
export function checkProspectivePublication({ proof, observation, expected }) {
  const unknown = { consistent: false, verified: false };
  if (!proof || !expected || observation?.verified !== true || !hex(proof.feedDigest) ||
      observation.digest !== proof.feedDigest || observation.observedAt !== proof.servedAt ||
      proof.purpose !== 'publication' || !hex(proof.artifactDigest?.replace(/^sha256:/, '')) ||
      !Number.isSafeInteger(proof.repositoryId) || !Number.isSafeInteger(proof.workflowId) ||
      !Number.isSafeInteger(proof.runId) || !Number.isSafeInteger(proof.attempt) ||
      !Number.isSafeInteger(proof.collectionJobId) || !Number.isSafeInteger(proof.deploymentJobId) ||
      !Number.isSafeInteger(proof.artifactId) || !Number.isSafeInteger(proof.deploymentId) ||
      !/^[a-f0-9]{40}$/.test(proof.stateRevision ?? '') ||
      ['repositoryId', 'workflowId', 'runId', 'attempt', 'collectionJobId', 'deploymentJobId',
        'stateRevision', 'artifactId', 'artifactDigest', 'feedDigest', 'deploymentId'].some(key => proof[key] !== expected[key])) return unknown;
  const verified = stamp(proof.verifiedAt), expiry = stamp(proof.expiresAt), served = stamp(proof.servedAt);
  if (verified === null || expiry === null || served === null || served > verified || verified >= expiry) return unknown;
  return { consistent: true, verified: false };
}
