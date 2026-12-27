import test from 'node:test';
import assert from 'node:assert/strict';
import { projectPublicHealth, validatePublicHealth } from '../src/health/public-projection.mjs';

const base = { latest: { collection: 'success', deployment: 'success', pipeline: 'success' },
  freshness: { status: 'fresh' }, lastSuccessfulCollectionAt: '2026-01-06T01:00:00.000Z',
  lastSuccessfulDeploymentAt: '2026-01-06T02:00:00.000Z', rates: {
    collection: { successful: 4, eligible: 5 }, deployment: { successful: 4, eligible: 5 }, pipeline: { successful: 4, eligible: 5 } } };

test('public health projection is minimal and preserves bounded states', () => {
  const result = projectPublicHealth({ health: base, asOf: '2026-01-06T02:00:00.000Z' });
  assert.equal(result.overall, 'healthy');
  assert.deepEqual(Object.keys(result).sort(), ['freshness', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt', 'lastVerified', 'latest', 'overall', 'rateWindow', 'rates', 'statusObservedAt']);
  assert.equal(validatePublicHealth(result), result);
});

test('failed, stale and unknown health never becomes healthy', () => {
  for (const [latest, freshness, expected] of [
    [{ collection: 'failed', deployment: 'success', pipeline: 'failed' }, 'fresh', 'critical'],
    [{ collection: 'success', deployment: 'success', pipeline: 'success' }, 'stale', 'degraded'],
    [{ collection: 'unknown', deployment: 'unknown', pipeline: 'unknown' }, 'unknown', 'unknown']
  ]) assert.equal(projectPublicHealth({ health: { ...base, latest, freshness: { status: freshness }, lastSuccessfulCollectionAt: freshness === 'stale' ? '2026-01-04T14:00:00.000Z' : base.lastSuccessfulCollectionAt }, asOf: '2026-01-06T02:00:00.000Z' }).overall, expected);
});

test('projection omits internal evidence and invalid timestamps', () => {
  const result = projectPublicHealth({ health: { ...base, token: 'secret', evidence: { raw: true }, lastSuccessfulCollectionAt: 'bad' } });
  assert.equal(result.lastSuccessfulCollectionAt, null);
  assert.equal('evidence' in result, false);
  assert.equal('coverage' in result, false);
  assert.equal('publishedRepositoryCount' in result, false);
  assert.throws(() => validatePublicHealth({ ...result, secret: 'x' }));
});

test('failed latest attempt cannot masquerade as successful collection', () => {
  const result = projectPublicHealth({ health: { ...base,
    latest: { collection: 'failed', deployment: 'unknown', pipeline: 'unknown' },
    lastSuccessfulCollectionAt: '2026-01-06T01:00:00.000Z' } });
  assert.equal(result.lastSuccessfulCollectionAt, null);
});

test('historical collection freshness is rebased at publication time', () => {
  const result = projectPublicHealth({ health: { ...base, lastSuccessfulCollectionAt: '2026-01-01T00:00:00.000Z' }, asOf: '2026-01-04T00:00:00.000Z' });
  assert.equal(result.freshness, 'critical');
});

test('missing historical collection timestamp forces unknown freshness and expired rates', () => {
  const result = projectPublicHealth({ health: { ...base, lastSuccessfulCollectionAt: null, asOf: '2026-01-01T00:00:00.000Z' }, asOf: '2026-02-15T00:00:00.000Z' });
  assert.equal(result.freshness, 'unknown');
  assert.equal(result.rates.collection, null);
});

test('missing timestamp cannot reuse stored fresh status by default', () => {
  const result = projectPublicHealth({ health: { ...base, lastSuccessfulCollectionAt: null } });
  assert.equal(result.freshness, 'unknown');
  assert.equal(result.overall, 'unknown');
});

test('shifted 30-day window cannot reuse historical aggregate rates', () => {
  const source = { ...base, asOf: '2026-01-06T01:00:00.000Z' };
  const result = projectPublicHealth({ health: source, asOf: '2026-01-06T01:00:00.001Z' });
  assert.deepEqual(result.rates, { collection: null, deployment: null, pipeline: null });
  assert.equal(projectPublicHealth({ health: source, asOf: source.asOf }).rates.collection, null,
    'legacy health without an authenticated rate-window endpoint has no publishable rate');
});

test('qualified historical rates retain original window and calculation time without rebasing', () => {
  const end = '2026-01-06T01:00:00.000Z';
  const source = { ...base, asOf: '2026-01-06T01:00:01.336Z', windowEnd: end,
    windowStart: '2025-12-07T01:00:00.000Z' };
  const result = projectPublicHealth({ health: source, asOf: '2026-01-07T02:00:00.000Z' });
  assert.deepEqual(result.rates.collection, base.rates.collection);
  assert.deepEqual(result.rateWindow, { start: source.windowStart, end, calculatedAt: source.asOf });
  assert.equal(projectPublicHealth({ health: source, asOf: '2026-01-07T07:00:00.001Z' }).rates.collection, null);
});

test('a new active attempt cannot inherit prior latest success or healthy overall', () => {
  const source = { ...base, asOf: '2026-01-06T02:00:00.000Z', windowEnd: '2026-01-06T02:00:00.000Z',
    windowStart: '2025-12-07T02:00:00.000Z' };
  const result = projectPublicHealth({ health: source, asOf: '2026-01-06T03:00:00.000Z',
    currentAttempt: { runId: 9, attempt: 2 }, historicalContext: { runId: 8, attempt: 1 },
    historicalFacts: { collection: { completedAt: base.lastSuccessfulCollectionAt } } });
  assert.deepEqual(result.latest, { collection: 'unknown', deployment: 'unknown', pipeline: 'unknown' });
  assert.equal(result.statusObservedAt, null);
  assert.equal(result.overall, 'unknown');
  assert.deepEqual(result.rateWindow, { start: source.windowStart, end: source.windowEnd, calculatedAt: source.asOf });
});

test('accepted completed predecessor is shown only as time-qualified historical status', () => {
  const source = { ...base, asOf: '2026-01-06T02:00:00.000Z', windowEnd: '2026-01-06T01:59:00.000Z',
    windowStart: '2025-12-07T01:59:00.000Z' };
  const options = { health: source, asOf: '2026-01-06T03:00:00.000Z',
    currentAttempt: { runId: 9, attempt: 1 }, historicalContext: { runId: 8, attempt: 2 },
    historicalCompleted: true, historicalObservedAt: '2026-01-06T02:00:00.000Z',
    historicalFacts: { collection: { completedAt: base.lastSuccessfulCollectionAt },
      publication: { completedAt: base.lastSuccessfulDeploymentAt } } };
  const result = projectPublicHealth(options);
  assert.deepEqual(result.lastVerified, { collection: 'success', deployment: 'success', pipeline: 'success',
    observedAt: options.historicalObservedAt });
  assert.equal(result.latest.pipeline, 'unknown');
  assert.equal(result.overall, 'unknown');
  assert.equal(projectPublicHealth({ ...options, historicalCompleted: false }).lastVerified, null);
  assert.equal(projectPublicHealth({ ...options, historicalContext: { runId: 9, attempt: 1 } }).lastVerified, null);
  assert.equal(projectPublicHealth({ ...options, historicalFacts: { ...options.historicalFacts,
    publication: { completedAt: '2026-01-06T01:00:00.000Z' } } }).lastVerified, null);
  assert.equal(projectPublicHealth({ ...options, asOf: '2026-01-07T08:00:00.001Z' }).lastVerified, null);
});
