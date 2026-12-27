import { normalizeApiTimestamp } from './api-timestamp.mjs';

const canonical = value => typeof value === 'string' && normalizeApiTimestamp(value) === value;
const withinObservedUpperBound = (value, rawBound) => {
  const bound = normalizeApiTimestamp(rawBound);
  if (bound === null) return false;
  // Actions timestamps without fractions identify the observed second.
  return rawBound.length === 20 ? Date.parse(value) < Date.parse(bound) + 1000 : value <= bound;
};
const positive = value => Number.isSafeInteger(value) && value > 0;
const keys = (value, expected) => value && typeof value === 'object' &&
  Object.keys(value).sort().join(',') === [...expected].sort().join(',');
const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export function validateHealthAttestation({ envelope, jobs, artifactCreatedAt, event }) {
  const { context, facts, observation, health } = envelope;
  const { startedAt, endedAt } = observation;
  const created = normalizeApiTimestamp(artifactCreatedAt);
  if (!canonical(startedAt) || !canonical(endedAt) || !canonical(health.asOf) ||
      (health.windowEnd !== undefined && (!canonical(health.windowEnd) ||
        health.windowEnd < startedAt || health.windowEnd > endedAt)) ||
      created === null || startedAt > endedAt || endedAt > health.asOf || !withinObservedUpperBound(health.asOf, artifactCreatedAt) ||
      !keys(facts, ['collection', 'publication'])) return false;
  if (!Array.isArray(jobs) || new Set(jobs.map(job => job.name)).size !== jobs.length ||
      jobs.some(job => job.run_id !== context.runId || job.run_attempt !== context.attempt || !positive(job.id))) return false;
  const inspect = jobs.find(job => job.name === 'inspect-evidence');
  const steps = inspect?.steps?.filter(step => step.name === 'Independently inspect publication after deployment');
  const inspectStart = normalizeApiTimestamp(steps?.[0]?.started_at);
  const inspectEnd = normalizeApiTimestamp(steps?.[0]?.completed_at);
  if (steps?.length !== 1 || steps[0].conclusion !== 'success' || !inspectStart || !inspectEnd ||
      inspectStart > startedAt || !withinObservedUpperBound(health.asOf, steps[0].completed_at)) return false;
  const completedJob = (name, fact) => {
    const job = jobs.find(item => item.name === name);
    const start = normalizeApiTimestamp(job?.started_at);
    return job?.id === fact.jobId && job.status === 'completed' && job.conclusion === 'success' &&
      start !== null && canonical(fact.completedAt) && start <= fact.completedAt &&
      normalizeApiTimestamp(job.completed_at) === fact.completedAt && fact.completedAt <= startedAt ? start : null;
  };
  if (facts.collection !== null) {
    const c = facts.collection;
    if (!keys(c, ['jobId', 'revision', 'wrote', 'persistedAt', 'readbackAt', 'completedAt', 'manualMode'])) return false;
    const start = completedJob('collect', c);
    if (!start || !sha(c.revision) || !canonical(c.readbackAt) || c.readbackAt < start ||
        c.readbackAt > c.completedAt || c.manualMode !== null &&
          (c.manualMode !== 'collect' || event !== 'workflow_dispatch') ||
        !(c.wrote === false && c.persistedAt === null || c.wrote === true &&
          canonical(c.persistedAt) && start <= c.persistedAt && c.persistedAt <= c.readbackAt)) return false;
  }
  if (facts.publication !== null) {
    const p = facts.publication;
    if (!keys(p, ['jobId', 'deploymentId', 'artifactId', 'collectionJobId',
      'feedDigest', 'completedAt', 'servedAt', 'source']) || !completedJob('deploy', p) ||
      !positive(p.deploymentId) || !positive(p.artifactId) || !digest(p.feedDigest) ||
      p.collectionJobId !== jobs.find(job => job.name === 'collect')?.id ||
      p.source !== 'authenticated-actions-metadata-and-served-bytes' || !canonical(p.servedAt) ||
      p.servedAt < endedAt || p.servedAt < p.completedAt || p.servedAt > health.asOf) return false;
  }
  return true;
}
