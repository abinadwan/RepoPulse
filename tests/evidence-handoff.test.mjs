import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { packEvidence, validateEvidence, verifyEvidenceHandoff, evidenceFilename } from '../src/automation/evidence-handoff.mjs';

const identity = { repository: 'abinadwan/RepoPulse', repositoryId: 21, workflowId: 81,
  runId: 101, attempt: 2, jobName: 'collect', jobId: 991 };
const revision = 'a'.repeat(40), feedDigest = 'b'.repeat(64), archiveDigest = `sha256:${'c'.repeat(64)}`;
const persistence = { ...identity, wrote: true, revision, readbackRevision: revision,
  persistedAt: '2026-12-22T10:00:00.000Z', readbackAt: '2026-12-22T10:00:01.000Z',
  producerRecorded: true, verified: false, credential: 'never serialize' };
const upload = { runId: 101, attempt: 2, artifactId: 777, feedDigest, archiveDigest,
  producerRecorded: true, verified: false, privateMetric: 456 };
const corroboration = { runId: 101, attempt: 2, artifactId: 777, feedDigest,
  archiveDigest, consistent: true, verified: false, token: 'never serialize' };
const context = { ...identity, revision, headSha: 'e'.repeat(40), feedDigest, feedArtifactId: 777 };

test('producer packs strict allowlisted attempt evidence and consumer accepts exact artifact bytes', async () => {
  const bytes = packEvidence({ context, persistence, upload, corroboration });
  assert.equal(evidenceFilename(101, 2), 'collection-evidence-101-2.json');
  assert.equal(bytes.includes('credential'), false);
  assert.equal(bytes.includes('privateMetric'), false);
  assert.equal(bytes.includes('token'), false);
  assert.equal(validateEvidence(bytes, context).consistent, true);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const result = await verifyEvidenceHandoff({ bytes, context, artifactId: 888,
    artifactDigest: digest, metadata: { id: 888, name: evidenceFilename(101, 2),
      digest: `sha256:${digest}`, workflow_run: { id: 101 }, expired: false } });
  assert.deepEqual(result, { accepted: true, verified: false });
});

test('missing, malformed, substituted and digest-mismatched handoffs fail closed', async () => {
  const bytes = packEvidence({ context, persistence, upload, corroboration });
  const digest = createHash('sha256').update(bytes).digest('hex');
  const metadata = { id: 888, name: evidenceFilename(101, 2), digest: `sha256:${digest}`,
    workflow_run: { id: 101 }, expired: false };
  for (const changed of [
    { bytes: null }, { bytes: bytes.replace('prospective-collection', 'not-a-collection') },
    { context: { ...context, attempt: 3 } }, { artifactDigest: 'd'.repeat(64) },
    { metadata: { ...metadata, name: evidenceFilename(101, 1) } },
    { metadata: { ...metadata, id: 999 } }, { metadata: null }
  ]) {
    const result = await verifyEvidenceHandoff({ bytes, context, artifactId: 888,
      artifactDigest: digest, metadata, ...changed });
    assert.deepEqual(result, { accepted: false, verified: false });
  }
  assert.equal(validateEvidence(JSON.stringify({ ...JSON.parse(bytes), extra: 'secret' }), context).consistent, false);
  assert.equal(validateEvidence(bytes, { ...context, jobId: 992 }).consistent, false);
});

test('partial collection persists isolated readback without a feed artifact or success claim', async () => {
  const bytes = packEvidence({ context: { ...context, revision: undefined, feedDigest: undefined,
    feedArtifactId: undefined }, persistence, upload: null, corroboration: null });
  const result = validateEvidence(bytes, { ...context, revision: undefined,
    feedDigest: undefined, feedArtifactId: undefined });
  assert.deepEqual(result, { consistent: true, verified: false });
  assert.equal(JSON.parse(bytes).upload, null);
  assert.equal(JSON.parse(bytes).corroboration, null);
});

test('unchanged readback crosses the same allowlisted evidence artifact boundary', () => {
  const unchanged = { ...persistence, wrote: false, persistedAt: null };
  const bytes = packEvidence({ context, persistence: unchanged, upload, corroboration });
  assert.equal(validateEvidence(bytes, context).consistent, true);
  assert.equal(JSON.parse(bytes).persistence.persistedAt, null);
});

test('manual mode evidence is attempt/job/revision bound and rejects replay or invalid mode', () => {
  const mode = { repository: 'abinadwan/RepoPulse', repositoryId: 21, workflowId: 81,
    headSha: 'e'.repeat(40), runId: 101, attempt: 2, jobId: 991,
    event: 'workflow_dispatch', mode: 'collect', producerRecorded: true };
  const bytes = packEvidence({ context: { ...context, headSha: mode.headSha, jobId: mode.jobId },
    persistence, upload, corroboration, modeEvidence: mode });
  assert.equal(JSON.parse(bytes).mode.mode, 'collect');
  assert.equal(validateEvidence(bytes, { ...context, headSha: mode.headSha, jobId: mode.jobId }).consistent, true);
  for (const changed of [
    { mode: { ...mode, mode: 'initialize' } },
    { mode: { ...mode, attempt: 1 } },
    { mode: { ...mode, jobId: 992 } },
    { mode: { ...mode, headSha: 'f'.repeat(40) } }
  ]) {
    if (changed.mode.mode === 'initialize') {
      const valid = packEvidence({ context: { ...context, headSha: mode.headSha, jobId: mode.jobId },
        persistence, upload, corroboration, modeEvidence: changed.mode });
      assert.equal(validateEvidence(valid, { ...context, headSha: mode.headSha, jobId: mode.jobId }).consistent, true);
    } else {
      assert.throws(() => packEvidence({ context: { ...context, headSha: mode.headSha, jobId: mode.jobId },
        persistence, upload, corroboration, modeEvidence: changed.mode }));
    }
  }
});
