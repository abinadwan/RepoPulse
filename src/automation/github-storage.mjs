import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { maxHistoryBytes, validateHistory } from '../history/history.mjs';
import { readHistorySnapshot } from '../history/store.mjs';

const path = 'history.json';
const saveResponseReasons = new Map([
  [401, 'http_401'], [403, 'http_403'], [404, 'http_404'],
  [409, 'http_409'], [422, 'http_422'], [429, 'http_429'],
]);
const saveFailureReasons = new WeakMap();
export const githubSaveFailureReason = error => saveFailureReasons.get(error);
const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const validate = bytes => {
  if (bytes.length > maxHistoryBytes || validateHistory(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))).datasetKind !== 'private') throw new Error('Invalid private history');
};

export function validateStorageDestination({ repository, repositoryId, branch }) {
  if (typeof repository !== 'string' || !/^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i.test(repository) || /\/\.{1,2}$/.test(repository) ||
      !Number.isSafeInteger(repositoryId) || repositoryId < 1 ||
      typeof branch !== 'string' || !branch.isWellFormed() || branch.startsWith('-') || branch.startsWith('refs/') || branch === '@' ||
      /[\x00-\x20\x7f~^:?*\[\\]|\.\.|@\{|\.$/.test(branch) ||
      branch.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock'))) throw new Error('Invalid storage destination');
}

export function githubStorage(root, { repository, repositoryId, branch, token, transport = fetch } = {}) {
  validateStorageDestination({ repository, repositoryId, branch });
  const base = `https://api.github.com/repos/${repository}`;
  const branchRef = encodeURIComponent(branch);
  if (typeof token !== 'string' || !token.trim()) throw new Error('Missing storage credential');
  async function request(route, method = 'GET', body, accept = 'application/vnd.github+json') {
    return transport(base + route, { method, redirect: 'error', signal: AbortSignal.timeout(30000), headers: {
      authorization: `Bearer ${token}`, accept, 'x-github-api-version': '2026-03-10', ...(body ? { 'content-type': 'application/json' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }
  async function verifyDestination() {
    const response = await request('');
    if (response.status !== 200) throw new Error('Storage identity unavailable');
    const info = await response.json();
    if (info.id !== repositoryId || info.full_name !== repository || info.private !== true || info.visibility !== 'private' || info.default_branch !== branch || info.archived !== false) throw new Error('Unexpected storage identity');
  }
  const file = join(root, path);
  return {
    async restore() {
      await verifyDestination();
      const response = await request(`/branches/${branchRef}`);
      if (response.status !== 200) throw new Error('Storage branch unavailable; initialize it separately');
      const head = (await response.json()).commit?.sha;
      if (!sha(head)) throw new Error('Invalid storage branch revision');
      const contents = await request(`/contents/${path}?ref=${head}`, 'GET', undefined, 'application/vnd.github.object+json');
      if (contents.status !== 200) throw new Error('Storage history unavailable; initialize it separately');
      const entry = await contents.json();
      if (entry.type !== 'file' || entry.path !== path || !sha(entry.sha) || !Number.isSafeInteger(entry.size) || entry.size < 1 || entry.size > maxHistoryBytes) throw new Error('Invalid storage file metadata');
      const raw = await request(`/contents/${path}?ref=${head}`, 'GET', undefined, 'application/vnd.github.raw+json');
      if (raw.status !== 200 || !raw.body) throw new Error('Storage history unreadable');
      const reader = raw.body.getReader(), chunks = [];
      let length = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > entry.size) throw new Error('Invalid storage history size');
          chunks.push(value);
        }
      } finally { await reader.cancel(); }
      if (length !== entry.size) throw new Error('Invalid storage history size');
      const bytes = Buffer.concat(chunks);
      const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      if (blob !== entry.sha) throw new Error('Storage history does not match pinned blob');
      validate(bytes);
      await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
      return { blob: entry.sha, bytes };
    },
    async save(revision) {
      if (!sha(revision?.blob)) throw new Error('Invalid restored storage revision');
      const { bytes, history } = await readHistorySnapshot(root);
      if (history.datasetKind !== 'private') throw new Error('Invalid private history');
      await verifyDestination();
      if (bytes.equals(revision.bytes)) {
        const current = await request(`/contents/${path}?ref=${branchRef}`, 'GET', undefined, 'application/vnd.github.object+json');
        if (current.status !== 200) throw new Error('Storage revision changed or unavailable');
        const entry = await current.json();
        if (entry.type !== 'file' || entry.path !== path || entry.sha !== revision.blob) throw new Error('Storage revision changed');
        return;
      }
      const response = await request(`/contents/${path}`, 'PUT', { message: 'Update private metrics history', branch, sha: revision.blob, content: bytes.toString('base64') });
      if (response.status !== 200) {
        const error = new Error('Private history save rejected; do not retry without restoring');
        const reason = saveResponseReasons.get(response.status);
        if (reason) saveFailureReasons.set(error, reason);
        throw error;
      }
      await response.body?.cancel();
    },
  };
}
