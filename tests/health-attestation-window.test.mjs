import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHealthAttestation } from '../src/health/health-attestation.mjs';

const envelope = {
  context: { runId: 7, attempt: 1 },
  observation: { startedAt: '2026-12-27T09:04:06.254Z', endedAt: '2026-12-27T09:04:19.195Z' },
  health: { windowEnd: '2026-12-27T09:04:06.254Z', asOf: '2026-12-27T09:04:20.531Z' },
  facts: { collection: null, publication: null }
};
const jobs = [{ name: 'inspect-evidence', id: 9, run_id: 7, run_attempt: 1,
  steps: [{ name: 'Independently inspect publication after deployment', conclusion: 'success',
    started_at: '2026-12-27T09:04:05Z', completed_at: '2026-12-27T09:04:21Z' }] }];
const validate = (item = envelope) => validateHealthAttestation({ envelope: item, jobs,
  artifactCreatedAt: '2026-12-27T09:04:22Z', event: 'schedule' });

test('attestation binds rate window cutoff to original observation interval', () => {
  assert.equal(validate(), true);
  for (const windowEnd of ['2026-12-27T09:04:06.253Z', '2026-12-27T09:04:19.196Z',
    '2026-12-27T09:04:25.000Z', 'invalid']) {
    assert.equal(validate({ ...envelope, health: { ...envelope.health, windowEnd } }), false);
  }
});

test('legacy attestation without a separate rate window remains readable', () => {
  const { windowEnd, ...health } = envelope.health;
  assert.equal(validate({ ...envelope, health }), true);
});
