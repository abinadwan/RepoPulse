import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateHealth, validateHealthResult } from '../src/health/calculate.mjs';

const T = '2026-01-31T12:00:00.000Z';
const ago = hours => new Date(Date.parse(T) - hours * 3600000).toISOString();
const proof = { revisionMatches: true, readback: true, wrote: true,
  persistedAt: ago(2.8), readbackAt: ago(2.7) };
const publication = { generated: 'feed-a', uploaded: 'feed-a', deployed: 'feed-a', served: 'feed-a', deploymentSucceeded: true,
  revisionMatches: true, deploymentIdMatches: true, servedVerified: true };
const attempt = (number = 1, overrides = {}) => ({ number, status: 'completed', startedAt: ago(3), completedAt: ago(0.5), collection: { conclusion: 'success', completedAt: ago(2), persistence: proof, completeness: 'complete', metrics: { views: { state: 'available', value: 0 }, clones: { state: 'missing', value: null } } }, deployment: { conclusion: 'success', completedAt: ago(1), publication }, ...overrides });
const run = (id, attempts = [attempt()], overrides = {}) => ({ id, workflow: 'RepoPulse', ref: 'refs/heads/main', event: 'schedule', mode: 'collect', createdAt: ago(24), attempts, ...overrides });
const evidence = (runs = [run('run-a')], overrides = {}) => ({ snapshotAt: T, observationStartedAt: ago(0.1), observationEndedAt: T, asOfVerified: true, inventoryComplete: true, runs, ...overrides });
const health = (input, at = T) => calculateHealth(input, at);

test('freshness exact boundaries and missing, invalid and future collection timestamps', () => {
  for (const [h, expected] of [[30, 'fresh'], [30 + 1 / 3600000, 'stale'], [48, 'stale'], [48 + 1 / 3600000, 'critical']]) {
    const a = attempt(1, { startedAt: ago(h + 1), completedAt: ago(Math.min(h, 0.5)),
      deployment: { ...attempt().deployment, completedAt: ago(Math.min(h, 1)) },
      collection: { ...attempt().collection, completedAt: ago(h), persistence: { ...proof,
        persistedAt: ago(h + 0.8), readbackAt: ago(h + 0.7) } } });
    assert.equal(health(evidence([run('run-a', [a], { createdAt: ago(h + 2) })])).freshness.status, expected);
  }
  for (const timestamp of [null, 'bad', new Date(Date.parse(T) + 1).toISOString()]) {
    const a = attempt(1, { collection: { ...attempt().collection, completedAt: timestamp } });
    assert.equal(health(evidence([run('run-a', [a])])).freshness.status, 'unknown');
  }
});

test('zero, missing, partial and persisted failure are independent facts', () => {
  const result = health(evidence([run('run-a', [attempt()])]));
  assert.deepEqual(result.latest.metrics.views, { state: 'available', value: 0 });
  assert.deepEqual(result.latest.metrics.clones, { state: 'missing', value: null });
  const partial = attempt(1, { collection: { ...attempt().collection, conclusion: 'failure', completeness: 'partial', metrics: { views: { state: 'partial', value: null }, clones: { state: 'available', value: 0 } } }, deployment: { conclusion: 'skipped', completedAt: ago(1) } });
  const actual = health(evidence([run('run-a', [partial])]));
  assert.equal(actual.latest.collection, 'failed');
  assert.equal(actual.latest.completeness, 'partial');
  assert.deepEqual(actual.latest.metrics.clones, { state: 'available', value: 0 });
  assert.equal(actual.latest.deployment, 'skipped');
  assert.equal(actual.latest.pipeline, 'failed');
});

test('deployment needs historically matched proof, not generated, uploaded or job success alone', () => {
  for (const [p, expected] of [
    [{ generated: 'feed-a' }, 'unknown'],
    [{ generated: 'feed-a', uploaded: 'feed-a' }, 'unknown'],
    [{ ...publication, servedVerified: false }, 'unknown'],
    [{ ...publication, revisionMatches: false }, 'unknown'],
    [{ ...publication, deploymentIdMatches: false }, 'unknown'],
    [{ ...publication, deployed: 'feed-b' }, 'unknown'],
    [publication, 'success']
  ]) {
    const a = attempt(1, { deployment: { conclusion: 'success', completedAt: ago(1), publication: p } });
    const r = health(evidence([run('run-a', [a])]));
    assert.equal(r.latest.deployment, expected);
    assert.equal(r.latest.pipeline, expected);
  }
  const failed = attempt(1, { deployment: { conclusion: 'failure', completedAt: ago(1), publication: { generated: 'feed-a', uploaded: 'feed-a' } } });
  assert.deepEqual([health(evidence([run('run-a', [failed])])).latest.collection, health(evidence([run('run-a', [failed])])).latest.deployment], ['success', 'failed']);
});

test('cancelled, timed out, skipped and incomplete stages never count as successful', () => {
  const outcomes = ['cancelled', 'timed_out', 'skipped', 'failure'];
  const runs = outcomes.map((conclusion, i) => run(`run-${i}`, [attempt(1, { collection: { ...attempt().collection, conclusion }, deployment: { conclusion: 'skipped', completedAt: ago(1) } })]));
  const r = health(evidence(runs));
  assert.deepEqual(r.rates.collection, { successful: 0, eligible: 4 });
  assert.deepEqual(r.rates.deployment, { successful: 0, eligible: 4 });
  assert.deepEqual(r.rates.pipeline, { successful: 0, eligible: 4 });
  assert.equal(r.latest.collection, 'unknown'); // equal attempt starts cannot establish one latest operation
});

test('latest attempt deduplicates reruns and active rerun excludes earlier terminal attempt', () => {
  const recovered = run('recovered', [attempt(1, { startedAt: ago(22), completedAt: ago(20), collection: { ...attempt().collection, conclusion: 'failure' } }), attempt(2)]);
  const pending = run('pending', [attempt(1, { startedAt: ago(11), completedAt: ago(10) }), attempt(2, { status: 'in_progress', startedAt: ago(1), completedAt: null, collection: null, deployment: null })], { createdAt: ago(12) });
  const r = health(evidence([recovered, pending]));
  assert.equal(r.rates.active, 1);
  assert.deepEqual(r.rates.pipeline, { successful: 1, eligible: 1 });
  assert.equal(r.latest.pipeline, 'unknown');
});

test('newer queued attempts with an authenticated creation time displace older latest success', () => {
  const queued = run('queued', [attempt(1, { status: 'queued', startedAt: null, createdAt: ago(0.1),
    completedAt: null, collection: null, deployment: null })], { createdAt: ago(0.1) });
  const actual = health(evidence([run('older'), queued], { inventoryCutoffAt: T }));
  assert.equal(actual.latest.pipeline, 'unknown');
  assert.equal(actual.rates.active, 1);
  assert.deepEqual(actual.rates.pipeline, { successful: 1, eligible: 1 });
});

test('a rerun first observed after inventory cutoff cannot silently remove its predecessor from rates', () => {
  const cutoff = ago(0.05), after = ago(0.025);
  const previous = attempt(1, { startedAt: ago(4), completedAt: ago(2) });
  const future = attempt(2, { status: 'in_progress', createdAt: after, startedAt: after,
    completedAt: null, collection: null, deployment: null });
  const r = health(evidence([run('rerun', [previous, future], { createdAt: ago(5) })], {
    inventoryCutoffAt: cutoff, observationStartedAt: ago(0.06), observationEndedAt: T,
    asOfVerified: false, observationModel: 'reconciled', atomicSnapshot: false }));
  assert.equal(r.rates.collection, null);
  assert.equal(r.rates.deployment, null);
  assert.equal(r.rates.pipeline, null);
  assert.equal(r.rates.active, 0, 'a post-cutoff rerun is not an active attempt in the cutoff inventory');
});

test('rolling interval is half-open and filters workflow, event, mode and ref', () => {
  const start = new Date(Date.parse(T) - 30 * 86400000).toISOString();
  const runs = [run('at-start', [attempt()], { createdAt: start }), run('at-end', [attempt()], { createdAt: T }), run('before', [attempt()], { createdAt: new Date(Date.parse(start) - 1).toISOString() }), run('pr', [attempt()], { event: 'pull_request' }), run('init', [attempt()], { event: 'workflow_dispatch', mode: 'initialize' }), run('other-ref', [attempt()], { ref: 'refs/heads/other' })];
  assert.deepEqual(health(evidence(runs)).rates.pipeline, { successful: 1, eligible: 1 });
});

test('incomplete pagination or job inventory and empty denominator fail closed', () => {
  assert.equal(health(evidence([], { inventoryComplete: false })).rates.pipeline, null);
  const truncated = health(evidence([run('visible-success')], { inventoryComplete: false }));
  assert.equal(truncated.latest.collection, 'unknown');
  assert.equal(truncated.latest.deployment, 'unknown');
  assert.equal(truncated.latest.pipeline, 'unknown');
  assert.equal(health(evidence([])).rates.pipeline, null);
  const missingDeploy = attempt(1, { deployment: null });
  const r = health(evidence([run('run-a', [missingDeploy])]));
  assert.deepEqual(r.rates.collection, { successful: 1, eligible: 1 });
  assert.equal(r.rates.deployment, null);
  assert.equal(r.rates.pipeline, null);
});

test('snapshot and served age differ from collection age; old evidence never claims current healthy', () => {
  const old = health(evidence([run('run-a')], { snapshotAt: ago(49), servedAt: ago(52) }));
  assert.equal(old.snapshot.ageHours, 49);
  assert.equal(old.served.ageHours, 52);
  assert.equal(old.latest.pipeline, 'unknown');
  assert.equal(old.freshness.status, 'unknown'); // snapshot predates claimed collection success
  assert.equal(health(evidence([run('run-a')], { servedAt: ago(2) })).served.ageHours, 2);
});

test('inconsistent evidence fails closed, result validates and calculation is deterministic', () => {
  const bad = attempt(1, { deployment: { conclusion: 'success', publication: { ...publication, deployed: 'feed-b' } } });
  assert.equal(health(evidence([run('run-a', [bad])])).rates.deployment, null);
  const input = evidence();
  const first = health(input);
  assert.deepEqual(first, health(input));
  assert.equal(validateHealthResult(first), first);
  assert.throws(() => validateHealthResult({ ...first, privateToken: 'never' }));
});

test('partial completeness does not erase a verified operational success', () => {
  const a = attempt(1, { collection: { ...attempt().collection, completeness: 'partial' } });
  const r = health(evidence([run('partial-success', [a])]));
  assert.equal(r.latest.collection, 'success');
  assert.equal(r.latest.completeness, 'partial');
  assert.deepEqual(r.rates.collection, { successful: 1, eligible: 1 });
});

test('verified last collection outside rate window remains critical; snapshot ages independently', () => {
  const old = ago(31 * 24);
  const r = health(evidence([], { snapshotAt: ago(1), lastVerifiedCollectionAt: old }));
  assert.equal(r.freshness.status, 'critical');
  assert.equal(r.freshness.ageHours, 31 * 24);
  assert.equal(r.latest.pipeline, 'unknown');
  assert.equal(r.rates.collection, null);
  const near = health(evidence([], { snapshotAt: ago(1), lastVerifiedCollectionAt: ago(30) }));
  assert.equal(near.freshness.status, 'fresh');
});

test('invalid enums and extraneous internal result fields reject or become unknown', () => {
  const bad = attempt(1, { collection: { ...attempt().collection, conclusion: 'constructor' } });
  assert.equal(health(evidence([run('bad', [bad])])).latest.collection, 'unknown');
  const r = health(evidence());
  assert.throws(() => validateHealthResult({ ...r, latest: { ...r.latest, metrics: { views: { state: 'available', value: 0, secret: 'x' }, clones: r.latest.metrics.clones } } }));
});

test('a snapshot cannot attest to future runs or future collection evidence', () => {
  const stale = evidence([run('future', [attempt()])], { snapshotAt: ago(5) });
  const r = health(stale);
  assert.equal(r.latest.pipeline, 'unknown');
  assert.equal(r.freshness.status, 'unknown');
});

test('deployment success requires job completion within observed snapshot', () => {
  for (const completedAt of [undefined, new Date(Date.parse(T) + 1).toISOString(), ago(1)]) {
    const at = completedAt === ago(1) ? ago(2) : T;
    const a = attempt(1, { deployment: { conclusion: 'success', completedAt, publication } });
    const r = health(evidence([run('run-a', [a])], { snapshotAt: at }));
    assert.equal(r.rates.deployment, null);
  }
});

test('historical snapshot cannot produce current rolling rates', () => {
  const r = health(evidence([run('run-a')], { snapshotAt: ago(1) }));
  assert.equal(r.rates.collection, null);
  assert.equal(r.rates.deployment, null);
  assert.equal(r.rates.pipeline, null);
});

test('reconciled cutoff, observation end and calculation time remain distinct', () => {
  const cutoff = T;
  const observedEnd = new Date(Date.parse(T) + 12_000).toISOString();
  const evaluated = new Date(Date.parse(observedEnd) + 1_336).toISOString();
  const result = health(evidence([run('run-a')], {
    snapshotAt: observedEnd, observationStartedAt: ago(0.01), observationEndedAt: observedEnd,
    observationModel: 'reconciled', atomicSnapshot: false, asOfVerified: false,
    inventoryCutoffAt: cutoff
  }), evaluated);
  assert.equal(result.windowEnd, cutoff);
  assert.equal(result.windowStart, new Date(Date.parse(cutoff) - 30 * 86400000).toISOString());
  assert.equal(result.asOf, evaluated);
  assert.deepEqual(result.rates.pipeline, { successful: 1, eligible: 1 });
  assert.equal(result.latest.pipeline, 'success');
});

test('reconciled historical calculation expires without rebasing its rate window', () => {
  const observedEnd = new Date(Date.parse(T) + 12_000).toISOString();
  const input = evidence([run('run-a')], { snapshotAt: observedEnd,
    observationStartedAt: ago(0.01), observationEndedAt: observedEnd,
    observationModel: 'reconciled', atomicSnapshot: false, asOfVerified: false, inventoryCutoffAt: T });
  const delayed = health(input, new Date(Date.parse(T) + 30 * 3600000 + 1).toISOString());
  assert.equal(delayed.windowEnd, T);
  assert.equal(delayed.latest.pipeline, 'unknown');
  assert.equal(delayed.rates.pipeline, null);
  const delayedObservation = health(input, new Date(Date.parse(T) + 30 * 3600000).toISOString());
  assert.deepEqual(delayedObservation.rates.pipeline, { successful: 1, eligible: 1 });
  for (const conflict of [
    { observationStartedAt: new Date(Date.parse(T) + 1).toISOString() },
    { observationEndedAt: new Date(Date.parse(T) + 30 * 3600000 + 2).toISOString() },
    { observationEndedAt: new Date(Date.parse(T) + 121_000).toISOString(), snapshotAt: new Date(Date.parse(T) + 121_000).toISOString() },
    { inventoryComplete: false }, { atomicSnapshot: true }
  ]) {
    const invalid = health({ ...input, ...conflict }, new Date(Date.parse(T) + 30 * 3600000 + 1).toISOString());
    assert.equal(invalid.rates.pipeline, null);
    assert.equal(invalid.latest.pipeline, 'unknown');
  }
  const oversizedObservation = health({ ...input,
    observationEndedAt: new Date(Date.parse(T) + 121_000).toISOString(),
    snapshotAt: new Date(Date.parse(T) + 121_000).toISOString()
  }, new Date(Date.parse(T) + 122_000).toISOString());
  assert.equal(oversizedObservation.rates.pipeline, null);
  assert.equal(oversizedObservation.latest.pipeline, 'unknown');
});

test('legacy health result validates without windowEnd but rejects contradictory provenance', () => {
  const result = health(evidence());
  const { windowEnd, ...legacy } = result;
  assert.equal(validateHealthResult(legacy), legacy);
  assert.throws(() => validateHealthResult({ ...result, windowEnd: new Date(Date.parse(result.asOf) + 1).toISOString() }));
  assert.throws(() => validateHealthResult({ ...result, windowStart: result.asOf }));
});

test('cutoff determines half-open membership, not the later calculation instant', () => {
  const end = new Date(Date.parse(T) + 12_000).toISOString();
  const at = new Date(Date.parse(end) + 1_336).toISOString();
  const start = new Date(Date.parse(T) - 30 * 86400000).toISOString();
  const input = evidence([
    run('inside', [attempt()], { createdAt: start }),
    run('after-cutoff', [attempt()], { createdAt: new Date(Date.parse(T) + 1).toISOString() })
  ], { snapshotAt: end, observationStartedAt: ago(0.01), observationEndedAt: end,
    observationModel: 'reconciled', atomicSnapshot: false, asOfVerified: false, inventoryCutoffAt: T });
  const result = health(input, at);
  assert.deepEqual(result.rates.collection, { successful: 1, eligible: 1 });
  assert.equal(result.windowStart, start);
});

test('most recent verified collection governs freshness regardless of evidence source order', () => {
  const r = health(evidence([run('newer', [attempt()])], { lastVerifiedCollectionAt: ago(70) }));
  assert.equal(r.freshness.status, 'fresh');
  assert.equal(r.freshness.ageHours, 2);
});

test('terminal attempt must finish by snapshot for latest success or denominator', () => {
  for (const terminal of [undefined, new Date(Date.parse(T) + 1).toISOString(), 'invalid']) {
    const candidate = run('terminal-unknown', [attempt(1, { completedAt: terminal })]);
    const result = health(evidence([candidate]));
    assert.equal(result.latest.pipeline, 'unknown');
    assert.equal(result.rates.collection, null);
    assert.equal(result.rates.deployment, null);
    assert.equal(result.rates.pipeline, null);
  }
});

test('attempt that begins after snapshot cannot replace earlier terminal attempt', () => {
  const candidate = run('late-rerun', [attempt(1), attempt(2, { status: 'in_progress', startedAt: new Date(Date.parse(T) + 1).toISOString(), completedAt: null, collection: null, deployment: null })]);
  const result = health(evidence([candidate]));
  assert.equal(result.latest.pipeline, 'unknown');
  assert.equal(result.rates.pipeline, null);
});

test('active rerun with unverified predecessor terminal poisons rates', () => {
  const valid = run('valid');
  const pending = run('pending', [attempt(1, { startedAt: ago(22), completedAt: undefined }),
    attempt(2, { status: 'in_progress', startedAt: ago(1), completedAt: null, collection: null, deployment: null })]);
  const r = health(evidence([valid, pending]));
  assert.equal(r.rates.pipeline, null);
  assert.equal(r.latest.pipeline, 'unknown'); // contradictory inventory cannot establish a latest operation
});

test('stage completion after attempt terminal cannot prove success', () => {
  const candidate = run('late-stage', [attempt(1, { completedAt: ago(1.5), deployment: { conclusion: 'success', completedAt: ago(1), publication } })]);
  const r = health(evidence([candidate]));
  assert.equal(r.latest.pipeline, 'unknown');
  assert.equal(r.rates.deployment, null);
});

test('failed and skipped stages also require bounded terminal evidence', () => {
  for (const completedAt of [undefined, ago(4), new Date(Date.parse(T) + 1).toISOString()]) {
    const a = attempt(1, { deployment: { conclusion: 'failure', completedAt } });
    const r = health(evidence([run('bad-stage', [a])]));
    assert.equal(r.latest.deployment, 'unknown');
    assert.equal(r.rates.deployment, null);
    assert.equal(r.rates.pipeline, null);
  }
});

test('deployment preceding collection cannot prove same-attempt publication', () => {
  const a = attempt(1, { collection: { ...attempt().collection, completedAt: ago(1) },
    deployment: { ...attempt().deployment, completedAt: ago(2) } });
  const r = health(evidence([run('reversed', [a])]));
  assert.equal(r.latest.deployment, 'unknown');
  assert.equal(r.latest.pipeline, 'unknown');
  assert.equal(r.rates.pipeline, null);
});

test('verified timestamp-less skipped jobs count as nonsuccess, missing jobs do not', () => {
  const skipped = attempt(1, { deployment: { conclusion: 'skipped', completedAt: null, terminalObserved: true, inventoryComplete: true } });
  const result = health(evidence([run('skip', [skipped])]));
  assert.equal(result.latest.deployment, 'skipped');
  assert.deepEqual(result.rates.deployment, { successful: 0, eligible: 1 });
  for (const deployment of [null, { conclusion: 'skipped', completedAt: null }, { conclusion: 'skipped', completedAt: null, terminalObserved: true, inventoryComplete: false }]) {
    assert.equal(health(evidence([run('missing', [attempt(1, { deployment })])])).rates.deployment, null);
  }
});

test('terminal evidence never promotes untimed success, failure, cancellation or timeout', () => {
  for (const conclusion of ['success', 'failure', 'cancelled', 'timed_out']) {
    const result = health(evidence([run('untimed', [attempt(1, { deployment: { conclusion, completedAt: null, terminalObserved: true, inventoryComplete: true, publication } })])]));
    assert.equal(result.latest.deployment, 'unknown');
    assert.equal(result.rates.deployment, null);
  }
  assert.equal(health(evidence([run('updated', [attempt(1, { completedAt: null, updated_at: T })])])).rates.collection, null);
});

test('unknown potentially eligible dispatch invalidates rates without excluding verified initialize', () => {
  const good = run('good');
  const unknown = run('unknown-mode', [attempt()], { event: 'workflow_dispatch', mode: 'unknown' });
  const initialize = run('initialize', [attempt()], { event: 'workflow_dispatch', mode: 'initialize' });
  assert.equal(health(evidence([good, unknown])).rates.collection, null);
  assert.deepEqual(health(evidence([good, initialize])).rates.collection, { successful: 1, eligible: 1 });
  assert.deepEqual(health(evidence([good, run('manual', [attempt()], { event: 'workflow_dispatch', mode: 'collect' })])).rates.collection,
    { successful: 2, eligible: 2 });
  assert.equal(health(evidence([good, run('bad-time', [attempt()], { event: 'workflow_dispatch', createdAt: 'not-a-time' })])).rates.collection, null);
});

test('bounded observation allows verified historical facts but not unsupported current claims', () => {
  const historicalAttempt = attempt(1, { startedAt: ago(4), completedAt: ago(1.5), collection: { ...attempt().collection, completedAt: ago(3), persistence: { ...proof, persistedAt: ago(3.8), readbackAt: ago(3.7) } }, deployment: { ...attempt().deployment, completedAt: ago(2) } });
  const observed = evidence([run('observed', [historicalAttempt])], { snapshotAt: ago(1), observationStartedAt: ago(2), observationEndedAt: ago(1), asOfVerified: true });
  const result = health(observed);
  assert.equal(result.rates.collection, null);
  assert.equal(result.latest.collection, 'unknown');
  assert.equal(result.freshness.ageHours, 3);
  const staleCandidate = health(evidence([run('legacy')], { observationStartedAt: undefined, observationEndedAt: undefined, asOfVerified: undefined }));
  assert.equal(staleCandidate.rates.collection, null);
  assert.equal(staleCandidate.latest.collection, 'unknown');
  const current = health(evidence([run('current')], { observationStartedAt: ago(1), observationEndedAt: T, asOfVerified: true }));
  assert.deepEqual(current.rates.collection, { successful: 1, eligible: 1 });
  for (const bad of [
    { observationStartedAt: T, observationEndedAt: ago(1), asOfVerified: true },
    { observationStartedAt: ago(1), observationEndedAt: new Date(Date.parse(T) + 1).toISOString(), asOfVerified: true },
    { observationStartedAt: ago(1), observationEndedAt: T, asOfVerified: false }
  ]) assert.equal(health(evidence([run('bad')], bad)).rates.collection, null);
});

test('latest operation follows verified attempt start, not logical run creation', () => {
  const older = run('older', [attempt(1, { startedAt: ago(20), completedAt: ago(19) }), attempt(2, { startedAt: ago(1), completedAt: ago(0.5), collection: { ...attempt().collection, completedAt: ago(0.8), conclusion: 'failure' }, deployment: { conclusion: 'skipped', completedAt: ago(0.7) } })], { createdAt: ago(25) });
  const newer = run('newer', [attempt(1, { startedAt: ago(10), completedAt: ago(9), collection: { ...attempt().collection, completedAt: ago(9.5), persistence: { ...proof, persistedAt: ago(9.8), readbackAt: ago(9.7) } }, deployment: { ...attempt().deployment, completedAt: ago(9.2) } })], { createdAt: ago(12) });
  assert.equal(health(evidence([newer, older])).latest.collection, 'failed');
  assert.equal(health(evidence([older, newer])).latest.collection, 'failed');
  assert.deepEqual(health(evidence([older, newer])).rates.collection, { successful: 1, eligible: 2 });
  const shuffled = { ...older, attempts: [...older.attempts].reverse() };
  assert.equal(health(evidence([newer, shuffled])).latest.collection, 'failed');
});

test('verified collection completion controls precise freshness, not workflow end or later readback', () => {
  for (const [ms, expected] of [[30 * 3600000, 'fresh'], [30 * 3600000 + 1, 'stale'], [48 * 3600000, 'stale'], [48 * 3600000 + 1, 'critical']]) {
    const completed = new Date(Date.parse(T) - ms).toISOString();
    const a = attempt(1, { startedAt: new Date(Date.parse(completed) - 3600000).toISOString(), completedAt: ago(0.5),
      collection: { ...attempt().collection, completedAt: completed, persistence: { ...proof, persistedAt: new Date(Date.parse(completed) - 1000).toISOString(), readbackAt: completed, verifiedAt: ago(0.25) } },
      deployment: { ...attempt().deployment, completedAt: ago(0.75) } });
    assert.equal(health(evidence([run('boundary', [a], { createdAt: new Date(Date.parse(completed) - 7200000).toISOString() })])).freshness.status, expected);
  }
  const bad = attempt(1, { collection: { ...attempt().collection, persistence: { ...proof, persistedAt: ago(1), readbackAt: ago(0.5) } } });
  assert.equal(health(evidence([run('late-readback', [bad])])).freshness.status, 'unknown');
});
