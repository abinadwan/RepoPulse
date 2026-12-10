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
const metadata = { id: 1491384743, full_name: 'abinadwan/RepoPulse-Data', private: true, visibility: 'private', default_branch: 'main', archived: false };

async function fixture(t, { identity = metadata, branchStatus = 200, tampered = false, saveStatus = 200, currentBlob = blob } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'repopulse-storage-'));
  t.after(() => rm(root, { recursive: true }));
  const calls = [];
  const storage = githubStorage(root, { token: 'fixture', transport: async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, 'Bearer fixture');
    const route = url.replace(/^https:\/\/api\.github\.com\/repos\/abinadwan\/RepoPulse-Data/, '');
    calls.push({ route, ...options });
    if (route === '') return Response.json(identity);
    if (route === '/branches/main') return Response.json({ commit: { sha: head } }, { status: branchStatus });
    if (route === `/contents/history.json?ref=${head}`) return options.headers.accept.includes('.raw+')
      ? new Response(tampered ? Buffer.alloc(bytes.length, 32) : bytes)
      : Response.json({ type: 'file', path: 'history.json', sha: blob, size: bytes.length });
    if (route === '/contents/history.json?ref=main') return Response.json({ type: 'file', path: 'history.json', sha: currentBlob });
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
  assert.equal(calls.at(-1).route, '/contents/history.json?ref=main');
  assert.ok(calls.every(call => call.method === 'GET'));
  const changed = Buffer.concat([bytes, Buffer.from('\n')]);
  await writeFile(join(root, 'history.json'), changed);
  await storage.save(revision);
  assert.equal(calls.at(-2).route, '');
  assert.deepEqual(JSON.parse(calls.at(-1).body), { message: 'Update private metrics history', branch: 'main', sha: blob, content: changed.toString('base64') });
});

test('rejects unverified destinations, uninitialized branches, and corrupt blobs without writing', async t => {
  for (const options of [{ identity: { ...metadata, private: false } }, { identity: { ...metadata, id: 1 } }, { branchStatus: 404 }, { tampered: true }]) {
    const { root, calls, storage } = await fixture(t, options);
    await assert.rejects(storage.restore());
    await assert.rejects(readFile(join(root, 'history.json')), { code: 'ENOENT' });
    assert.ok(calls.every(call => call.method === 'GET'));
  }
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
