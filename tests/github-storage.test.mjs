import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { githubStorage } from '../src/automation/github-storage.mjs';

const bytes = Buffer.from('{"schemaVersion":1,"datasetKind":"private","repositories":{}}\n');
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const head = 'a'.repeat(40);
const metadata = { id: 4123, full_name: 'example/private-metrics', private: true, visibility: 'private', default_branch: 'data/archive+#1', archived: false };
const destination = { repository: 'example/private-metrics', repositoryId: 4123, branch: 'data/archive+#1' };

async function fixture(t, { identity = metadata, saveIdentity = identity, branchStatus = 200, tampered = false, saveStatus = 200, currentBlob = blob } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'repopulse-storage-'));
  t.after(() => rm(root, { recursive: true }));
  const calls = [];
  const storage = githubStorage(root, { ...destination, token: 'fixture', transport: async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, 'Bearer fixture');
    const base = 'https://api.github.com/repos/example/private-metrics';
    assert.ok(url === base || url.startsWith(`${base}/`), `Wrong storage destination: ${url}`);
    const route = url.slice(base.length);
    calls.push({ route, ...options });
    if (route === '') return Response.json(calls.length === 1 ? identity : saveIdentity);
    if (route === '/branches/data%2Farchive%2B%231') return Response.json({ commit: { sha: head } }, { status: branchStatus });
    if (route === `/contents/history.json?ref=${head}`) return options.headers.accept.includes('.raw+')
      ? new Response(tampered ? Buffer.alloc(bytes.length, 32) : bytes)
      : Response.json({ type: 'file', path: 'history.json', sha: blob, size: bytes.length });
    if (route === '/contents/history.json?ref=data%2Farchive%2B%231') return Response.json({ type: 'file', path: 'history.json', sha: currentBlob });
    assert.equal(route, '/contents/history.json');
    assert.equal(options.method, 'PUT');
    return Response.json({}, { status: saveStatus });
  } });
  return { root, calls, storage };
}

test('restores a pinned private blob and sends its revision with a changed save only', async t => {
  const { root, calls, storage } = await fixture(t);
  const revision = await storage.restore();
  assert.deepEqual(await readFile(join(root, 'history.json')), bytes);
  await storage.save(revision);
  assert.equal(calls.length, 6);
  assert.equal(calls.at(-1).route, '/contents/history.json?ref=data%2Farchive%2B%231');
  assert.ok(calls.every(call => call.method === 'GET'));
  const changed = Buffer.concat([bytes, Buffer.from('\n')]);
  await writeFile(join(root, 'history.json'), changed);
  await storage.save(revision);
  assert.equal(calls.at(-2).route, '');
  assert.deepEqual(JSON.parse(calls.at(-1).body), { message: 'Update private metrics history', branch: 'data/archive+#1', sha: blob, content: changed.toString('base64') });
});

test('rejects unverified destinations, uninitialized branches, and corrupt blobs without writing', async t => {
  for (const override of [{ private: false }, { visibility: 'internal' }, { id: 1 }, { id: '4123' }, { full_name: 'example/other' }, { default_branch: 'main' }, { archived: true }]) {
    const { root, calls, storage } = await fixture(t, { identity: { ...metadata, ...override } });
    await assert.rejects(storage.restore(), /Unexpected storage identity/);
    await assert.rejects(readFile(join(root, 'history.json')), { code: 'ENOENT' });
    assert.deepEqual(calls.map(({ route, method }) => [route, method]), [['', 'GET']]);
  }
  for (const options of [{ branchStatus: 404 }, { tampered: true }]) {
    const { root, calls, storage } = await fixture(t, options);
    await assert.rejects(storage.restore());
    await assert.rejects(readFile(join(root, 'history.json')), { code: 'ENOENT' });
    assert.ok(calls.every(call => call.method === 'GET'));
  }
});

test('requires an explicit valid destination before any transport call', () => {
  for (const options of [{}, { ...destination, repository: 'example/..' }, { ...destination, repository: 'example/private-metrics\n' }, { ...destination, repository: 'https://example/repo' }, { ...destination, repositoryId: '4123' }, { ...destination, repositoryId: Number.MAX_SAFE_INTEGER + 1 }, { ...destination, branch: 'main@{1}' }, { ...destination, branch: '../main' }]) {
    assert.throws(() => githubStorage('.', { token: 'fixture', transport: assert.fail, ...options }), /Invalid storage destination/);
  }
});

test('rechecks identity before a changed save and refuses to write after a branch change', async t => {
  const { root, calls, storage } = await fixture(t, { saveIdentity: { ...metadata, default_branch: 'other' } });
  const revision = await storage.restore();
  await writeFile(join(root, 'history.json'), Buffer.concat([bytes, Buffer.from('\n')]));
  await assert.rejects(storage.save(revision), /Unexpected storage identity/);
  assert.equal(calls.at(-1).route, '');
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('rejects an unchanged save against a stale blob without writing', async t => {
  const { calls, storage } = await fixture(t, { currentBlob: 'b'.repeat(40) });
  const revision = await storage.restore();
  await assert.rejects(storage.save(revision), /revision changed/);
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('does not retry a conflict or turn it into successful persistence', async t => {
  const { root, calls, storage } = await fixture(t, { saveStatus: 409 });
  const revision = await storage.restore();
  await writeFile(join(root, 'history.json'), Buffer.concat([bytes, Buffer.from('\n')]));
  await assert.rejects(storage.save(revision), /save rejected/);
  assert.equal(calls.filter(call => call.method === 'PUT').length, 1);
});
