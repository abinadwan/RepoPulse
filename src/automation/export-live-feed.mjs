import { validatePublic } from './public-history.mjs';
import { validateLiveFeed } from '../history/live-feed-schema.mjs';
import { repositorySlug } from '../github/client.mjs';
import { parseTargets } from './targets.mjs';
import { validatePublicHealth } from '../health/public-projection.mjs';

export const liveFeedBytes = 16 * 1024 * 1024;
const utcDay = 86_400_000;

function projectSample(sample) {
  if (sample?.state === 'available') return [sample.value.count, sample.value.uniques, 'available'];
  return [null, null, sample?.state === 'partial' ? 'partial' : 'missing'];
}

export function matchRepository(target, metadata) {
  if (!metadata || !Number.isSafeInteger(metadata.id) || String(metadata.id) !== target.pin ||
      typeof metadata.full_name !== 'string') throw new Error('Repository identity could not be verified');
  if (repositorySlug(metadata.full_name) !== target.slug) throw new Error('Target name changed');
  if (!['public', 'private', 'internal'].includes(metadata.visibility) ||
      metadata.private !== (metadata.visibility !== 'public')) {
    throw new Error('Repository visibility could not be verified');
  }
  return metadata.visibility === 'public' ? metadata.full_name : null;
}

export async function exportLiveFeed(history, configuration, { resolve, updatedAt, health = null }) {
  validatePublic(history);
  const output = validateLiveFeed({ schemaVersion: 2, datasetKind: 'approved-public', updatedAt, ...(health ? { health: validatePublicHealth(health) } : {}), repositories: [] });
  const first = new Date(Date.parse(updatedAt.slice(0, 10)) - 3659 * utcDay).toISOString().slice(0, 10);
  const last = updatedAt.slice(0, 10);
  for (const target of parseTargets(configuration)) {
    if (!target.enabled) continue;
    const metadata = await resolve(target.slug, target.pin);
    const label = matchRepository(target, metadata);
    if (!label || target.publishFrom > last) continue;
    const series = history.repositories[target.pin]?.series;
    const views = series?.views ?? {};
    const clones = series?.clones ?? {};
    const daily = [];
    for (const date of [...new Set([...Object.keys(views), ...Object.keys(clones)])].sort()) {
      if (date < first || date < target.publishFrom || date > last) continue;
      const [v, uv, viewsState] = projectSample(views[date]);
      const [c, uc, clonesState] = projectSample(clones[date]);
      if (viewsState === 'missing' && clonesState === 'missing') continue;
      daily.push({ date, views: v, uniqueViews: uv, viewsState, clones: c, uniqueClones: uc, clonesState });
    }
    output.repositories.push({ label, eligibleStart: target.publishFrom > first ? target.publishFrom : first, daily });
  }
  const json = JSON.stringify(validateLiveFeed(output)) + '\n';
  if (Buffer.byteLength(json) > liveFeedBytes) throw new RangeError('Live feed exceeds the size limit');
  return json;
}
