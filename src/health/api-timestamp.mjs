// GitHub API UTC timestamps use seconds or exactly millisecond precision.
// Round-trip the canonical form to reject calendar/time rollover by Date.parse.
export function normalizeApiTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null;
  const canonical = value.length === 20 ? value.slice(0, -1) + '.000Z' : value;
  const instant = Date.parse(canonical);
  return Number.isFinite(instant) && new Date(instant).toISOString() === canonical ? canonical : null;
}
