import { validateConfiguration } from '../github/collector.mjs';
import { day } from '../history/history.mjs';
import { repositorySlug } from '../github/client.mjs';

// JSON.parse normally collapses duplicate names and rounds numbers. Both can
// silently change a disclosure decision or the contents of an import.
export function parseJson(text) {
  const fail = () => { throw new Error('Invalid input JSON'); };
  try {
    const data = JSON.parse(text, (_, value, context) => {
      if (typeof value === 'number' && (!Number.isSafeInteger(value) || String(value) !== context.source)) fail();
      return value;
    });
    const keys = [];
    // Syntax has been checked. Skip string contents, including escaped quotes.
    for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
      const token = match[0];
      if (token === '{') keys.push(new Set());
      else if (token === '}') keys.pop();
      else if (token.endsWith(':')) {
        const key = JSON.parse(token.slice(0, -1));
        if (keys.at(-1).has(key)) fail();
        keys.at(-1).add(key);
      }
    }
    return data;
  } catch { fail(); }
}

export function collectorConfig(config) {
  const { selfMonitoring, ...collector } = config;
  return { ...collector, repositories: config.repositories.map(({publishFrom, ...target}) => target) };
}

export function parseTargets(config) {
  if (Object.hasOwn(config, 'selfMonitoring') && typeof config.selfMonitoring !== 'boolean') {
    throw new Error('Invalid self-monitoring approval');
  }
  return validateConfiguration(collectorConfig(config)).map((target, i) => ({
    ...target, publishFrom: day(config.repositories[i].publishFrom)
  }));
}

export function checkDestination(targets, repository, repositoryId, selfMonitoring = false) {
  const slug = repositorySlug(repository);
  const own = targets.filter(t => t.enabled && t.pin === repositoryId && t.slug === slug);
  if (typeof repositoryId !== 'string' || !/^[1-9]\d*$/.test(repositoryId) ||
      (selfMonitoring === true && own.length !== 1) ||
      targets.some(t => t.enabled && (t.pin === repositoryId || t.slug === slug) &&
        !(selfMonitoring === true && t.pin === repositoryId && t.slug === slug))) {
    throw new Error('Invalid storage destination');
  }
}
