// Normalize already-acquired synthetic records. Never trust raw success flags as proof.
export function normalizeEvidence(input, verification) {
  if (!input || !Array.isArray(input.runs)) throw new TypeError('Invalid synthetic inventory');
  const bound = verification?.evidenceIdentity === JSON.stringify(input.runs) &&
    verification?.observationIdentity === JSON.stringify([input.observationStartedAt, input.observationEndedAt]);
  const bindings = bound && verification?.bindings instanceof Map ? verification.bindings : new Map();
  const runs = input.runs.map(run => ({
    id: run.id, workflow: run.workflow, ref: run.ref, event: run.event, mode: run.mode, createdAt: run.createdAt,
    attempts: Array.isArray(run.attempts) ? run.attempts.map(a => {
      const verdict = bindings.get(`${run.id}:${a.number}`) ?? {};
      const collection = a.collection && { conclusion: a.collection.conclusion, completedAt: a.collection.completedAt,
        completeness: a.collection.completeness, metrics: { views: { state: 'unknown', value: null }, clones: { state: 'unknown', value: null } },
        persistence: { revisionMatches: verdict.collection === true && verdict.stateRevision === a.collection?.persistence?.revision,
          readback: verdict.collection === true && verdict.stateRevision === a.collection?.persistence?.readbackRevision,
          wrote: a.collection?.persistence?.wrote === false ? false : true,
          persistedAt: a.collection?.persistence?.persistedAt ?? null,
          readbackAt: a.collection?.persistence?.readbackAt ?? null },
        terminalObserved: verdict.skippedCollection === true, inventoryComplete: verdict.skippedCollection === true };
      const linked = verdict.deployment === true && verdict.publicationIdentity === a.deployment?.publication?.generated;
      const deployment = a.deployment && { conclusion: a.deployment.conclusion, completedAt: a.deployment.completedAt,
        terminalObserved: verdict.skippedDeployment === true, inventoryComplete: verdict.skippedDeployment === true,
        publication: linked ? { generated: a.deployment.publication.generated, uploaded: a.deployment.publication.uploaded,
          deployed: a.deployment.publication.deployed, served: a.deployment.publication.served,
          deploymentSucceeded: true, revisionMatches: true, deploymentIdMatches: true, servedVerified: true } : null };
      return { number: a.number, status: a.status, startedAt: a.startedAt, completedAt: a.completedAt, collection, deployment };
    }) : null
  }));
  return { runs, snapshotAt: input.observationEndedAt, observationStartedAt: input.observationStartedAt,
    observationEndedAt: input.observationEndedAt, asOfVerified: bound && verification?.asOfVerified === true,
    inventoryComplete: bound && verification?.inventoryComplete === true,
    lastVerifiedCollectionAt: bound && verification?.historical?.verified ? verification.historical.collectedAt : null,
    servedAt: null };
}
