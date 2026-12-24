import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers/git-fixture.mjs';
import { recordCollectionPersistence, recordStateReadback, checkCollectionPersistence } from '../src/automation/collection-persistence.mjs';

const blank = { schemaVersion: 1, datasetKind: 'public-traffic', repositories: {} };
const identity = { repository: 'example/dashboard', repositoryId: 345, workflowId: 77,
  runId: 101, attempt: 2, jobName: 'collect', jobId: 991 };

test('write and readback boundaries record exact revision with actual clock chronology', async () => {
  const db = fixture(); let tick = 0;
  const store = db.store({ now: () => ++tick * 1000 });
  await store.save(blank, null);
  const next = structuredClone(blank);
  next.repositories = { 42: { label: 'Example/App', series: { views: {}, clones: {} } } };
  const record = await recordCollectionPersistence({ store, identity: { ...identity, secret: 'must-not-leak' }, history: next,
    previousRevision: db.head });
  assert.equal(record.producerRecorded, true);
  assert.equal(record.verified, false);
  assert.equal(record.revision, db.head);
  assert.equal(record.readbackRevision, db.head);
  assert.equal(record.repositoryId, 345);
  assert.equal(record.runId, 101);
  assert.equal(record.attempt, 2);
  assert.equal('secret' in record, false);
  assert.ok(Date.parse(record.persistedAt) <= Date.parse(record.readbackAt));
  assert.equal(checkCollectionPersistence(record, identity).verified, false);
  assert.equal(checkCollectionPersistence({ ...record, readbackRevision: 'f'.repeat(40) }, identity).consistent, false);
  assert.equal(checkCollectionPersistence(record, { ...identity, attempt: 3 }).consistent, false);
  assert.equal(checkCollectionPersistence({ ...record, wrote: false }, identity).consistent, false);
});

test('failed readback never emits a successful persistence observation', async () => {
  const db = fixture(), store = db.store();
  await store.save(blank, null);
  db.override = route => route === 'GET /git/commits/' + db.head ? new Response(null, { status: 503 }) : null;
  const next = structuredClone(blank);
  next.repositories = { 42: { label: 'Example/App', series: { views: {}, clones: {} } } };
  await assert.rejects(recordCollectionPersistence({ store, identity, history: next, previousRevision: db.head }));
});

test('producer records exact state event without inventing numeric Actions job ID', async () => {
  const db = fixture(), store = db.store();
  await store.save(blank, null);
  const next = structuredClone(blank);
  next.repositories = { 42: { label: 'Example/App', series: { views: {}, clones: {} } } };
  const event = await recordStateReadback({ store, history: next, previousRevision: db.head });
  assert.equal(event.revision, db.head);
  assert.equal(event.readbackRevision, db.head);
  assert.equal(event.verified, false);
  assert.equal('jobId' in event, false);
  assert.equal(checkCollectionPersistence(event, identity).verified, false);
  const unchanged = await recordStateReadback({ store, history: next, previousRevision: db.head });
  assert.equal(unchanged.wrote, false);
  assert.equal(unchanged.persistedAt, null);
  assert.equal(unchanged.verified, false);
  const identified = await recordCollectionPersistence({ store, identity, history: next,
    previousRevision: db.head });
  assert.equal(identified.wrote, false);
  assert.equal(identified.persistedAt, null);
  assert.equal(checkCollectionPersistence(identified, identity).consistent, true);
});
