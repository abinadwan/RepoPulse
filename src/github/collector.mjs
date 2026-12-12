import { ApiError, createClient, repositorySlug } from './client.mjs';
import { metadata, traffic, rankings, normalizeInventory } from './normalize.mjs';

const series = ['metadata', 'views', 'clones', 'referrers', 'paths', 'releases'];
function verified(input, pin, slug) {
  const result = metadata(input);
  if (result.identity.id !== pin || (slug && result.identity.slug !== slug)) throw new ApiError('identity_mismatch');
  return result;
}
const safe = error => error instanceof ApiError ? { kind: error.kind, httpStatus: error.httpStatus, retryable: error.retryable } : { kind: 'invalid_response', httpStatus: null, retryable: false };

export function validateConfiguration(configuration) {
  if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration) || Object.keys(configuration).some(key => !['schemaVersion', 'repositories'].includes(key)) || configuration.schemaVersion !== 1 || !Array.isArray(configuration.repositories) || configuration.repositories.length > 100) throw new ApiError('invalid_response');
  const slugs = new Set(), ids = new Set(), targets = [];
  for (const target of configuration.repositories) {
    if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).some(key => !['owner', 'repo', 'expectedId', 'enabled'].includes(key)) || typeof target.owner !== 'string' || typeof target.repo !== 'string' || typeof target.enabled !== 'boolean') throw new ApiError('invalid_response');
    const slug = repositorySlug(`${target.owner}/${target.repo}`), pin = target.expectedId;
    if (typeof pin !== 'string' || !/^[1-9]\d{0,15}$/.test(pin) || !Number.isSafeInteger(Number(pin)) || slugs.has(slug) || ids.has(pin)) throw new ApiError('invalid_response');
    slugs.add(slug); ids.add(pin);
    targets.push({ slug, pin, enabled: target.enabled });
  }
  return targets;
}

export async function collect(configuration, { log = () => {}, now = Date.now, ...options } = {}) {
  const targets = validateConfiguration(configuration);
  const client = createClient({ ...options, now });
  const results = [];
  for (const target of targets.filter(t => t.enabled)) {
    const result = { expectedId: target.pin, identity: null, operations: {} };
    let resolved, resolutionError;
    try { resolved = verified(await client.resolve(target.slug, target.pin), target.pin); } catch (error) { resolutionError = error; }
    const slug = resolved?.identity.slug;
    if (resolved) result.identity = resolved.identity;
    for (const op of series) {
      const attemptedAt = new Date(now()).toISOString();
      try {
        if (!resolved) throw resolutionError;
        const before = verified(await client.get(slug, 'metadata'), target.pin, slug);
        let value, partial = false;
        if (op === 'metadata') value = before.metrics;
        else if (op === 'views' || op === 'clones') {
          const response = await client.get(slug, op);
          value = traffic(op, response, new Date(now()).toISOString().slice(0, 10));
        } else if (op === 'referrers' || op === 'paths') value = rankings(op, await client.get(slug, op), slug);
        else {
          const inventory = normalizeInventory(await client.pages(slug, 'releases'), 'release');
          partial = inventory.partial;
          const releases = [], assetsSeen = new Map(), conflicts = new Set(), conflictedReleases = new Set();
          for (const release of inventory.items) {
            try {
              verified(await client.get(slug, 'metadata', undefined, 2), target.pin, slug);
              const assets = normalizeInventory(await client.pages(slug, 'assets', release.id, 2), 'asset');
              verified(await client.get(slug, 'metadata', undefined, 1), target.pin, slug);
              for (const assetId of assets.observed) {
                if (assetsSeen.has(assetId)) {
                  conflicts.add(assetId);
                  conflictedReleases.add(assetsSeen.get(assetId));
                  conflictedReleases.add(release.id);
                } else assetsSeen.set(assetId, release.id);
              }
              partial ||= assets.partial;
              releases.push({ ...release, assetsState: assets.partial ? 'partial' : 'available', assets: assets.items });
            } catch (error) {
              if (error?.kind === 'identity_mismatch') throw error;
              partial = true;
              releases.push({ ...release, assetsState: 'unavailable', assets: null, error: safe(error) });
            }
          }
          for (const release of releases) {
            if (!conflictedReleases.has(release.id)) continue;
            release.assets = release.assets.filter(asset => !conflicts.has(asset.id));
            release.assetsState = 'partial';
            partial = true;
          }
          value = { releases };
        }
        verified(await client.get(slug, 'metadata'), target.pin, slug);
        const observedAt = new Date(now()).toISOString();
        result.operations[op] = { attemptedAt, observedAt, lastSuccessAt: partial ? null : observedAt, outcome: partial ? 'partial' : 'available', value, error: partial ? safe(new ApiError('incomplete')) : null };
      } catch (error) {
        result.operations[op] = { attemptedAt, observedAt: null, lastSuccessAt: null, outcome: 'unavailable', value: null, error: safe(error) };
      }
      const { outcome, error } = result.operations[op];
      try { log({ operation: op, outcome, kind: error?.kind ?? null }); } catch { /* Logging must not replace collection results. */ }
    }
    results.push(result);
  }
  return { schemaVersion: 1, results };
}
