import { realpath } from 'node:fs/promises';
import { collectConfigured } from './collect.mjs';
import { githubStorage } from './github-storage.mjs';
import { persistCollection } from './persist.mjs';

try {
  const { REPOPULSE_TARGETS_JSON: targets, REPOPULSE_GITHUB_TOKEN: token } = process.env;
  if (!targets || !token || Buffer.byteLength(targets) > 64 * 1024 || process.argv.length !== 3) throw new Error();
  const root = await realpath(process.argv[2]);
  const storage = githubStorage(root, { token: process.env.REPOPULSE_STORAGE_TOKEN });
  delete process.env.REPOPULSE_STORAGE_TOKEN;
  const configuration = JSON.parse(targets);
  const totals = await persistCollection({ ...storage, collect: () => collectConfigured(root, configuration) });
  const incomplete = totals.status === 'incomplete';
  console.log(JSON.stringify(totals));
  if (incomplete) process.exitCode = 2;
} catch {
  console.error('Private collection failed; no upstream details logged.');
  process.exitCode = 1;
}
