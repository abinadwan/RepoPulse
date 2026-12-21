// Normalize already-acquired synthetic records. Never trust raw success flags as proof.
export function normalizeEvidence(input, verification) {
  if (!input || !Array.isArray(input.runs)) throw new TypeError('Invalid synthetic inventory');
  const bindings = verification?.bindings instanceof Map ? verification.bindings : new Map();
  const runs = input.runs.map(run => ({
    id: run.id, workflow: run.workflow, ref: run.ref, event: run.event, mode: run.mode, createdAt: run.createdAt,
    attempts: Array.isArray(run.attempts) ? run.attempts.map(a => {
      const verdict = bindings.get(`${run.id}:${a.number}`) ?? {};
      const collection = a.collection && { conclusion: a.collection.conclusion, completedAt: a.collection.completedAt,
        completeness: a.collection.completeness, metrics: { views: { state: 'unknown', value: null }, clones: { state: 'unknown', value: null } },
        persistence: { revisionMatches: verdict.collection === true && verdict.stateRevision === a.collection?.persistence?.revision,
          readback: verdict.collection === true && verdict.stateRevision === a.collection?.persistence?.readbackRevision },
        terminalObserved: verdict.skippedCollection === true, inventoryComplete: verdict.skippedCollection === true };
      const linked = verdict.deployment === true && verdict.publicationIdentity === a.deployment?.publication?.generated;
      const deployment = a.deployment && { conclusion: a.deployment.conclusion, completedAt: a.deployment.completedAt,
        terminalObserved: verdict.skippedDeployment === true, inventoryComplete: verdict.skippedDeployment === true,
        publication: linked ? a.deployment.publication : null };
      return { number: a.number, status: a.status, startedAt: a.startedAt, completedAt: a.completedAt, collection, deployment };
    }) : null
  }));
  return { runs, snapshotAt: input.observationEndedAt, observationStartedAt: input.observationStartedAt,
    observationEndedAt: input.observationEndedAt, asOfVerified: verification?.asOfVerified === true,
    inventoryComplete: verification?.inventoryComplete === true,
    lastVerifiedCollectionAt: verification?.historical?.verified ? verification.historical.collectedAt : null,
    servedAt: null };
}
