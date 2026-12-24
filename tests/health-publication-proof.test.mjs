import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyServedFeed, checkProspectivePublication } from '../src/health/publication-proof.mjs';

const url = 'https://abinadwan.github.io/RepoPulse/feed.json';
const bytes = Buffer.from('{"schemaVersion":2,"datasetKind":"approved-public","updatedAt":"2026-12-22T09:15:50.413Z","repositories":[]}');
const digest = createHash('sha256').update(bytes).digest('hex');
const at = '2026-12-22T10:00:00.000Z';
const response = (body = bytes, status = 200, redirect = false) => ({ status, redirected: redirect,
  headers: { get: key => key === 'content-type' ? 'application/json' : null },
  body: (async function* () { yield body; })() });

test('served verification hashes only bounded exact public bytes without returning payload', async () => {
  let called, signal;
  const observation = await verifyServedFeed({ url, digest, now: () => Date.parse(at), transport: async (route, options) => {
    called = route; signal = options.signal; assert.equal(options.redirect, 'error'); return response();
  } });
  assert.equal(called, url);
  assert.equal(signal.aborted, true, 'request signal is released after verification');
  assert.deepEqual(observation, { verified: true, digest, observedAt: at });
  assert.equal('bytes' in observation, false);
});

test('served verification rejects redirects, mismatches, oversized and hanging streams', async () => {
  const check = transport => verifyServedFeed({ url, digest, transport, maxBytes: 256, maxDurationMs: 20 });
  assert.equal((await check(async () => response(bytes, 302, true))).verified, false);
  assert.equal((await check(async () => response(Buffer.from('other')))).verified, false);
  assert.equal((await check(async () => response(Buffer.alloc(257)))).verified, false);
  let aborted = false;
  const pending = await Promise.race([check((_route, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(signal.reason); }, { once: true });
  })), new Promise((_resolve, reject) => setTimeout(() => reject(Error('hung')), 500))]);
  assert.equal(pending.verified, false); assert.equal(aborted, true);
  assert.equal((await verifyServedFeed({ url: 'https://evil.invalid/feed.json', digest,
    transport: async () => { throw Error('must not fetch'); } })).verified, false);
});

test('served observation time comes from clock after fetch, not caller proof', async () => {
  const started = Date.parse(at), later = started + 5; let ticks = 0;
  const observation = await verifyServedFeed({ url, digest, now: () => ++ticks === 1 ? started : later,
    transport: async () => response() });
  assert.equal(observation.observedAt, new Date(later).toISOString());
  assert.equal((await verifyServedFeed({ url, digest, now: () => ++ticks === 3 ? later : started,
    transport: async () => response() })).verified, false, 'clock regression');
});

const proof = { repositoryId: 123, workflowId: 451487303, runId: 10, attempt: 1,
  collectionJobId: 20, deploymentJobId: 21, stateRevision: 'a'.repeat(40),
  artifactId: 30, artifactDigest: 'sha256:' + 'b'.repeat(64), feedDigest: digest,
  deploymentId: 40, servedAt: at, verifiedAt: '2026-12-22T10:00:01.000Z',
  expiresAt: '2026-12-23T09:59:59.000Z', purpose: 'publication' };
test('prospective structural consistency never confers authenticated publication', () => {
  const observation = { verified: true, digest, observedAt: at };
  assert.deepEqual(checkProspectivePublication({ proof, observation, expected: proof }),
    { consistent: true, verified: false });
  assert.equal(checkProspectivePublication({ proof: { ...proof, attempt: 2 }, observation, expected: proof }).consistent, false);
  assert.equal(checkProspectivePublication({ proof: { ...proof, verifiedAt: proof.expiresAt }, observation, expected: proof }).consistent, false);
  assert.equal(checkProspectivePublication({ proof: { ...proof, servedAt: proof.expiresAt }, observation, expected: proof }).consistent, false);
  assert.equal(checkProspectivePublication({ proof, observation: { ...observation, digest: '0'.repeat(64) }, expected: proof }).consistent, false);
  assert.equal(checkProspectivePublication({ proof: { ...proof, purpose: 'collection' }, observation, expected: proof }).consistent, false);
});
