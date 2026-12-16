import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { repositorySlug } from '../github/client.mjs';
import { instant, maxHistoryBytes, validateHistory } from '../history/history.mjs';

const branch = 'repopulse-state', ref = `refs/heads/${branch}`, path = 'history.enc';
const author = { name: 'RepoPulse', email: 'noreply@repopulse.invalid' };
const overhead = 1 + 12 + 16; // Version, random nonce, GCM authentication tag.
const check = ok => { if (!ok) throw new Error('Invalid or changed RepoPulse state'); };
const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const parse = bytes => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
const privateHistory = history => check(validateHistory(history).datasetKind === 'private');
const quality = { unavailable: 0, partial: 1, available: 2 };

// Mirror mergeCollection: better quality can win over recency, but an observation
// cannot change in place, and cumulative asset evidence is never discarded.
export function assertRetained(previous, next) {
  privateHistory(previous);
  privateHistory(next);
  for (const [id, old] of Object.entries(previous.repositories)) {
    const current = next.repositories[id];
    check(current && instant(current.identity.lastSeenAt) >= instant(old.identity.lastSeenAt));
    if (instant(current.identity.lastSeenAt) === instant(old.identity.lastSeenAt)) check(isDeepStrictEqual(current.identity, old.identity));
    const legacy = new Map();
    for (const [name, rows] of Object.entries(old.series)) for (const [date, row] of Object.entries(rows)) {
      const newer = current.series[name][date];
      check(newer && quality[newer.state] >= quality[row.state]);
      if (instant(newer.observedAt) === instant(row.observedAt)) { check(isDeepStrictEqual(newer, row)); continue; }
      check(newer.state !== row.state || instant(newer.observedAt) > instant(row.observedAt));
      // Older v1 snapshots can carry evidence only in the daily release row.
      if (name === 'releases') for (const release of row.value?.releases ?? []) for (const asset of release.assets) {
        if (old.assetEvidence?.[asset.id]) continue;
        if (!legacy.has(asset.id)) legacy.set(asset.id, []);
        legacy.get(asset.id).push({ observedAt: row.observedAt, downloads: asset.downloads });
      }
    }
    for (const [name, health] of Object.entries(old.health)) {
      const newer = current.health[name];
      check(newer && instant(newer.attemptedAt) >= instant(health.attemptedAt));
      if (instant(newer.attemptedAt) === instant(health.attemptedAt)) check(newer.outcome === health.outcome && isDeepStrictEqual(newer.error, health.error));
      if (health.lastSuccessAt) check(newer.lastSuccessAt && instant(newer.lastSuccessAt) >= instant(health.lastSuccessAt));
    }
    for (const [asset, sample] of Object.entries(old.lastAssetSamples)) {
      const evidence = current.assetEvidence?.[asset], latest = current.lastAssetSamples[asset];
      check(latest && (evidence || (!old.assetEvidence?.[asset] && isDeepStrictEqual(latest, sample))));
      const samples = new Map((evidence ?? [latest]).map(s => [instant(s.observedAt), s.downloads]));
      for (const s of old.assetEvidence?.[asset] ?? [sample]) check(samples.get(instant(s.observedAt)) === s.downloads);
      for (const s of legacy.get(asset) ?? []) check(samples.get(instant(s.observedAt)) === s.downloads);
      const resets = new Set((current.assetDiscontinuities[asset] ?? []).map(instant));
      for (const at of old.assetDiscontinuities[asset] ?? []) check(resets.has(instant(at)));
    }
  }
}

// Git's object identifiers (not the ciphertext authentication mechanism).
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

export function stateStore({ repository, repositoryId, token, key, expectedMain, transport = fetch }) {
  const slug = repositorySlug(repository), base = `https://api.github.com/repos/${repository}`;
  check(typeof repositoryId === 'string' && /^[1-9]\d{0,15}$/.test(repositoryId) && Number.isSafeInteger(Number(repositoryId)));
  check(typeof token === 'string' && /^[!-~]{1,4096}$/.test(token) && token !== key);
  check(typeof key === 'string' && key.length === 44);
  const secret = Buffer.from(key, 'base64');
  check(secret.length === 32 && secret.toString('base64') === key && !secret.every(b => b === secret[0]));

  // Bind the blob to its repository and position in the state branch. Copying
  // an old encrypted snapshot into a new child fails authentication.
  const aad = parent => Buffer.from(`RepoPulse:v1:${repositoryId}:${parent ?? 'root'}`);
  function encrypt(history, parent) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', secret, nonce, { authTagLength: 16 });
    cipher.setAAD(aad(parent));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(history)), cipher.final()]);
    return Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), encrypted]);
  }
  function decrypt(bytes, parent) {
    try {
      check(bytes[0] === 1);
      const cipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(1, 13), { authTagLength: 16 });
      cipher.setAAD(aad(parent));
      cipher.setAuthTag(bytes.subarray(13, overhead));
      const history = parse(Buffer.concat([cipher.update(bytes.subarray(overhead)), cipher.final()]));
      privateHistory(history);
      return history;
    } catch { throw new Error('Cannot authenticate or validate RepoPulse state'); }
  }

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
      const data = parse(bytes);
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
    check(Number.isSafeInteger(entry.size) && entry.size > overhead && entry.size <= maxHistoryBytes + overhead);
    const bytes = await request(`/git/blobs/${entry.sha}`, { rawSize: entry.size });
    check(gitHash('blob', bytes) === entry.sha);
    return { history: decrypt(bytes, parent), revision };
  }
  const post = (route, body) => request(`/git/${route}`, { method: 'POST', body });
  async function save(history, revision) {
    check(revision === null || sha(revision));
    const snapshot = structuredClone(history);
    privateHistory(snapshot);
    if (revision === null) check(await readRef(true) === null);
    else {
      const current = await load();
      check(current.revision === revision);
      assertRetained(current.history, snapshot);
      if (isDeepStrictEqual(current.history, snapshot)) {
        check(await readRef(false) === revision);
        return revision;
      }
    }
    const bytes = encrypt(snapshot, revision);
    const blob = await post('blobs', { encoding: 'base64', content: bytes.toString('base64') });
    check(blob.sha === gitHash('blob', bytes));
    const tree = await post('trees', { tree: [{ path, mode: '100644', type: 'blob', sha: blob.sha }] });
    check(tree.sha === treeHash(blob.sha));
    const parents = revision === null ? [] : [revision];
    const commit = await post('commits', { message: 'Persist encrypted RepoPulse state', tree: tree.sha, parents, author, committer: author });
    check(sha(commit.sha) && commit.sha !== revision && commit.tree?.sha === tree.sha && Array.isArray(commit.parents) &&
      isDeepStrictEqual(commit.parents.map(p => p?.sha), parents));
    check(await readRef(revision === null) === revision);
    const result = revision === null ? await post('refs', { ref, sha: commit.sha }) :
      await request(`/git/${ref}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
    check(revisionOf(result) === commit.sha);
    return commit.sha;
  }
  return { load, save, head: () => readRef(false), checkMain };
}
