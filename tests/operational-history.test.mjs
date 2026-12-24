import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptOperationalHistory } from '../src/health/operational-history.mjs';
import { calculateHealth } from '../src/health/calculate.mjs';

const at = '2026-01-31T12:00:00.000Z';
const time = h => new Date(Date.parse(at) - h * 3600000).toISOString();
const attempt = (number = 1, changes = {}) => ({ number, status: 'completed', startedAt: time(3), completedAt: time(0.5),
  jobs: [{ name: 'collect', status: 'completed', conclusion: 'success', completedAt: time(2) },
    { name: 'deploy', status: 'completed', conclusion: 'success', completedAt: time(1) }], ...changes });
const run = (changes = {}) => ({ id: 41, workflowId: 81, headSha: 'a'.repeat(40), runAttempt: 1, headBranch: 'main', event: 'schedule', createdAt: time(24), attempts: [attempt()], ...changes });
const inventory = (runs = [run()]) => ({ complete: true, reconciledListing: true, atomicSnapshot: false,
  evaluationAt: at, windowStart: new Date(Date.parse(at) - 30 * 86400000).toISOString(), runs });
const collection = { verified: true, revisionMatches: true, readback: true, persistedAt: time(2.5),
  readbackAt: time(2.25), completeness: 'partial', metrics: { views: { state: 'available', value: 0 }, clones: { state: 'missing', value: null } } };
const publication = { verified: true, generated: 'digest', uploaded: 'digest', deployed: 'digest', served: 'digest',
  deploymentSucceeded: true, revisionMatches: true, deploymentIdMatches: true, servedVerified: true };
const adapt = (other = {}) => adaptOperationalHistory({ inventory: inventory(), evaluationAt: at,
  observationStartedAt: time(0.1), observationEndedAt: at, ...other });

test('verified collection retains zero and missing; publication is never inferred from job success', () => {
  const facts = new Map([['41:1', collection]]);
  const result = calculateHealth(adapt({ collectionProofs: facts }), at);
  assert.equal(result.latest.collection, 'success');
  assert.equal(result.latest.completeness, 'partial');
  assert.deepEqual(result.latest.metrics.views, { state: 'available', value: 0 });
  assert.deepEqual(result.latest.metrics.clones, { state: 'missing', value: null });
  assert.equal(result.latest.deployment, 'unknown');
  assert.equal(result.rates.deployment, null);
  assert.equal(calculateHealth(adapt({ collectionProofs: facts, publicationProofs: new Map([['41:1', publication]]) }), at).latest.pipeline, 'success');
});

test('missing or unverified proof fails closed, while failed and skipped job conclusions survive', () => {
  assert.equal(calculateHealth(adapt(), at).latest.collection, 'unknown');
  const failed = run({ attempts: [attempt(1, { jobs: [
    { name: 'collect', status: 'completed', conclusion: 'failure', completedAt: time(2) },
    { name: 'deploy', status: 'completed', conclusion: 'skipped', completedAt: time(1) }] })] });
  const value = calculateHealth(adapt({ inventory: inventory([failed]) }), at);
  assert.deepEqual([value.latest.collection, value.latest.deployment, value.latest.pipeline], ['failed', 'skipped', 'failed']);
  assert.equal(calculateHealth(adapt({ collectionProofs: new Map([['41:1', { ...collection, verified: false }]]) }), at).latest.collection, 'unknown');
});

test('active rerun supersedes earlier success; verified historical collection survives separately', () => {
  const active = run({ attempts: [attempt(1, { startedAt: time(20), completedAt: time(18), jobs: [
    { name: 'collect', status: 'completed', conclusion: 'success', completedAt: time(19) },
    { name: 'deploy', status: 'completed', conclusion: 'success', completedAt: time(18.5) }] }),
  attempt(2, { status: 'in_progress', startedAt: time(1), completedAt: null, jobs: [] })] });
  const value = calculateHealth(adapt({ inventory: inventory([active]),
    collectionProofs: new Map([['41:1', { ...collection, persistedAt: time(19.5), readbackAt: time(19.25) }]]),
    lastVerifiedCollectionAt: { verified: true, key: '41:1', completedAt: time(19) } }), at);
  assert.equal(value.rates.active, 1);
  assert.equal(value.rates.collection, null);
  assert.equal(value.latest.collection, 'unknown');
  assert.equal(value.freshness.ageHours, 19);
  assert.equal(calculateHealth(adapt({ inventory: inventory([active]),
    lastVerifiedCollectionAt: time(19) }), at).freshness.status, 'unknown');
  assert.equal(calculateHealth(adapt({ inventory: inventory([active]),
    collectionProofs: new Map([['41:1', collection]]),
    lastVerifiedCollectionAt: { verified: true, key: '41:1', completedAt: time(18) } }), at).freshness.status, 'unknown');
});

test('manual mode requires verified evidence, and incomplete inventory cannot attest current status', () => {
  const manual = inventory([run({ event: 'workflow_dispatch' })]);
  assert.equal(calculateHealth(adapt({ inventory: manual }), at).rates.collection, null);
  const mode = { verified: true, mode: 'collect', runId: 41, workflowId: 81, headSha: 'a'.repeat(40) };
  const selected = adapt({ inventory: manual, manualModes: new Map([['41:1', { ...mode, attempt: 1 }]]) });
  assert.equal(selected.runs[0].mode, 'collect');
  assert.equal(adapt({ inventory: manual, manualModes: new Map([['41:1', { ...mode, attempt: 1, headSha: 'b'.repeat(40) }]]) }).runs[0].mode, null);
  const incomplete = adapt({ inventory: { ...manual, complete: false }, manualModes: new Map([['41:1', { ...mode, attempt: 1 }]]) });
  assert.equal(calculateHealth(incomplete, at).latest.collection, 'unknown');
  const reconciled = adapt({ inventory: manual });
  assert.equal(calculateHealth(reconciled, at).rates.collection, null);
});

test('collection chronology outside job end rejects verified status', () => {
  const bad = { ...collection, readbackAt: time(1) };
  assert.equal(calculateHealth(adapt({ collectionProofs: new Map([['41:1', bad]]) }), at).latest.collection, 'unknown');
  assert.equal(calculateHealth(adapt({ collectionProofs: new Map([['41:1', collection]]),
    publicationProofs: new Map([['41:1', { ...publication, verified: false }]]) }), at).latest.deployment, 'unknown');
});
