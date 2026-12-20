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

  if (!object(feed, ['schemaVersion', 'datasetKind', 'updatedAt', 'repositories']) ||
      feed.schemaVersion !== 2 || feed.datasetKind !== 'approved-public' ||
      typeof feed.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(feed.updatedAt) ||
      !Number.isFinite(Date.parse(feed.updatedAt)) || new Date(feed.updatedAt).toISOString() !== feed.updatedAt ||
      !Array.isArray(feed.repositories) || feed.repositories.length > 100) reject();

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
