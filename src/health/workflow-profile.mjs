import { repoPulseWorkflowPath } from './actions-attempt.mjs';

// GitHub Contents is queried at the authenticated run head. Known Git blobs
// pin reviewed job meanings independently of the visible workflow path.
const definitions = new Map([
  ['989e84b77d4897073780948686bbbc6e210529bd', { role: 'legacy', jobs: ['build', 'deploy'] }],
  ['ef3158359fcdb795a4a417ab3b147101f4081a05', { role: 'legacy', jobs: ['build', 'deploy'] }],
  ['a16bbef4e9d34765668b52042a5867f3d496befa', { role: 'collection', jobs: ['collect', 'deploy'] }],
  ['241ad5ca58b6a35169e930418c01f7769931a330', { role: 'collection', jobs: ['collect', 'deploy', 'inspect-evidence'] }],
  ['361e34823f66c3bc4090b9fa60c38f9821656689', { role: 'collection', jobs: ['collect', 'deploy', 'inspect-evidence'] }]
]);

export const workflowDefinitionRoute = headSha =>
  `/repos/abinadwan/RepoPulse/contents/${repoPulseWorkflowPath}?ref=${headSha}`;

export function workflowProfile(blob) {
  return blob?.type === 'file' && blob.path === repoPulseWorkflowPath ? definitions.get(blob.sha) : undefined;
}
