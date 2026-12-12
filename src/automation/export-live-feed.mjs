import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { validateHistory } from '../history/history.mjs';
import { validateLiveFeed } from '../history/live-feed-schema.mjs';
import { readHistory } from '../history/store.mjs';
import { ApiError, createClient, repositorySlug, validToken } from '../github/client.mjs';
import { validateConfiguration } from '../github/collector.mjs';

export const liveFeedBytes = 16 * 1024 * 1024;
const utcDay = 86_400_000;

function projectSample(sample) {
  if (sample?.state === 'available') return [sample.value.count, sample.value.uniques, 'available'];
  return [null, null, sample?.state === 'partial' ? 'partial' : 'missing'];
}

function matchRepository(target, metadata) {
  if (!metadata || !Number.isSafeInteger(metadata.id) || String(metadata.id) !== target.pin ||
      typeof metadata.full_name !== 'string') throw new Error('Repository identity could not be verified');
  repositorySlug(metadata.full_name);
  if (!['public', 'private', 'internal'].includes(metadata.visibility) ||
      metadata.private !== (metadata.visibility !== 'public')) {
    throw new Error('Repository visibility could not be verified');
  }
  return metadata.visibility === 'public' ? metadata.full_name : null;
}

export async function exportLiveFeed(history, configuration, { resolve, updatedAt }) {
  validateHistory(history);
  const output = validateLiveFeed({ schemaVersion: 2, datasetKind: 'approved-public', updatedAt, repositories: [] });
  const first = new Date(Date.parse(updatedAt.slice(0, 10)) - 3659 * utcDay).toISOString().slice(0, 10);
  const last = updatedAt.slice(0, 10);
  for (const target of validateConfiguration(configuration)) {
    if (!target.enabled) continue;
    let metadata;
    try { metadata = await resolve(target.slug, target.pin); }
    catch (error) {
      if (error instanceof ApiError && ['inaccessible', 'forbidden'].includes(error.kind)) continue;
      throw error;
    }
    const label = matchRepository(target, metadata);
    if (!label) continue;
    const series = history.repositories[target.pin]?.series;
    const views = series?.views ?? {};
    const clones = series?.clones ?? {};
    const daily = [];
    for (const date of [...new Set([...Object.keys(views), ...Object.keys(clones)])].sort()) {
      if (date < first || date > last) continue;
      const [v, uv, viewsState] = projectSample(views[date]);
      const [c, uc, clonesState] = projectSample(clones[date]);
      if (viewsState === 'missing' && clonesState === 'missing') continue;
      daily.push({ date, views: v, uniqueViews: uv, viewsState, clones: c, uniqueClones: uc, clonesState });
    }
    output.repositories.push({ label, daily });
  }
  const json = JSON.stringify(validateLiveFeed(output)) + '\n';
  if (Buffer.byteLength(json) > liveFeedBytes) throw new RangeError('Live feed exceeds the size limit');
  return json;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , root, destination, extra] = process.argv;
    const { REPOPULSE_TARGETS_JSON: targets, REPOPULSE_GITHUB_TOKEN: token } = process.env;
    if (!root || !destination || extra !== undefined || process.env.REPOPULSE_PUBLIC_EXPORT_ENABLED !== 'true' ||
        !targets || Buffer.byteLength(targets) > 64 * 1024 || !validToken(token)) throw new Error();
    const history = await readHistory(root);
    if (history.datasetKind !== 'private') throw new Error();
    const json = await exportLiveFeed(history, JSON.parse(targets), {
      resolve: createClient({ auth: () => token }).resolve,
      updatedAt: new Date().toISOString()
    });
    await writeFile(destination, json, { flag: 'wx', mode: 0o600 });
    console.log(createHash('sha256').update(json).digest('hex'));
  } catch {
    console.error('Live export refused.');
    process.exitCode = 1;
  }
}
