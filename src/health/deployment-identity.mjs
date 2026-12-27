const positive = n => Number.isSafeInteger(n) && n > 0;
const time = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? Date.parse(x) : null;

// The deployment statuses, rather than the Pages action outputs, bind a deployment
// to the exact attempt-specific Actions job. All pages must fit the bounded reader.
export async function resolveDeploymentIdentity({ context, jobs, getDeployments, get, wait = ms =>
  new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!context || !positive(context.runId) || !positive(context.attempt) ||
      typeof context.headSha !== 'string' || !Array.isArray(jobs) ||
      typeof getDeployments !== 'function' || typeof get !== 'function') throw Error('Deployment inventory unavailable');
  const candidates = jobs.filter(j => j.name === 'deploy' && j.run_id === context.runId &&
    j.run_attempt === context.attempt && j.conclusion === 'success' && positive(j.id));
  if (candidates.length !== 1) throw Error('Deployment job unavailable');
  const job = candidates[0], steps = job.steps?.filter(s => s.name === 'Deploy verified live site');
  if (steps?.length !== 1 || steps[0].conclusion !== 'success' ||
      time(steps[0].started_at) === null || time(steps[0].completed_at) === null ||
      time(job.completed_at) === null) throw Error('Deployment chronology unavailable');
  const url = `https://github.com/abinadwan/RepoPulse/actions/runs/${context.runId}/job/${job.id}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const deployments = await getDeployments();
    if (!Array.isArray(deployments) || deployments.length >= 100) throw Error('Ambiguous deployment inventory');
    const matches = [];
    for (const deployment of deployments) {
      if (!positive(deployment.id) || deployment.environment !== 'github-pages' ||
          deployment.sha !== context.headSha || deployment.task !== 'deploy' ||
          !['main', context.headSha].includes(deployment.ref) ||
          time(deployment.created_at) === null ||
          time(deployment.created_at) < time(steps[0].started_at) - 120000 ||
          time(deployment.created_at) > time(job.completed_at)) continue;
      const statuses = await get(`/deployments/${deployment.id}/statuses?per_page=100&page=1`);
      if (!Array.isArray(statuses) || statuses.length >= 100) throw Error('Ambiguous deployment statuses');
      if (statuses.some(s => s.state === 'failure' && s.log_url === url &&
        s.target_url === url)) throw Error('Contradictory deployment status');
      const successful = statuses.filter(s => s.state === 'success' && s.log_url === url &&
        s.target_url === url && s.environment_url === 'https://abinadwan.github.io/RepoPulse/' &&
        time(s.created_at) !== null && time(s.created_at) >= time(steps[0].completed_at) &&
        time(s.created_at) >= time(deployment.created_at) &&
        time(s.created_at) <= time(job.completed_at) + 120000);
      if (successful.length > 1) throw Error('Ambiguous deployment status');
      if (successful.length === 1) matches.push({ deploymentId: deployment.id, statuses });
    }
    if (matches.length > 1) throw Error('Ambiguous deployment identity');
    if (matches.length === 1) return { ...matches[0], deployments };
    if (attempt < 2) await wait(2000);
  }
  throw Error('Deployment identity unavailable');
}
