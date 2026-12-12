import { constants } from 'node:fs';
import { lstat, open, realpath, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { join, resolve } from 'node:path';
import { collect } from '../github/collector.mjs';
import { emptyHistory, maxHistoryBytes, mergeCollection, validateHistory } from './history.mjs';

async function directory(root) {
  const path = resolve(root);
  const actual = await realpath(path);
  const equivalent = process.platform === 'win32' ? actual.toLowerCase() === path.toLowerCase() : actual === path;
  if (!equivalent || !(await lstat(path)).isDirectory()) throw new Error('Unsafe history directory');
  return path;
}
async function load(path) {
  const entry = await lstat(path);
  if (!entry.isFile() || entry.nlink !== 1 || entry.size > maxHistoryBytes) throw new Error('Unsafe history file');
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxHistoryBytes || stat.ino !== entry.ino || stat.dev !== entry.dev) throw new Error('Unsafe history file');
    const buffer = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new Error('History changed during read');
    const bytes = buffer.subarray(0, offset);
    return { bytes, history: validateHistory(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))) };
  } finally { await handle.close(); }
}
async function replace(root, destination, bytes, install) {
  const temp = join(root, `.history-${randomUUID()}.tmp`);
  const handle = await open(temp, 'wx', 0o600);
  let installed = false;
  try {
    try { await handle.writeFile(bytes); await handle.sync(); }
    finally { await handle.close(); }
    await install(temp, destination);
    installed = true;
  } finally {
    if (!installed) await unlink(temp);
  }
}
export async function readHistorySnapshot(root) {
  return load(join(await directory(root), 'history.json'));
}
export async function readHistory(root) {
  return (await readHistorySnapshot(root)).history;
}
export async function updateHistory(root, datasetKind, update, { rewrite = false, requireExisting = false, install = rename } = {}) {
  const initial = emptyHistory(datasetKind);
  const dir = await directory(root);
  const path = join(dir, 'history.json'), lockPath = join(dir, 'history.lock');
  const lock = await open(lockPath, 'wx', 0o600);
  try {
    let prior;
    try { prior = await load(path); }
    catch (error) { if (error.code !== 'ENOENT' || requireExisting) throw error; }
    if (prior && prior.history.datasetKind !== datasetKind) throw new Error('Unexpected dataset kind');
    const baseline = prior && structuredClone(prior.history);
    const result = validateHistory(await update(prior?.history ?? initial));
    if (result.datasetKind !== datasetKind) throw new Error('Unexpected dataset kind');
    const bytes = Buffer.from(JSON.stringify(result) + '\n');
    if (bytes.length > maxHistoryBytes) throw new Error('History exceeds size limit');
    if (!rewrite && baseline && isDeepStrictEqual(baseline, result)) return result;
    if (prior) await replace(dir, join(dir, 'history.previous.json'), prior.bytes, install);
    await replace(dir, path, bytes, install);
    return result;
  } finally {
    try { await lock.close(); }
    finally { await unlink(lockPath); }
  }
}
export function migrateHistory(root, datasetKind) {
  return updateHistory(root, datasetKind, history => history, { rewrite: true, requireExisting: true });
}
export async function runCollection(root, configuration, { datasetKind = 'private', collector } = {}) {
  if (datasetKind === 'synthetic' && (typeof collector?.transport !== 'function' || typeof collector?.auth !== 'function')) throw new Error('Synthetic collection requires isolated transport and authentication');
  let collection;
  const history = await updateHistory(root, datasetKind, async previous => {
    collection = await collect(configuration, collector);
    return mergeCollection(previous, collection);
  });
  return { history, collection };
}
export async function collectHistory(root, configuration, options) {
  return (await runCollection(root, configuration, options)).history;
}
