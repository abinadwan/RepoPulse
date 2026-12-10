import { realpath } from 'node:fs/promises';
import { collectConfigured } from './collect.mjs';

try {
  const { REPOPULSE_TARGETS_JSON: targets, REPOPULSE_GITHUB_TOKEN: token } = process.env;
  if (!targets || !token || Buffer.byteLength(targets) > 64 * 1024 || process.argv.length !== 3) throw new Error();
  const root = await realpath(process.argv[2]);
  const totals = await collectConfigured(root, JSON.parse(targets));
  const incomplete = totals.partial > 0 || totals.unavailable > 0;
  console.log(JSON.stringify({ status: incomplete ? 'incomplete' : 'available', ...totals }));
  if (incomplete) process.exitCode = 2;
} catch {
  console.error('Private collection failed; no upstream details logged.');
  process.exitCode = 1;
}
