import { normalizeApiTimestamp } from './api-timestamp.mjs';

export const repoPulseRepository = 'abinadwan/RepoPulse';
export const repoPulseWorkflowPath = '.github/workflows/live-pages.yml';

export function isRepoPulseWorkflowPath(path) {
  return path === repoPulseWorkflowPath ||
    path === `${repoPulseRepository}/${repoPulseWorkflowPath}@refs/heads/main`;
}

export function bindActionsAttempt({ run, attempt, number, workflowId, repositoryId }) {
  const runCreatedAt = normalizeApiTimestamp(run?.created_at);
  const attemptCreatedAt = normalizeApiTimestamp(attempt?.created_at);
  const trusted = record => record != null && record.id === run?.id &&
    Number.isSafeInteger(record.id) && record.id > 0 &&
    record.repository?.id === repositoryId && record.repository.full_name === repoPulseRepository &&
    record.workflow_id === workflowId && isRepoPulseWorkflowPath(record.path) &&
    record.head_branch === 'main' && record.head_sha === run.head_sha &&
    /^[0-9a-f]{40}$/.test(record.head_sha ?? '') &&
    record.event === run.event && ['schedule', 'workflow_dispatch'].includes(record.event);
  if (!trusted(run) || !trusted(attempt) || !Number.isSafeInteger(number) || number < 1 ||
      !Number.isSafeInteger(run.run_attempt) || run.run_attempt < number || attempt.run_attempt !== number ||
      runCreatedAt === null || attemptCreatedAt === null || attemptCreatedAt < runCreatedAt) return null;
  return { runCreatedAt, attemptCreatedAt };
}
