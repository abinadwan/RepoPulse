import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { repositorySlug } from '../github/client.mjs';
import { validatePublic, assertRetained } from './public-history.mjs';
import { parseJson } from './targets.mjs';

const branch = 'repopulse-state', ref = `refs/heads/${branch}`, path = 'history.json';
const author = { name: 'RepoPulse', email: 'noreply@repopulse.invalid' };
const maxHistoryBytes = 48 * 1024 * 1024;
const check = ok => { if (!ok) throw new Error('Invalid or changed RepoPulse state'); };
const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

// Validate before creating even an unreferenced blob: Git objects are public.
function canonical(history) {
  validatePublic(history);
  const json = JSON.stringify(history, (_, value) => {
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  }, 2);
  const bytes = Buffer.from(json + '\n');
  check(bytes.length <= maxHistoryBytes);
  return bytes;
}

// Git object IDs verify transfer integrity, not the authority of a branch writer.
const gitHash = (kind, bytes) => createHash('sha1').update(`${kind} ${bytes.length}\0`).update(bytes).digest('hex');
const treeHash = blob => gitHash('tree', Buffer.concat([Buffer.from(`100644 ${path}\0`), Buffer.from(blob, 'hex')]));

async function bounded(response, limit) {
  const bytes = Buffer.alloc(limit);
  let size = 0;
  for await (const chunk of response.body) {
    check(size + chunk.byteLength <= limit);
    bytes.set(chunk, size);
    size += chunk.byteLength;
  }
  return bytes.subarray(0, size);
}

export function stateStore({ repository, repositoryId, token, expectedMain, transport = fetch, now = Date.now }) {
  const slug = repositorySlug(repository), base = `https://api.github.com/repos/${repository}`;
  check(typeof repositoryId === 'string' && /^[1-9]\d{0,15}$/.test(repositoryId) && Number.isSafeInteger(Number(repositoryId)));
  check(typeof token === 'string' && /^[!-~]{1,4096}$/.test(token));

  async function request(route, { method = 'GET', body, rawSize, missing = false } = {}) {
    try {
      const response = await transport(base + route, {
        method, redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { authorization: `Bearer ${token}`, 'x-github-api-version': '2026-03-10',
          accept: rawSize ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
      });
      if (response.redirected || response.status !== (method === 'POST' ? 201 : 200)) {
        await response.body?.cancel();
        if (!response.redirected && missing && response.status === 404) return null;
        throw new Error();
      }
      const bytes = await bounded(response, rawSize ?? 256 * 1024);
      if (rawSize) { check(bytes.length === rawSize); return bytes; }
      const data = JSON.parse(decode(bytes));
      check(data && typeof data === 'object' && !Array.isArray(data));
      return data;
    } catch { throw new Error('RepoPulse state request failed'); }
  }
  let observed = false;
  function revisionOf(result) {
    observed = true;
    check(result.ref === ref && result.object?.type === 'commit' && sha(result.object.sha));
    return result.object.sha;
  }
  async function checkMain() {
    const info = await request('');
    check(info.id === Number(repositoryId) && repositorySlug(info.full_name) === slug && info.archived === false &&
      info.default_branch === 'main');
    if (expectedMain !== undefined) {
      const main = await request('/git/ref/heads/main');
      check(sha(expectedMain) && main.ref === 'refs/heads/main' && main.object?.type === 'commit' && main.object.sha === expectedMain);
    }
  }
  async function readRef(missing) {
    await checkMain();
    const result = await request(`/git/ref/heads/${branch}`, { missing: missing && !observed });
    return result === null ? null : revisionOf(result);
  }
  async function load({ allowMissing = false } = {}) {
    const revision = await readRef(allowMissing === true);
    if (revision === null) return null;
    const commit = await request(`/git/commits/${revision}`);
    check(commit.sha === revision && sha(commit.tree?.sha) && Array.isArray(commit.parents) && commit.parents.length <= 1);
    const parent = commit.parents[0]?.sha;
    check(!commit.parents.length || (sha(parent) && parent !== revision));
    const tree = await request(`/git/trees/${commit.tree.sha}`);
    check(tree.sha === commit.tree.sha && tree.truncated === false && Array.isArray(tree.tree) && tree.tree.length === 1);
    const [entry] = tree.tree;
    check(entry?.path === path && entry.mode === '100644' && entry.type === 'blob' && sha(entry.sha) && tree.sha === treeHash(entry.sha));
    check(Number.isSafeInteger(entry.size) && entry.size > 0 && entry.size <= maxHistoryBytes);
    const bytes = await request(`/git/blobs/${entry.sha}`, { rawSize: entry.size });
    check(gitHash('blob', bytes) === entry.sha);
    const history = parseJson(decode(bytes));
    check(canonical(history).equals(bytes));
    return { history, revision };
  }
  const post = (route, body) => request(`/git/${route}`, { method: 'POST', body });
  async function save(history, revision, observe = {}) {
    check(revision === null || sha(revision));
    const snapshot = structuredClone(history);
    const bytes = canonical(snapshot);
    if (revision === null) check(await readRef(true) === null);
    else {
      const current = await load();
      check(current.revision === revision);
      assertRetained(current.history, snapshot);
      if (isDeepStrictEqual(current.history, snapshot)) {
        check(await readRef(false) === revision);
        observe.reused?.();
        return revision;
      }
    }
    const blob = await post('blobs', { encoding: 'base64', content: bytes.toString('base64') });
    check(blob.sha === gitHash('blob', bytes));
    const tree = await post('trees', { tree: [{ path, mode: '100644', type: 'blob', sha: blob.sha }] });
    check(tree.sha === treeHash(blob.sha));
    const parents = revision === null ? [] : [revision];
    const commit = await post('commits', { message: 'Persist public RepoPulse traffic', tree: tree.sha, parents, author, committer: author });
    check(sha(commit.sha) && commit.sha !== revision && commit.tree?.sha === tree.sha && Array.isArray(commit.parents) &&
      isDeepStrictEqual(commit.parents.map(p => p?.sha), parents));
    check(await readRef(revision === null) === revision);
    const result = revision === null ? await post('refs', { ref, sha: commit.sha }) :
      await request(`/git/${ref}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
    check(revisionOf(result) === commit.sha);
    observe.persisted?.();
    const saved = await load();
    check(saved.revision === commit.sha && isDeepStrictEqual(saved.history, snapshot));
    observe.readback?.();
    return commit.sha;
  }
  async function saveObserved(history, revision) {
    let persistedAt = null, readbackAt = null, reused = false;
    const saved = await save(history, revision, {
      persisted: () => { persistedAt = new Date(now()).toISOString(); },
      readback: () => { readbackAt = new Date(now()).toISOString(); },
      reused: () => { reused = true; }
    });
    if (reused) return { revision: saved, readbackRevision: saved, persistedAt: null,
      readbackAt: new Date(now()).toISOString(), wrote: false };
    check(persistedAt !== null && readbackAt !== null && Date.parse(persistedAt) <= Date.parse(readbackAt));
    return { revision: saved, readbackRevision: saved, persistedAt, readbackAt, wrote: true };
  }
  return { load, save, saveObserved, head: () => readRef(false), checkMain };
}
