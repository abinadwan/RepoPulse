// A synthetic witness is not a credential or proof by itself. The independent test verifier
// receives the complete binding; a raw Boolean or matching hash cannot authenticate itself.
export function validateProofEnvelope(raw, context = {}, verifyWitness = context.attest) {
  const unknown = { state: 'unknown', collection: { verified: false }, deployment: { verified: false },
    historical: { verified: false }, asOfVerified: false, inventoryComplete: false };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.version !== 1 || !Array.isArray(raw.runs) ||
      raw.runs.length > 5000 || typeof verifyWitness !== 'function') return unknown;
  const attest = (kind, binding) => {
    try { return verifyWitness(kind, binding) === true; } catch { return false; }
  };
  const instant = value => typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? Date.parse(value) : null;
  const publicationValid = (run, a) => {
    const p = a.deployment?.publication, c = a.collection?.persistence;
    if (!p || !c || typeof p.revision !== 'string' || !p.revision || p.revision !== c.revision ||
        typeof p.artifactId !== 'string' || !p.artifactId || p.uploadedArtifactId !== p.artifactId ||
        typeof p.deploymentId !== 'string' || !p.deploymentId || p.historical !== true ||
        typeof p.generated !== 'string' || !p.generated || p.generated !== p.uploaded ||
        p.uploaded !== p.deployed || p.deployed !== p.served) return false;
    const collected = instant(a.collection?.completedAt), deployed = instant(a.deployment?.completedAt),
      served = instant(p.servedObservationAt), finished = instant(a.completedAt);
    return collected !== null && deployed !== null && served !== null && finished !== null &&
      instant(a.startedAt) !== null && instant(raw.observationStartedAt) !== null && instant(raw.observationEndedAt) !== null &&
      instant(a.startedAt) <= collected && collected <= deployed && deployed <= served &&
      instant(raw.observationStartedAt) <= served && served <= instant(raw.observationEndedAt) &&
      served <= finished && run.id !== undefined;
  };
  const bindings = new Map();
  const evidenceIdentity = JSON.stringify(raw.runs);
  const observationIdentity = JSON.stringify([raw.observationStartedAt, raw.observationEndedAt]);
  for (const run of raw.runs) {
    if (!run || typeof run.id !== 'string' || !Array.isArray(run.attempts)) return unknown;
    for (const a of run.attempts) {
      const key = `${run.id}:${a.number}`;
      if (bindings.has(key)) return unknown;
      bindings.set(key, {
        publicationIdentity: a.deployment?.publication?.generated ?? null,
        stateRevision: a.collection?.persistence?.revision ?? null,
        collection: typeof a.collection?.persistence?.revision === 'string' && a.collection.persistence.revision.length > 0 &&
          a.collection.persistence.readbackRevision === a.collection.persistence.revision &&
          attest('collection', { run: run.id, attempt: a.number, stage: a.collection, expected: context.expected }),
        deployment: publicationValid(run, a) && attest('deployment', { run: run.id, attempt: a.number,
          collection: a.collection, stage: a.deployment, observationStartedAt: raw.observationStartedAt,
          observationEndedAt: raw.observationEndedAt, expected: context.expected }),
        skippedCollection: attest('skipped-collection', { run: run.id, attempt: a.number, stage: a.collection, expected: context.expected }),
        skippedDeployment: attest('skipped-deployment', { run: run.id, attempt: a.number, stage: a.deployment, expected: context.expected })
      });
    }
  }
  const bounded = typeof raw.observationStartedAt === 'string' && typeof raw.observationEndedAt === 'string';
  const asOfVerified = bounded && attest('as-of', { runs: raw.runs, observationStartedAt: raw.observationStartedAt, observationEndedAt: raw.observationEndedAt, expected: context.expected });
  const inventoryComplete = bounded && attest('inventory', { runs: raw.runs, observationStartedAt: raw.observationStartedAt, observationEndedAt: raw.observationEndedAt, expected: context.expected });
  const historical = attest('historical-collection', { timestamp: context.lastVerifiedCollectionAt, expected: context.expected });
  return { state: 'verified', bindings, evidenceIdentity, observationIdentity, asOfVerified, inventoryComplete,
    historical: { verified: historical, collectedAt: historical ? context.lastVerifiedCollectionAt : null },
    collection: { verified: false }, deployment: { verified: false } };
}
