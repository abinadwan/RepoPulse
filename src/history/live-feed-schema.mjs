// Kept self-contained so the Pages builder can embed the same validator in the browser.
export function validateLiveFeed(feed) {
  const object = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
  const date = text => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    Number.isFinite(Date.parse(text)) && new Date(text).toISOString().slice(0, 10) === text;
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const validGroup = (state, total, uniques) => state === 'available'
    ? count(total) && count(uniques) && uniques <= total
    : (state === 'partial' || state === 'missing') && total === null && uniques === null;
  const reject = () => { throw new TypeError('Invalid live feed'); };

  if (!(object(feed, ['schemaVersion', 'datasetKind', 'updatedAt', 'repositories']) || object(feed, ['schemaVersion', 'datasetKind', 'updatedAt', 'health', 'repositories'])) ||
      feed.schemaVersion !== 2 || feed.datasetKind !== 'approved-public' ||
      typeof feed.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(feed.updatedAt) ||
      !Number.isFinite(Date.parse(feed.updatedAt)) || new Date(feed.updatedAt).toISOString() !== feed.updatedAt ||
      !Array.isArray(feed.repositories) || feed.repositories.length > 100) reject();
  const healthStamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  if (feed.health !== undefined) {
    const legacyHealth = object(feed.health, ['overall', 'freshness', 'latest', 'rates', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt']);
    const qualifiedHealth = object(feed.health, ['overall', 'freshness', 'latest', 'rates', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt', 'rateWindow', 'statusObservedAt', 'lastVerified']);
    const window = feed.health.rateWindow;
    const hasRates = ['collection', 'deployment', 'pipeline'].some(key => feed.health.rates?.[key] !== null);
    if ((!legacyHealth && !qualifiedHealth) ||
        !['healthy', 'degraded', 'critical', 'unknown'].includes(feed.health.overall) ||
        !['fresh', 'stale', 'critical', 'unknown'].includes(feed.health.freshness) ||
        !object(feed.health.latest, ['collection', 'deployment', 'pipeline']) ||
        !['collection', 'deployment', 'pipeline'].every(key => ['success', 'failed', 'cancelled', 'timed_out', 'skipped', 'unknown'].includes(feed.health.latest[key])) ||
        !object(feed.health.rates, ['collection', 'deployment', 'pipeline']) ||
        !['collection', 'deployment', 'pipeline'].every(key => feed.health.rates[key] === null || feed.health.rates[key] !== undefined && typeof feed.health.rates[key] === 'object' && !Array.isArray(feed.health.rates[key]) && Object.keys(feed.health.rates[key]).length === 2 && Number.isSafeInteger(feed.health.rates[key].successful) && Number.isSafeInteger(feed.health.rates[key].eligible) && feed.health.rates[key].eligible > 0 && feed.health.rates[key].successful >= 0 && feed.health.rates[key].successful <= feed.health.rates[key].eligible) ||
        (feed.health.lastSuccessfulCollectionAt !== null && !healthStamp(feed.health.lastSuccessfulCollectionAt)) ||
        (feed.health.lastSuccessfulDeploymentAt !== null && !healthStamp(feed.health.lastSuccessfulDeploymentAt)) ||
        (qualifiedHealth && ((feed.health.statusObservedAt !== null && (!healthStamp(feed.health.statusObservedAt) || feed.health.statusObservedAt > feed.updatedAt ||
          Object.values(feed.health.latest).every(value => value === 'unknown'))) ||
          (feed.health.lastVerified !== null && (!object(feed.health.lastVerified, ['collection', 'deployment', 'pipeline', 'observedAt']) ||
            !['collection', 'deployment', 'pipeline'].every(key => ['success', 'failed', 'cancelled', 'timed_out', 'skipped', 'unknown'].includes(feed.health.lastVerified[key])) ||
            !healthStamp(feed.health.lastVerified.observedAt) || feed.health.lastVerified.observedAt > feed.updatedAt ||
            Date.parse(feed.updatedAt) - Date.parse(feed.health.lastVerified.observedAt) > 30 * 3_600_000 ||
            !['collection', 'deployment', 'pipeline'].some(key => feed.health.lastVerified[key] !== 'unknown') ||
            (feed.health.lastVerified.pipeline === 'success' &&
              (feed.health.lastVerified.collection !== 'success' || feed.health.lastVerified.deployment !== 'success' ||
               !healthStamp(feed.health.lastSuccessfulCollectionAt) || !healthStamp(feed.health.lastSuccessfulDeploymentAt) ||
               feed.health.lastSuccessfulCollectionAt > feed.health.lastSuccessfulDeploymentAt ||
               feed.health.lastSuccessfulDeploymentAt > feed.health.lastVerified.observedAt)))) ||
          (window !== null && (!object(window, ['start', 'end', 'calculatedAt']) ||
            !healthStamp(window.start) || !healthStamp(window.end) || !healthStamp(window.calculatedAt) ||
            Date.parse(window.start) !== Date.parse(window.end) - 30 * 86_400_000 ||
            window.end > window.calculatedAt || window.calculatedAt > feed.updatedAt)) ||
          (hasRates && window === null) || (window !== null && !hasRates)))) reject();
  }

  const names = new Set();
  const lastDate = feed.updatedAt.slice(0, 10);
  const firstDate = Date.parse(lastDate) - 3659 * 86_400_000;
  for (const repo of feed.repositories) {
    const legacy = object(repo, ['label', 'daily']);
    const withBoundary = object(repo, ['label', 'eligibleStart', 'daily']);
    if ((!legacy && !withBoundary) || typeof repo.label !== 'string' ||
        !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo.label) ||
        /\/\.{1,2}$|github_pat_|gh[pousr]_/i.test(repo.label) || names.has(repo.label.toLowerCase()) ||
        !Array.isArray(repo.daily) || repo.daily.length > 3660) reject();
    if (withBoundary && (!date(repo.eligibleStart) || repo.eligibleStart > lastDate ||
        Date.parse(repo.eligibleStart) < firstDate)) reject();
    names.add(repo.label.toLowerCase());
    let prior = '';
    for (const row of repo.daily) {
      if (!object(row, ['date', 'views', 'uniqueViews', 'viewsState', 'clones', 'uniqueClones', 'clonesState']) ||
          !date(row.date) || row.date <= prior || row.date > lastDate || Date.parse(row.date) < firstDate ||
          (withBoundary && row.date < repo.eligibleStart) ||
          (row.date === lastDate && (row.viewsState === 'available' || row.clonesState === 'available')) ||
          !validGroup(row.viewsState, row.views, row.uniqueViews) ||
          !validGroup(row.clonesState, row.clones, row.uniqueClones) ||
          (row.viewsState === 'missing' && row.clonesState === 'missing')) reject();
      prior = row.date;
    }
  }
  return feed;
}
