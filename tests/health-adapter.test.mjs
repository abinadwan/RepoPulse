import test from 'node:test';
import assert from 'node:assert/strict';
import { acquirePages, acquireWindow, reconcileInventory } from '../src/health/acquire.mjs';
import { validateProofEnvelope } from '../src/health/provenance.mjs';
import { normalizeEvidence } from '../src/health/normalize.mjs';
import { calculateHealth } from '../src/health/calculate.mjs';
import { acquireSyntheticHealth, createSyntheticVerifier, configureSyntheticAdapter } from '../src/health/adapter.mjs';

const T = '2026-01-31T12:00:00.000Z';
const ago = hours => new Date(Date.parse(T) - hours * 3600000).toISOString();
const run = (id, more = {}) => ({ id, workflow: 'RepoPulse', ref: 'refs/heads/main', event: 'schedule', mode: 'collect', createdAt: ago(24),
  attempts: [{ number: 1, status: 'completed', startedAt: ago(3), completedAt: ago(0.5),
    collection: { conclusion: 'success', completedAt: ago(2), persistence: { revision: 'state-a', readbackRevision: 'state-a', revisionMatches: true, readback: true,
      persistedAt: ago(2.5), readbackAt: ago(2.25) } },
    deployment: { conclusion: 'success', completedAt: ago(1), publication: { generated: 'feed', uploaded: 'feed', deployed: 'feed', served: 'feed', deploymentSucceeded: true, revisionMatches: true, deploymentIdMatches: true, servedVerified: true, revision: 'state-a', artifactId: 'artifact-a', uploadedArtifactId: 'artifact-a', deploymentId: 'deploy-a', servedObservationAt: ago(0.75), historical: true } } }], ...more });
const attestPublicationTimeline = resources => {
  for (const entry of Object.values(resources)) for (const proof of Object.values(entry.perAttempt)) {
    if (!proof.artifacts.length) continue;
    Object.assign(proof.artifacts[0], { generatedAt: ago(1.9), uploadedAt: ago(1.7),
      verifiedAt: ago(1.5), expiresAt: ago(0.8), purpose: 'publication' });
    Object.assign(proof.deployment[0], { deployedAt: ago(1.2), purpose: 'publication' });
    Object.assign(proof.served[0], { purpose: 'publication' });
  }
  return resources;
};

test('legacy self-attested integrated fixture is no longer a positive acceptance proof', async () => {
  const item = run('r1', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  item.attempts[0].collection.persistence.persistedAt = ago(2.5);
  item.attempts[0].collection.persistence.readbackAt = ago(2.25);
  item.attempts[0].jobs = [{ id: 'collect-1', runId: 'r1', attempt: 1, stage: 'collection', conclusion: 'success' },
    { id: 'deploy-1', runId: 'r1', attempt: 1, stage: 'deployment', conclusion: 'success' }];
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse', path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const transport = async route => ({ status: 200, data: { records: [item], next: null } });
  const options = { transport, clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T, expected, verifier: createSyntheticVerifier({ runs: [structuredClone(item)],
      observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true }) };
  const positive = await acquireSyntheticHealth(options);
  assert.equal(calculateHealth(positive, T).rates.pipeline, null);
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options, verifier: createSyntheticVerifier({ runs: [item],
    observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: false }) }), T).rates.pipeline, null);
  const shifted = structuredClone(item);
  shifted.attempts[0].jobs[0].id = 'changed';
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options, reconcileTransport: async () => ({ status: 200,
    data: { records: [shifted], next: null } }) }), T).rates.pipeline, null);
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options, reconcileTransport: null }), T).rates.pipeline, null);
  const raw = structuredClone(item); raw.asOfVerified = true; raw.inventoryComplete = true; raw.references = options.references;
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options, transport: async () => ({ status: 200,
    data: { records: [raw], next: null } }), verifier: createSyntheticVerifier({ runs: [raw],
      observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true }) }), T).rates.pipeline, null);
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options, budgets: { maxRequests: 1 } }), T).rates.pipeline, null);
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options, verifier: { ...options.verifier } }), T).rates.pipeline, null);
  const noPersistence = structuredClone(item);
  delete noPersistence.attempts[0].collection.persistence.readbackAt;
  const noPersistenceResult = await acquireSyntheticHealth({ ...options,
    transport: async () => ({ status: 200, data: { records: [noPersistence], next: null } }),
    verifier: createSyntheticVerifier({ runs: [noPersistence], observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true }) });
  assert.equal(calculateHealth(noPersistenceResult, T).rates.collection, null);
  const noPublication = structuredClone(item);
  delete noPublication.attempts[0].deployment.publication.servedObservationAt;
  const noPublicationResult = await acquireSyntheticHealth({ ...options,
    transport: async () => ({ status: 200, data: { records: [noPublication], next: null } }),
    verifier: createSyntheticVerifier({ runs: [noPublication], observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true }) });
  assert.equal(calculateHealth(noPublicationResult, T).rates.deployment, null);
  const noJob = structuredClone(item); noJob.attempts[0].jobs[0].id = '';
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options,
    transport: async () => ({ status: 200, data: { records: [noJob], next: null } }),
    verifier: createSyntheticVerifier({ runs: [noJob], observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true }) }), T).rates.collection, null);
  const unknownMode = structuredClone(item); unknownMode.event = 'workflow_dispatch'; unknownMode.mode = 'unknown';
  assert.equal(calculateHealth(await acquireSyntheticHealth({ ...options,
    transport: async () => ({ status: 200, data: { records: [unknownMode], next: null } }),
    verifier: createSyntheticVerifier({ runs: [unknownMode], observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true }) }), T).rates.collection, null);
});

test('integrated adapter does not treat same-payload reference clone as independent witness', async () => {
  const item = run('forged', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  item.attempts[0].collection.persistence.persistedAt = ago(2.5);
  item.attempts[0].collection.persistence.readbackAt = ago(2.25);
  item.attempts[0].jobs = [{ id: 'collect', runId: item.id, attempt: 1, stage: 'collection', conclusion: 'success' }];
  const result = await acquireSyntheticHealth({ transport: async () => ({ status: 200, data: { records: [item], next: null } }),
    clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T,
    expected: { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse', path: '.github/workflows/collect.yml', ref: 'refs/heads/main' },
    references: { runs: [structuredClone(item)], observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true } });
  assert.equal(calculateHealth(result, T).rates.collection, null);
});

test('ordinary invocation cannot mint current proof from cloned run and asOf Boolean', async () => {
  const item = run('copy', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  item.attempts[0].collection.persistence.persistedAt = ago(2.5);
  item.attempts[0].collection.persistence.readbackAt = ago(2.25);
  item.attempts[0].jobs = [{ id: 'collect', runId: 'copy', attempt: 1, stage: 'collection', conclusion: 'success' }];
  const verifier = createSyntheticVerifier({ runs: [structuredClone(item)], asOf: true,
    observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T });
  const result = await acquireSyntheticHealth({ transport: async () => ({ status: 200, data: { records: [item], next: null } }),
    clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T,
    expected: { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse', path: '.github/workflows/collect.yml', ref: 'refs/heads/main' }, verifier });
  assert.equal(calculateHealth(result, T).rates.collection, null);
});

test('trusted composition acquires distinct corroborating resources before current claims', async () => {
  const item = run('evidence', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  item.attempts[0].collection.persistence.persistedAt = ago(2.5);
  item.attempts[0].collection.persistence.readbackAt = ago(2.25);
  item.attempts[0].jobs = [{ id: 'c1', runId: 'evidence', attempt: 1, stage: 'collection', conclusion: 'success' },
    { id: 'd1', runId: 'evidence', attempt: 1, stage: 'deployment', conclusion: 'success' }];
  const r = item.id, a = item.attempts[0];
  const resources = { [r]: { attempts: [{ id: 'a1', runId: r, number: 1, status: a.status, startedAt: a.startedAt, completedAt: a.completedAt }],
    dispatch: [{ id: r, mode: item.mode, event: item.event }], perAttempt: { 1: {
      jobs: structuredClone(a.jobs), persistence: [{ id: 'state', runId: r, attempt: 1, revision: 'state-a', readbackRevision: 'state-a',
        persistedAt: ago(2.5), readbackAt: ago(2.25) }],
      artifacts: [{ id: 'artifact-a', runId: r, attempt: 1, revision: 'state-a', artifactId: 'artifact-a',
        uploadedArtifactId: 'artifact-a', generated: 'feed', uploaded: 'feed' }],
      deployment: [{ id: 'deploy-a', runId: r, attempt: 1, revision: 'state-a', deploymentId: 'deploy-a', deployed: 'feed' }],
      served: [{ id: 'served-a', runId: r, attempt: 1, digest: 'feed', historical: true, observedAt: ago(0.75) }]
    } } } };
  attestPublicationTimeline(resources);
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse', path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const trustedFixture = { runs: [structuredClone(item)], resources: structuredClone(resources),
    observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T, asOf: true };
  const configured = configureSyntheticAdapter({ trustedFixture, expected });
  const transport = async route => {
    const parts = route.split('?')[0].split('/');
    const records = parts.length === 2 ? [item] : parts.length === 4 ? resources[r][parts[3]] :
      resources[r].perAttempt[1][parts[5]];
    return { status: 200, data: { records, next: null } };
  };
  const input = { transport, clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T };
  const health = calculateHealth(await configured.acquire(input), T);
  assert.deepEqual(health.rates.collection, { eligible: 1, successful: 1 });
  assert.deepEqual(health.rates.deployment, { eligible: 1, successful: 1 });
  assert.deepEqual(health.rates.pipeline, { eligible: 1, successful: 1 });
  const wrongPersistence = structuredClone(resources);
  wrongPersistence[r].perAttempt[1].persistence[0].runId = 'other';
  const wrongAuthority = configureSyntheticAdapter({ trustedFixture: { ...trustedFixture, resources: wrongPersistence }, expected });
  const wrongTransport = async route => ({ status: 200, data: { records: route.includes('/persistence?') ?
    wrongPersistence[r].perAttempt[1].persistence : (await transport(route)).data.records, next: null } });
  const wrong = calculateHealth(await wrongAuthority.acquire({ ...input, transport: wrongTransport }), T);
  assert.equal(wrong.rates.collection, null);
  const wrongAttempt = structuredClone(resources);
  wrongAttempt[r].perAttempt[1].persistence[0].attempt = 2;
  const wrongAttemptAuthority = configureSyntheticAdapter({ trustedFixture: { ...trustedFixture, resources: wrongAttempt }, expected });
  const wrongAttemptTransport = async route => ({ status: 200, data: { records: route.includes('/persistence?') ?
    wrongAttempt[r].perAttempt[1].persistence : (await transport(route)).data.records, next: null } });
  assert.equal(calculateHealth(await wrongAttemptAuthority.acquire({ ...input, transport: wrongAttemptTransport }), T).rates.collection, null);
  const missingServed = { ...resources, [r]: { ...resources[r], perAttempt: { 1: { ...resources[r].perAttempt[1], served: [] } } } };
  const mutated = await configured.acquire({ ...input, transport: async route => ({ status: 200, data: {
    records: route.includes('/served?') ? missingServed[r].perAttempt[1].served : await transport(route).then(x => x.data.records), next: null } }) });
  assert.equal(calculateHealth(mutated, T).rates.deployment, null);
});

test('L02 metadata-free configured publication cannot claim unverified semantic success', async () => {
  const item = run('legacy', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  const a = item.attempts[0], id = item.id;
  a.collection.persistence.persistedAt = ago(2.5); a.collection.persistence.readbackAt = ago(2.25);
  a.jobs = [{ id: 'collect', runId: id, attempt: 1, stage: 'collection', conclusion: 'success' },
    { id: 'deploy', runId: id, attempt: 1, stage: 'deployment', conclusion: 'success' }];
  const resources = { [id]: { attempts: [{ id: 'attempt', runId: id, number: 1, status: a.status,
    startedAt: a.startedAt, completedAt: a.completedAt }], dispatch: [{ id, mode: item.mode, event: item.event }],
    perAttempt: { 1: { jobs: structuredClone(a.jobs), persistence: [{ id: 'state', runId: id, attempt: 1,
      revision: 'state-a', readbackRevision: 'state-a', persistedAt: ago(2.5), readbackAt: ago(2.25) }],
    artifacts: [{ id: 'artifact', runId: id, attempt: 1, revision: 'state-a', artifactId: 'artifact-a',
      uploadedArtifactId: 'artifact-a', generated: 'feed', uploaded: 'feed' }],
    deployment: [{ id: 'deployment', runId: id, attempt: 1, revision: 'state-a', deploymentId: 'deploy-a', deployed: 'feed' }],
    served: [{ id: 'served', runId: id, attempt: 1, digest: 'feed', historical: true, observedAt: ago(0.75) }]
  } } } };
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const trustedFixture = { runs: [structuredClone(item)], resources: structuredClone(resources),
    asOf: true, observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T };
  const configured = configureSyntheticAdapter({ trustedFixture, expected });
  const transport = async route => { const parts = route.split('?')[0].split('/');
    return { status: 200, data: { records: parts.length === 2 ? [item] : parts.length === 4 ? resources[id][parts[3]] :
      resources[id].perAttempt[1][parts[5]], next: null } }; };
  const health = calculateHealth(await configured.acquire({ transport, clock: () => Date.parse(T),
    schedule: async () => {}, evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }), T);
  assert.deepEqual(health.rates.collection, { eligible: 1, successful: 1 });
  assert.equal(health.rates.deployment, null, 'no verified generation/upload/deployment validity and purpose');
  assert.equal(health.rates.pipeline, null);
  assert.equal(health.latest.deployment, 'unknown');
});

test('C02-01 through C02-04 configured nonempty subdivision and duplicate acceptance', async () => {
  const end = Date.parse(T), start = end - 30 * 86400000, mid = start + 15 * 86400000;
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const eligible = [
    ['start', start, ago(3)], ['middle', mid, ago(2.9)], ['last', end - 5 * 3600000, ago(2.8)]
  ].map(([id, created, started]) => {
    const item = run(id, { installation: expected.installation, repository: expected.repository, path: expected.path,
      createdAt: new Date(created).toISOString() });
    item.attempts[0].startedAt = started;
    item.attempts[0].collection.persistence.persistedAt = ago(2.5);
    item.attempts[0].collection.persistence.readbackAt = ago(2.25);
    item.attempts[0].jobs = [{ id: `collect-${id}`, runId: id, attempt: 1, stage: 'collection', conclusion: 'success' },
      { id: `deploy-${id}`, runId: id, attempt: 1, stage: 'deployment', conclusion: 'success' }];
    return item;
  });
  const outside = [start - 1, end].map((stamp, index) => {
    const item = structuredClone(eligible[0]); item.id = `outside-${index}`;
    item.createdAt = new Date(stamp).toISOString();
    item.attempts[0].jobs.forEach(job => { job.id += `-outside-${index}`; job.runId = item.id; });
    return item;
  });
  const all = [...eligible, ...outside];
  const resources = Object.fromEntries(all.map(item => {
    const id = item.id, a = item.attempts[0];
    return [id, { attempts: [{ id: `attempt-${id}`, runId: id, number: 1, status: a.status,
      startedAt: a.startedAt, completedAt: a.completedAt }],
    dispatch: [{ id, mode: item.mode, event: item.event }], perAttempt: { 1: {
      jobs: structuredClone(a.jobs), persistence: [{ id: `state-${id}`, runId: id, attempt: 1, revision: 'state-a',
        readbackRevision: 'state-a', persistedAt: ago(2.5), readbackAt: ago(2.25) }],
      artifacts: [{ id: `artifact-${id}`, runId: id, attempt: 1, revision: 'state-a', artifactId: 'artifact-a',
        uploadedArtifactId: 'artifact-a', generated: 'feed', uploaded: 'feed' }],
      deployment: [{ id: `deployment-${id}`, runId: id, attempt: 1, revision: 'state-a', deploymentId: 'deploy-a', deployed: 'feed' }],
      served: [{ id: `served-${id}`, runId: id, attempt: 1, digest: 'feed', historical: true, observedAt: ago(0.75) }]
    } } }];
  }));
  attestPublicationTimeline(resources);
  const fixture = { runs: structuredClone(eligible), resources: Object.fromEntries(eligible.map(item =>
    [item.id, structuredClone(resources[item.id])])), asOf: true, observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T };
  const configured = configureSyntheticAdapter({ trustedFixture: fixture, expected });
  const interval = route => { const params = new URL(route, 'https://synthetic.invalid').searchParams;
    return [Number(params.get('start')), Number(params.get('end'))]; };
  const input = { clock: () => end, schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T };
  const exercise = async (mode, duplicate = false, conflict = false) => {
    const intervals = []; let conflictRoute = null;
    const transport = async route => {
      if (route.startsWith('/runs?')) {
        const [from, to] = interval(route); intervals.push([from, to]);
        const capped = mode === 'nested' && to - from > 8 * 86400000;
        const selected = all.filter(item => Date.parse(item.createdAt) >= from && Date.parse(item.createdAt) < to);
        if (conflict && selected.some(item => item.id === 'middle')) {
          const changed = structuredClone(selected.find(item => item.id === 'middle'));
          changed.mode = 'initialize'; conflictRoute = route;
          return { status: 200, data: { records: [...selected, changed], next: null, capped } };
        }
        return { status: 200, data: { records: capped ? [] : duplicate ? selected.length ? [selected[0], structuredClone(selected[0]), ...selected.slice(1)] : [] : selected,
          next: null, capped } };
      }
      const parts = route.split('?')[0].split('/'); const id = parts[2];
      return { status: 200, data: { records: parts.length === 4 ? resources[id][parts[3]] :
        resources[id].perAttempt[1][parts[5]], next: null } };
    };
    const result = calculateHealth(await configured.acquire({ ...input, transport }), T);
    return { result, intervals, conflictRoute };
  };
  const positive = await exercise('uncapped');
  const successful = { eligible: 3, successful: 3 };
  for (const key of ['collection', 'deployment', 'pipeline']) {
    assert.deepEqual(positive.result.rates[key], successful, `positive ${key}`);
    assert.equal(positive.result.latest[key], 'success', `positive latest ${key}`);
  }
  const nested = await exercise('nested');
  const quarter = start + Math.floor((mid - start) / 2), threeQuarter = mid + Math.floor((end - mid) / 2);
  const onePass = [[start, end], [start, mid], [start, quarter], [quarter, mid], [mid, end],
    [mid, threeQuarter], [threeQuarter, end]];
  assert.deepEqual(nested.intervals, [...onePass, ...onePass], 'C02-01 exact nested interval trace across both passes');
  const leaves = [onePass[2], onePass[3], onePass[5], onePass[6]];
  assert.deepEqual(leaves.map(pair => pair[0]), [start, quarter, mid, threeQuarter], 'C02-02 no gaps');
  assert.deepEqual(leaves.map(pair => pair[1]), [quarter, mid, threeQuarter, end], 'C02-02 no overlaps');
  assert.deepEqual(leaves.map(([from, to]) => all.filter(item => Date.parse(item.createdAt) >= from &&
    Date.parse(item.createdAt) < to).map(item => item.id)), [['start'], [], ['middle'], ['last']],
  'C02-02 start-inclusive, internal-boundary-once, end-exclusive, before-start-excluded');
  assert.deepEqual(nested.result.rates, positive.result.rates, 'C02-01 rates equivalent');
  assert.deepEqual(nested.result.latest, positive.result.latest, 'C02-01 latest equivalent');
  assert.deepEqual(eligible.map(item => item.id), ['start', 'middle', 'last']);
  const duplicates = await exercise('nested', true);
  assert.deepEqual(duplicates.result.rates, positive.result.rates, 'C02-03 one contribution per logical run');
  assert.deepEqual(duplicates.result.latest, positive.result.latest, 'C02-03 latest equivalent');
  const contradictory = await exercise('nested', false, true);
  assert.ok(contradictory.conflictRoute?.startsWith('/runs?'), 'C02-04 conflict delivered to acquisition');
  assert.equal(contradictory.result.rates.collection, null);
  assert.equal(contradictory.result.latest.collection, 'unknown');
  await assert.rejects(acquirePages({ transport: async () => ({ status: 200, data: { records: [eligible[1],
    { ...eligible[1], mode: 'initialize' }], next: null } }), initial: contradictory.conflictRoute,
  allowPrefixes: ['/runs'], clock: () => end, schedule: async () => {} }),
  error => error.code === 'contradictory_duplicate', 'C02-04 acquisition diagnostic excludes reference mismatch');
});

test('L03 exact end minus one millisecond is eligible but active, exact end excluded', async () => {
  const end = Date.parse(T), start = end - 30 * 86400000;
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const at = end - 1;
  const nearEnd = { id: 'near-end', installation: expected.installation, repository: expected.repository,
    workflow: expected.workflow, path: expected.path, ref: expected.ref, event: 'schedule', mode: 'collect',
    createdAt: new Date(at).toISOString(), attempts: [{ number: 1, status: 'in_progress',
      startedAt: new Date(at).toISOString(), completedAt: null, jobs: [] }] };
  const atEnd = structuredClone(nearEnd); atEnd.id = 'at-end'; atEnd.createdAt = T;
  atEnd.attempts[0].startedAt = T;
  const resources = { 'near-end': { attempts: [{ id: 'attempt', runId: 'near-end', number: 1,
    status: 'in_progress', startedAt: nearEnd.attempts[0].startedAt, completedAt: null }],
  dispatch: [{ id: 'near-end', event: 'schedule', mode: 'collect' }], perAttempt: { 1: {
    jobs: [], persistence: [], artifacts: [], deployment: [], served: [] } } } };
  const configured = configureSyntheticAdapter({ expected, trustedFixture: { runs: [structuredClone(nearEnd)],
    resources: structuredClone(resources), asOf: true, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T } });
  const seen = [];
  const transport = async route => { const parts = route.split('?')[0].split('/');
    if (parts.length === 2) { const q = new URL(route, 'https://synthetic.invalid').searchParams;
      const from = Number(q.get('start')), to = Number(q.get('end')); seen.push([from, to]);
      return { status: 200, data: { records: [nearEnd, atEnd].filter(r => Date.parse(r.createdAt) >= from &&
        Date.parse(r.createdAt) < to), next: null } }; }
    return { status: 200, data: { records: parts.length === 4 ? resources['near-end'][parts[3]] :
      resources['near-end'].perAttempt[1][parts[5]], next: null } };
  };
  const health = calculateHealth(await configured.acquire({ transport, clock: () => end, schedule: async () => {},
    evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }), T);
  assert.deepEqual(seen, [[start, end], [start, end]]);
  assert.equal(health.rates.active, 1, 'end-minus-one included as active eligible logical run');
  assert.equal(health.rates.collection, null, 'zero completed eligible runs has unknown denominator');
  assert.equal(health.latest.collection, 'unknown');
});

test('configured historical collection persists freshness when current inventory is unknown', async () => {
  const collectedAt = ago(30);
  const trustedFixture = { runs: [], resources: {}, observationStartedAt: ago(1), observationEndedAt: T,
    evaluationAt: T, asOf: true, historicalCollection: { runId: 'past', attempt: 1, jobId: 'collect-past',
      revision: 'revision-past', persistedAt: ago(31), readbackAt: ago(30.5), completedAt: collectedAt,
      installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse', ref: 'refs/heads/main' },
    historicalResources: { jobs: [{ id: 'collect-past', runId: 'past', attempt: 1, stage: 'collection',
      conclusion: 'success', completedAt: collectedAt }], persistence: [{ id: 'state-past', runId: 'past', attempt: 1,
      revision: 'revision-past', readbackRevision: 'revision-past', persistedAt: ago(31), readbackAt: ago(30.5) }] } };
  const configured = configureSyntheticAdapter({ trustedFixture, expected: { installation: 'install-1', repository: 'repo-1',
    workflow: 'RepoPulse', path: '.github/workflows/collect.yml', ref: 'refs/heads/main' } });
  const result = await configured.acquire({ transport: async route => ({ status: 200, data: { records:
    route.includes('/jobs?') ? trustedFixture.historicalResources.jobs : route.includes('/persistence?') ?
      trustedFixture.historicalResources.persistence : [], next: null } }),
    reconcileTransport: null, clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T });
  const health = calculateHealth(result, T);
  assert.equal(health.rates.collection, null);
  assert.equal(health.freshness.status, 'fresh');
  assert.equal(health.freshness.ageHours, 30);
});

test('configured historical freshness has exact 30h and 48h millisecond boundaries', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  for (const [age, status] of [[30 * 3600000 - 1, 'fresh'], [30 * 3600000, 'fresh'],
    [30 * 3600000 + 1, 'stale'], [48 * 3600000 - 1, 'stale'], [48 * 3600000, 'stale'],
    [48 * 3600000 + 1, 'critical']]) {
    const completion = new Date(Date.parse(T) - age).toISOString();
      const trustedFixture = { runs: [], resources: {}, observationStartedAt: ago(1), observationEndedAt: T,
      evaluationAt: T, asOf: true, historicalCollection: { runId: 'past', attempt: 1, jobId: 'job-past',
        revision: 'revision-past', persistedAt: new Date(Date.parse(completion) - 2).toISOString(),
        readbackAt: new Date(Date.parse(completion) - 1).toISOString(), completedAt: completion,
        installation: expected.installation, repository: expected.repository, workflow: expected.workflow, ref: expected.ref },
      historicalResources: { jobs: [{ id: 'job-past', runId: 'past', attempt: 1, stage: 'collection', conclusion: 'success',
        completedAt: completion }], persistence: [{ id: 'state-past', runId: 'past', attempt: 1,
        revision: 'revision-past', readbackRevision: 'revision-past',
        persistedAt: new Date(Date.parse(completion) - 2).toISOString(),
        readbackAt: new Date(Date.parse(completion) - 1).toISOString() }] } };
    const adapter = configureSyntheticAdapter({ trustedFixture, expected });
    const evidence = await adapter.acquire({ transport: async route => ({ status: 200, data: { records:
      route.includes('/jobs?') ? trustedFixture.historicalResources.jobs : route.includes('/persistence?') ?
        trustedFixture.historicalResources.persistence : [], next: null } }),
      reconcileTransport: null, clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
      observationStartedAt: ago(1), observationEndedAt: T });
    assert.equal(calculateHealth(evidence, T).freshness.status, status, `age ${age}`);
  }
});

test('configured historical negative matrix withholds invalid freshness', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const base = { runId: 'past', attempt: 1, jobId: 'collect-past', revision: 'revision-past',
    persistedAt: ago(31), readbackAt: ago(30.5), completedAt: ago(30), installation: expected.installation,
    repository: expected.repository, workflow: expected.workflow, ref: expected.ref };
  const cases = [
    ['missing reference', x => { delete x.historicalCollection; }],
    ['wrong repository', x => { x.historicalCollection.repository = 'other'; }],
    ['wrong workflow', x => { x.historicalCollection.workflow = 'other'; }],
    ['missing logical run', x => { x.historicalCollection.runId = ''; }],
    ['wrong attempt', x => { x.historicalCollection.attempt = 0; }],
    ['missing collection job', x => { x.historicalCollection.jobId = ''; }],
    ['missing persistence', x => { delete x.historicalCollection.persistedAt; }],
    ['missing readback', x => { delete x.historicalCollection.readbackAt; }],
    ['missing revision', x => { x.historicalCollection.revision = ''; }],
    ['invalid chronology', x => { x.historicalCollection.readbackAt = ago(32); }],
    ['future completion', x => { x.historicalCollection.completedAt = new Date(Date.parse(T) + 1).toISOString(); }]
  ];
  for (const [name, mutate] of cases) {
    const trustedFixture = { runs: [], resources: {}, asOf: true, observationStartedAt: ago(1),
      observationEndedAt: T, evaluationAt: T, historicalCollection: structuredClone(base) };
    mutate(trustedFixture);
    const adapter = configureSyntheticAdapter({ expected, trustedFixture });
    const evidence = await adapter.acquire({ transport: async () => ({ status: 200, data: { records: [], next: null } }),
      reconcileTransport: null, clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
      observationStartedAt: ago(1), observationEndedAt: T });
    assert.equal(calculateHealth(evidence, T).freshness.status, 'unknown', name);
  }
});

test('frozen C01-01 through C01-08 historical acceptance ledger', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const historical = { runId: 'past', attempt: 1, jobId: 'collect-past', revision: 'state-a',
    readbackRevision: 'state-a', persistedAt: ago(31), readbackAt: ago(30.5), completedAt: ago(30),
    installation: expected.installation, repository: expected.repository, workflow: expected.workflow, ref: expected.ref };
  const scenarios = [
    ['C01-01 contradictory historical proof', x => { x.historicalCollection.readbackRevision = 'other'; }, 'unknown'],
    ['C01-02 incorrect nonempty run', x => { x.historicalCollection.runId = 'wrong-run'; x.historicalCollection.expectedRunId = 'past'; }, 'unknown'],
    ['C01-03 incorrect nonempty attempt', x => { x.historicalCollection.attempt = 2; x.historicalCollection.expectedAttempt = 1; }, 'unknown'],
    ['C01-04 incorrect nonempty job', x => { x.historicalCollection.jobId = 'wrong-job'; x.historicalCollection.expectedJobId = 'collect-past'; }, 'unknown'],
    ['C01-05 conflicting revisions', x => { x.historicalCollection.readbackRevision = 'other'; }, 'unknown'],
    ['C01-06 outside rolling window', () => {}, 'fresh'],
    ['C01-07 later verification does not reset age', x => { x.historicalCollection.verifiedAt = T; }, 'fresh'],
    ['C01-08 no verified collection', x => { delete x.historicalCollection; }, 'unknown']
  ];
  for (const [name, mutate, status] of scenarios) {
    const fixture = { runs: [], resources: {}, asOf: true, observationStartedAt: ago(1), observationEndedAt: T,
      evaluationAt: T, historicalCollection: structuredClone(historical), historicalResources: {
        jobs: [{ id: 'collect-past', runId: 'past', attempt: 1, stage: 'collection', conclusion: 'success',
          completedAt: ago(30) }], persistence: [{ id: 'state-past', runId: 'past', attempt: 1,
          revision: 'state-a', readbackRevision: 'state-a', persistedAt: ago(31), readbackAt: ago(30.5) }] } };
    mutate(fixture);
    const adapter = configureSyntheticAdapter({ expected, trustedFixture: fixture });
    const normalized = await adapter.acquire({ transport: async route => ({ status: 200, data: { records:
      route.includes('/jobs?') ? fixture.historicalResources.jobs : route.includes('/persistence?') ?
        fixture.historicalResources.persistence : [], next: null } }),
      reconcileTransport: null, clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
      observationStartedAt: ago(1), observationEndedAt: T });
    const result = calculateHealth(normalized, T);
    assert.equal(result.freshness.status, status, name);
    assert.equal(result.rates.collection, null, name);
    if (status === 'fresh') assert.equal(result.freshness.ageHours, 30, name);
  }
});

test('C01-02 C01-03 C01-04 fixed historical identity rejects observed resource substitutions', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const historicalCollection = { runId: 'past', attempt: 1, jobId: 'collect-past', revision: 'state-a',
    readbackRevision: 'state-a', persistedAt: ago(31), readbackAt: ago(30.5), completedAt: ago(30),
    installation: expected.installation, repository: expected.repository, workflow: expected.workflow, ref: expected.ref };
  const trustedResources = { jobs: [{ id: 'collect-past', runId: 'past', attempt: 1, stage: 'collection', conclusion: 'success',
    completedAt: ago(30) }], persistence: [{ id: 'state-past', runId: 'past', attempt: 1, revision: 'state-a',
    readbackRevision: 'state-a', persistedAt: ago(31), readbackAt: ago(30.5) }] };
  const fixture = { runs: [], resources: {}, asOf: true, evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T,
    historicalCollection: structuredClone(historicalCollection), historicalResources: structuredClone(trustedResources) };
  const unchanged = structuredClone(fixture);
  const adapter = configureSyntheticAdapter({ trustedFixture: fixture, expected });
  const acquire = async observed => {
    const transport = async route => ({ status: 200, data: { records: route.includes('/jobs?') ? observed.jobs :
      route.includes('/persistence?') ? observed.persistence : [], next: null } });
    return calculateHealth(await adapter.acquire({ transport, reconcileTransport: null, clock: () => Date.parse(T),
      schedule: async () => {}, evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }), T);
  };
  const positive = await acquire(structuredClone(trustedResources));
  assert.equal(positive.freshness.status, 'fresh', 'positive control');
  assert.equal(positive.freshness.ageHours, 30, 'original completion');
  const cases = [
    ['C01-02 logical run', observed => { observed.jobs[0].runId = 'other-run'; }],
    ['C01-03 attempt', observed => { observed.jobs[0].attempt = 2; }],
    ['C01-04 collection job', observed => { observed.jobs[0].id = 'other-job'; }]
  ];
  for (const [name, mutate] of cases) {
    const observed = structuredClone(trustedResources);
    mutate(observed);
    const result = await acquire(observed);
    assert.equal(result.freshness.status, 'unknown', name);
    assert.equal(result.rates.collection, null, name);
    assert.deepEqual(fixture, unchanged, `${name}: original trusted fixture unchanged`);
  }
});

test('L01 historical reference without corroborating resources cannot mint freshness', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const historicalCollection = { runId: 'past', attempt: 1, jobId: 'collect-past', revision: 'state-a',
    readbackRevision: 'state-a', persistedAt: ago(31), readbackAt: ago(30.5), completedAt: ago(30),
    installation: expected.installation, repository: expected.repository, workflow: expected.workflow, ref: expected.ref };
  const fixture = { runs: [], resources: {}, asOf: true, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T, historicalCollection };
  const adapter = configureSyntheticAdapter({ trustedFixture: fixture, expected });
  const result = calculateHealth(await adapter.acquire({ transport: async () => ({ status: 200,
    data: { records: [], next: null } }), reconcileTransport: null, clock: () => Date.parse(T), schedule: async () => {},
  evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }), T);
  assert.equal(result.freshness.status, 'unknown', 'no independently acquired job/readback resource');
  assert.equal(result.rates.collection, null);
});

test('configured adapter subdivides capped windows and shares budgets with reconciliation', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const adapter = configureSyntheticAdapter({ trustedFixture: { runs: [], resources: {}, asOf: true,
    observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T }, expected });
  const seen = [];
  const midpoint = Date.parse(T) - 15 * 86400000;
  const transport = async route => {
    const q = new URL(route, 'https://synthetic.invalid').searchParams;
    const from = Number(q.get('start')), to = Number(q.get('end'));
    seen.push([from, to]);
    return { status: 200, data: { records: [], next: null, capped: from < midpoint && midpoint < to } };
  };
  const input = { transport, clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T };
  const result = calculateHealth(await adapter.acquire(input), T);
  assert.equal(result.rates.collection, null); // Empty inventory has no denominator, not a measured zero.
  assert.equal(seen.length, 6); // Root and its two disjoint children on each reconciliation pass.
  assert.deepEqual(seen.slice(0, 3), seen.slice(3));
  const exhausted = calculateHealth(await adapter.acquire({ ...input, budgets: { maxRequests: 5 } }), T);
  assert.equal(exhausted.latest.collection, 'unknown');
  assert.equal(exhausted.rates.collection, null);
});

test('configured subdivision exhaustion matrix withholds current claims', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const adapter = configureSyntheticAdapter({ expected, trustedFixture: { runs: [], resources: {}, asOf: true,
    observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T } });
  const end = Date.parse(T), start = end - 30 * 86400000, mid = start + 15 * 86400000;
  const routeInfo = route => { const q = new URL(route, 'https://synthetic.invalid').searchParams;
    return [Number(q.get('start')), Number(q.get('end'))]; };
  const scenarios = [
    ['nested subdivision', ([from, to]) => to - from > 5 * 86400000, {}],
    ['incomplete child', ([from, to]) => from === start && to === end, { childMissing: true }],
    ['unsplittable interval', () => true, { maxDepth: 20, minWindowMs: 30 * 86400000 }],
    ['maximum depth', () => true, { maxDepth: 1 }],
    ['shared request budget', () => false, { maxRequests: 1 }],
    ['shared page budget', () => false, { maxPages: 1 }],
    ['aggregate bytes', () => false, { maxBytes: 10 }],
    ['deadline', () => false, { expire: true }]
  ];
  for (const [name, capped, budget] of scenarios) {
    let time = end, calls = 0;
    const transport = async route => { calls++; const interval = routeInfo(route);
      if (budget.expire) time += 20000;
      if (budget.childMissing && interval[0] === start && interval[1] === mid) return { status: 404 };
      return { status: 200, data: { records: [], next: null, capped: capped(interval) } }; };
    const evidence = await adapter.acquire({ transport, clock: () => time, schedule: async () => {}, evaluationAt: T,
      observationStartedAt: ago(1), observationEndedAt: T, budgets: budget });
    const health = calculateHealth(evidence, T);
    if (name === 'nested subdivision') { assert.ok(calls > 6, name); continue; }
    assert.equal(health.latest.collection, 'unknown', name);
    assert.equal(health.rates.collection, null, name);
  }
});

test('frozen C02-01 through C02-09 configured acquisition ledger', async () => {
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const start = Date.parse(T) - 30 * 86400000, end = Date.parse(T), mid = start + 15 * 86400000;
  const adapter = configureSyntheticAdapter({ expected, trustedFixture: { runs: [], resources: {}, asOf: true,
    observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T } });
  const input = { clock: () => end, schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T };
  const interval = route => { const q = new URL(route, 'https://synthetic.invalid').searchParams;
    return [Number(q.get('start')), Number(q.get('end'))]; };
  const scenarios = [
    ['C02-01 nested split', ([from, to]) => to - from > 8 * 86400000, {}, false],
    ['C02-02 half-open boundaries', ([from, to]) => from < mid && mid < to, {}, false],
    ['C02-03 identical duplicate', () => false, { duplicate: true }, false],
    ['C02-04 contradictory duplicate', () => false, { contradiction: true }, true],
    ['C02-05 missing child', ([from, to]) => from < mid && mid < to, { missingChild: true }, true],
    ['C02-06 incomplete child', ([from, to]) => from < mid && mid < to, { incompleteChild: true }, true],
    ['C02-07 minimum granularity', () => true, { minWindowMs: 30 * 86400000 }, true],
    ['C02-08 resource budget', () => false, { resourceBudget: true }, true],
    ['C02-09 reconciliation budget', () => false, { maxRequests: 1 }, true]
  ];
  for (const [name, capped, flags, incomplete] of scenarios) {
    const seen = [];
    const transport = async route => {
      seen.push(route); const [from, to] = interval(route);
      if (flags.missingChild && from === start && to === mid) return { status: 404 };
      if (flags.incompleteChild && from === start && to === mid) return { status: 200, data: { records: [], next: '/runs?page=2' } };
      const records = flags.duplicate ? [{ id: 'same' }, { id: 'same' }] : flags.contradiction ?
        [{ id: 'same', value: 1 }, { id: 'same', value: 2 }] : [];
      return { status: 200, data: { records, next: null, capped: capped([from, to]) } };
    };
    const evidence = await adapter.acquire({ ...input, transport,
      budgets: flags.resourceBudget ? { maxRequests: 2 } : flags });
    const result = calculateHealth(evidence, T);
    assert.equal(result.rates.collection, null, name);
    if (incomplete) assert.equal(result.latest.collection, 'unknown', name);
    if (name === 'C02-01 nested split') assert.ok(seen.length > 6, name);
    if (name === 'C02-02 half-open boundaries') assert.deepEqual(seen.slice(0, 3).map(interval),
      [[start, end], [start, mid], [mid, end]], name);
    if (name === 'C02-09 reconciliation budget') assert.equal(seen.length, 1, name);
  }
});

test('configured publication reference remains fixed across mutated observed proof groups', async () => {
  const item = run('linked', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  item.attempts[0].collection.persistence.persistedAt = ago(2.5);
  item.attempts[0].collection.persistence.readbackAt = ago(2.25);
  item.attempts[0].jobs = [{ id: 'c', runId: item.id, attempt: 1, stage: 'collection', conclusion: 'success' },
    { id: 'd', runId: item.id, attempt: 1, stage: 'deployment', conclusion: 'success' }];
  const a = item.attempts[0], r = item.id;
  const base = { [r]: { attempts: [{ id: 'a', runId: r, number: 1, status: a.status, startedAt: a.startedAt, completedAt: a.completedAt }],
    dispatch: [{ id: r, mode: item.mode, event: item.event }], perAttempt: { 1: {
      jobs: structuredClone(a.jobs), persistence: [{ id: 'p', runId: r, attempt: 1, revision: 'state-a', readbackRevision: 'state-a',
        persistedAt: ago(2.5), readbackAt: ago(2.25) }],
      artifacts: [{ id: 'artifact-a', runId: r, attempt: 1, revision: 'state-a', artifactId: 'artifact-a', uploadedArtifactId: 'artifact-a',
        generated: 'feed', uploaded: 'feed' }],
      deployment: [{ id: 'deploy-a', runId: r, attempt: 1, revision: 'state-a', deploymentId: 'deploy-a', deployed: 'feed' }],
      served: [{ id: 'served-a', runId: r, attempt: 1, digest: 'feed', historical: true, observedAt: ago(0.75) }]
    } } } };
  attestPublicationTimeline(base);
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const adapter = configureSyntheticAdapter({ expected, trustedFixture: { runs: [structuredClone(item)], resources: structuredClone(base),
    asOf: true, observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T } });
  const input = { clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T };
  const transportFor = resources => async route => {
    const parts = route.split('?')[0].split('/');
    return { status: 200, data: { records: parts.length === 2 ? [item] : parts.length === 4 ? resources[r][parts[3]] :
      resources[r].perAttempt[1][parts[5]], next: null } };
  };
  assert.deepEqual(calculateHealth(await adapter.acquire({ ...input, transport: transportFor(base) }), T).rates.pipeline,
    { eligible: 1, successful: 1 });
  for (const [family, change] of [
    ['persistence', x => { x.revision = 'other'; }], ['artifacts', x => { x.generated = 'other'; }],
    ['artifacts', x => { x.uploaded = 'other'; }], ['artifacts', x => { x.artifactId = 'other'; }],
    ['deployment', x => { x.deploymentId = 'other'; }], ['deployment', x => { x.deployed = 'other'; }],
    ['served', x => { x.digest = 'other'; }], ['served', x => { x.historical = false; }],
    ['served', x => { x.observedAt = ago(2); }], ['served', x => { x.attempt = 2; }],
    ['jobs', x => { x.id = 'other-job'; }], ['jobs', x => { x.conclusion = 'failure'; }],
    ['persistence', x => { x.runId = 'other-run'; }], ['artifacts', x => { x.runId = 'other-run'; }],
    ['deployment', x => { x.runId = 'other-run'; }], ['served', x => { x.runId = 'other-run'; }],
    ['artifacts', x => { x.uploadedArtifactId = 'other-upload'; }],
    ['artifacts', x => { x.attempt = 2; }], ['deployment', x => { x.attempt = 2; }],
    ['served', x => { x.observedAt = new Date(Date.parse(T) + 1).toISOString(); }],
    ['served', x => { x.id = 'other-observation'; }]
  ]) {
    const mutated = structuredClone(base); change(mutated[r].perAttempt[1][family][0]);
    const result = calculateHealth(await adapter.acquire({ ...input, transport: transportFor(mutated) }), T);
    assert.equal(result.rates.pipeline, null, family);
    assert.equal(result.latest.pipeline, 'unknown', family);
  }
});

test('C03-05 C03-06 C03-07 C03-08 C03-15 semantic publication validation', async () => {
  const item = run('semantic', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  const a = item.attempts[0], id = item.id;
  a.collection.persistence.persistedAt = ago(2.5);
  a.collection.persistence.readbackAt = ago(2.25);
  a.jobs = [{ id: 'collect', runId: id, attempt: 1, stage: 'collection', conclusion: 'success' },
    { id: 'deploy', runId: id, attempt: 1, stage: 'deployment', conclusion: 'success' }];
  const resources = { [id]: { attempts: [{ id: 'attempt', runId: id, number: 1, status: a.status,
    startedAt: a.startedAt, completedAt: a.completedAt }], dispatch: [{ id, mode: item.mode, event: item.event }], perAttempt: { 1: {
    jobs: structuredClone(a.jobs), persistence: [{ id: 'state', runId: id, attempt: 1, revision: 'state-a',
      readbackRevision: 'state-a', persistedAt: ago(2.5), readbackAt: ago(2.25) }],
    artifacts: [{ id: 'artifact', runId: id, attempt: 1, revision: 'state-a', artifactId: 'artifact-a',
      uploadedArtifactId: 'artifact-a', generated: 'feed', uploaded: 'feed', generatedAt: ago(1.9),
      uploadedAt: ago(1.7), validFrom: ago(2), expiresAt: ago(0.8), verifiedAt: ago(1.5), purpose: 'publication' }],
    deployment: [{ id: 'deployment', runId: id, attempt: 1, revision: 'state-a', deploymentId: 'deploy-a',
      deployed: 'feed', deployedAt: ago(1.2), purpose: 'publication' }],
    served: [{ id: 'served', runId: id, attempt: 1, digest: 'feed', historical: true, observedAt: ago(0.75),
      purpose: 'publication' }]
  } } } };
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const evaluate = async proof => {
    // A separate internally coherent trusted composition reaches the semantic validator;
    // ordinary observed mutations against a fixed reference remain tested above.
    const authority = configureSyntheticAdapter({ expected, trustedFixture: { runs: [structuredClone(item)],
      resources: structuredClone(proof), asOf: true, observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T } });
    const transport = async route => { const parts = route.split('?')[0].split('/');
      return { status: 200, data: { records: parts.length === 2 ? [item] : parts.length === 4 ? proof[id][parts[3]] :
        proof[id].perAttempt[1][parts[5]], next: null } }; };
    return calculateHealth(await authority.acquire({ transport, clock: () => Date.parse(T), schedule: async () => {},
      evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }), T);
  };
  const positive = await evaluate(resources);
  for (const field of ['collection', 'deployment', 'pipeline']) {
    assert.deepEqual(positive.rates[field], { eligible: 1, successful: 1 }, `positive ${field}`);
    assert.equal(positive.latest[field], 'success', `positive latest ${field}`);
  }
  const cases = [
    ['C03-05 generation before readback', p => { p.artifacts[0].generatedAt = ago(2.4); }],
    ['C03-06 upload before generation', p => { p.artifacts[0].uploadedAt = ago(2.1); }],
    ['C03-07 deployment before upload', p => { p.deployment[0].deployedAt = ago(1.8); }],
    ['C03-08 exactly at expiration', p => { p.artifacts[0].expiresAt = ago(1.5); }],
    ['C03-08 after expiration', p => { p.artifacts[0].expiresAt = new Date(Date.parse(ago(1.5)) - 1).toISOString(); }],
    ['C03-08 missing expiration', p => { delete p.artifacts[0].expiresAt; }],
    ['C03-08 contradictory validity', p => { p.artifacts[0].validFrom = ago(1); }],
    ['C03-15 artifact cross-purpose replay', p => { p.artifacts[0].purpose = 'collection'; }],
    ['C03-15 deployment cross-purpose replay', p => { p.deployment[0].purpose = 'collection'; }],
    ['C03-15 served cross-purpose replay', p => { p.served[0].purpose = 'collection'; }]
  ];
  for (const [name, mutate] of cases) {
    const proof = structuredClone(resources);
    mutate(proof[id].perAttempt[1]);
    const result = await evaluate(proof);
    assert.deepEqual(result.rates.collection, { eligible: 1, successful: 1 }, `${name} unrelated collection`);
    assert.equal(result.rates.deployment, null, name);
    assert.equal(result.rates.pipeline, null, name);
    assert.equal(result.latest.deployment, 'unknown', name);
    assert.equal(result.latest.pipeline, 'unknown', name);
  }
  const before = structuredClone(resources);
  before[id].perAttempt[1].artifacts[0].expiresAt = new Date(Date.parse(ago(1.5)) + 1).toISOString();
  assert.deepEqual((await evaluate(before)).rates.pipeline, { eligible: 1, successful: 1 },
    'C03-08 one millisecond before expiry remains valid after evaluation-time expiry');
});

test('C03-08 independently preserved historical publication survives absent temporary artifact', async () => {
  const evaluation = T, id = 'preserved';
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const item = run(id, { installation: expected.installation, repository: expected.repository, path: expected.path });
  const a = item.attempts[0];
  a.collection.persistence.persistedAt = ago(2.5); a.collection.persistence.readbackAt = ago(2.25);
  a.jobs = [{ id: 'collect', runId: id, attempt: 1, stage: 'collection', conclusion: 'success' },
    { id: 'deploy', runId: id, attempt: 1, stage: 'deployment', conclusion: 'success' }];
  const historicalProof = { source: structuredClone(expected), runId: id, attempt: 1,
    collectionJobId: 'collect', deploymentJobId: 'deploy', revision: 'state-a', artifactId: 'artifact-a',
    uploadedArtifactId: 'artifact-a', digest: 'feed', deploymentId: 'deploy-a', servedId: 'served',
    generatedAt: ago(1.9), uploadedAt: ago(1.7), verifiedAt: ago(1.5), expiresAt: ago(0.8),
    deployedAt: ago(1.2), publishedAt: ago(1), servedAt: ago(0.75), purpose: 'publication' };
  const resources = { [id]: { attempts: [{ id: 'attempt', runId: id, number: 1, status: a.status,
    startedAt: a.startedAt, completedAt: a.completedAt }], dispatch: [{ id, mode: item.mode, event: item.event }], perAttempt: { 1: {
    jobs: structuredClone(a.jobs), persistence: [{ id: 'state', runId: id, attempt: 1, revision: 'state-a',
      readbackRevision: 'state-a', persistedAt: ago(2.5), readbackAt: ago(2.25) }],
    artifacts: [], deployment: [{ id: 'deployment', runId: id, attempt: 1, revision: 'state-a',
      deploymentId: 'deploy-a', deployed: 'feed' }],
    served: [{ id: 'served', runId: id, attempt: 1, digest: 'feed', historical: true, observedAt: ago(0.75) }]
  } } } };
  const fixture = { runs: [structuredClone(item)], resources: structuredClone(resources),
    historicalPublication: structuredClone(historicalProof), asOf: true,
    evaluationAt: evaluation, observationStartedAt: ago(1), observationEndedAt: evaluation };
  const unchanged = structuredClone(fixture), adapter = configureSyntheticAdapter({ trustedFixture: fixture, expected });
  const input = { clock: () => Date.parse(evaluation), schedule: async () => {}, evaluationAt: evaluation,
    observationStartedAt: ago(1), observationEndedAt: evaluation };
  const acquire = async proofResources => {
    const transport = async route => { const parts = route.split('?')[0].split('/');
      if (parts[5] === 'artifacts') assert.fail('temporary artifact must not be fetched for preserved proof');
      return { status: 200, data: { records: parts.length === 2 ? [item] : parts.length === 4 ? proofResources[id][parts[3]] :
        proofResources[id].perAttempt[1][parts[5]], next: null } }; };
    return calculateHealth(await adapter.acquire({ ...input, transport }), evaluation);
  };
  const preserved = await acquire(resources);
  assert.deepEqual(preserved.rates.collection, { eligible: 1, successful: 1 });
  assert.deepEqual(preserved.rates.deployment, { eligible: 1, successful: 1 });
  assert.deepEqual(preserved.rates.pipeline, { eligible: 1, successful: 1 });
  assert.equal(preserved.latest.deployment, 'success');
  assert.deepEqual(fixture, unchanged, 'trusted preserved proof and timestamps unchanged');
  for (const [name, change] of [
    ['missing historical record', x => { x.historicalPublication = null; }],
    ['missing served corroboration', x => { x.historicalPublication.servedId = ''; }],
    ['contradictory revision', x => { x.historicalPublication.revision = 'other'; }],
    ['contradictory artifact', x => { x.historicalPublication.artifactId = 'other'; }],
    ['contradictory deployment', x => { x.historicalPublication.deploymentId = 'other'; }],
    ['expired at original verification', x => { x.historicalPublication.expiresAt = x.historicalPublication.verifiedAt; }]
  ]) {
    const negative = structuredClone(fixture);
    change(negative);
    const negativeAdapter = configureSyntheticAdapter({ trustedFixture: negative, expected });
    const transport = async route => { const parts = route.split('?')[0].split('/');
      if (parts[5] === 'artifacts') return { status: 404 };
      return { status: 200, data: { records: parts.length === 2 ? [item] : parts.length === 4 ? resources[id][parts[3]] :
        resources[id].perAttempt[1][parts[5]], next: null } }; };
    const result = calculateHealth(await negativeAdapter.acquire({ ...input, transport }), evaluation);
    assert.deepEqual(result.rates.collection, { eligible: 1, successful: 1 }, `${name} preserves independent collection`);
    assert.equal(result.rates.deployment, null, name);
    assert.equal(result.rates.pipeline, null, name);
    assert.equal(result.latest.deployment, 'unknown', name);
    assert.equal(result.latest.pipeline, 'unknown', name);
  }
  for (const [name, mutate] of [
    ['served cross-run', p => { p.served[0].runId = 'other-run'; }],
    ['served cross-attempt', p => { p.served[0].attempt = 2; }],
    ['deployment cross-run', p => { p.deployment[0].runId = 'other-run'; }],
    ['deployment cross-attempt', p => { p.deployment[0].attempt = 2; }],
    ['job cross-run', p => { p.jobs[1].runId = 'other-run'; }],
    ['job cross-attempt', p => { p.jobs[1].attempt = 2; }]
  ]) {
    const corrupted = structuredClone(resources);
    mutate(corrupted[id].perAttempt[1]);
    const authority = configureSyntheticAdapter({ expected, trustedFixture: { ...fixture, resources: corrupted } });
    const transport = async route => { const parts = route.split('?')[0].split('/');
      return { status: 200, data: { records: parts.length === 2 ? [item] : parts.length === 4 ? corrupted[id][parts[3]] :
        corrupted[id].perAttempt[1][parts[5]], next: null } }; };
    const result = calculateHealth(await authority.acquire({ ...input, transport }), evaluation);
    assert.equal(result.rates.deployment, null, name);
    assert.equal(result.rates.pipeline, null, name);
  }
  for (const [name, editProof] of [
    ['served before observation interval', x => { x.historicalPublication.servedAt = ago(1.1); x.observationStartedAt = ago(0.9); }],
    ['deployment wrong purpose', x => { x.resources[id].perAttempt[1].deployment[0].purpose = 'collection'; }],
    ['served wrong purpose', x => { x.resources[id].perAttempt[1].served[0].purpose = 'collection'; }]
  ]) {
    const negative = structuredClone(fixture);
    editProof(negative);
    if (name === 'served before observation interval') negative.resources[id].perAttempt[1].served[0].observedAt = ago(1.1);
    const authority = configureSyntheticAdapter({ expected, trustedFixture: negative });
    const transport = async route => { const parts = route.split('?')[0].split('/');
      return { status: 200, data: { records: parts.length === 2 ? [item] : parts.length === 4 ? negative.resources[id][parts[3]] :
        negative.resources[id].perAttempt[1][parts[5]], next: null } }; };
    const result = calculateHealth(await authority.acquire({ ...input, observationStartedAt: negative.observationStartedAt, transport }), evaluation);
    assert.equal(result.rates.deployment, null, name);
    assert.equal(result.latest.deployment, 'unknown', name);
  }
});

test('frozen C03-01 through C03-18 fixed-authority publication ledger', async () => {
  const item = run('linked', { installation: 'install-1', repository: 'repo-1', path: '.github/workflows/collect.yml' });
  item.attempts[0].collection.persistence.persistedAt = ago(2.5);
  item.attempts[0].collection.persistence.readbackAt = ago(2.25);
  item.attempts[0].jobs = [{ id: 'c', runId: item.id, attempt: 1, stage: 'collection', conclusion: 'success' },
    { id: 'd', runId: item.id, attempt: 1, stage: 'deployment', conclusion: 'success' }];
  const r = item.id, a = item.attempts[0];
  const base = { [r]: { attempts: [{ id: 'a', runId: r, number: 1, status: a.status, startedAt: a.startedAt, completedAt: a.completedAt }],
    dispatch: [{ id: r, mode: item.mode, event: item.event }], perAttempt: { 1: {
      jobs: structuredClone(a.jobs), persistence: [{ id: 'p', runId: r, attempt: 1, revision: 'state-a', readbackRevision: 'state-a',
        persistedAt: ago(2.5), readbackAt: ago(2.25) }],
      artifacts: [{ id: 'artifact-a', runId: r, attempt: 1, revision: 'state-a', artifactId: 'artifact-a', uploadedArtifactId: 'artifact-a',
        generated: 'feed', uploaded: 'feed' }],
      deployment: [{ id: 'deploy-a', runId: r, attempt: 1, revision: 'state-a', deploymentId: 'deploy-a', deployed: 'feed' }],
      served: [{ id: 'served-a', runId: r, attempt: 1, digest: 'feed', historical: true, observedAt: ago(0.75) }]
    } } } };
  attestPublicationTimeline(base);
  const expected = { installation: 'install-1', repository: 'repo-1', workflow: 'RepoPulse',
    path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  const configured = configureSyntheticAdapter({ expected, trustedFixture: { runs: [structuredClone(item)], resources: structuredClone(base),
    asOf: true, observationStartedAt: ago(1), observationEndedAt: T, evaluationAt: T } });
  const input = { clock: () => Date.parse(T), schedule: async () => {}, evaluationAt: T,
    observationStartedAt: ago(1), observationEndedAt: T };
  const cases = [
    ['C03-01 repository', (run) => { run.repository = 'other'; }],
    ['C03-02 workflow', (run) => { run.workflow = 'other'; }],
    ['C03-03 collection job', (_, p) => { p.jobs[0].id = 'other'; }],
    ['C03-04 deployment job', (_, p) => { p.jobs[1].id = 'other'; }],
    ['C03-05 generation chronology', (_, p) => { p.artifacts[0].generatedAt = ago(4); }],
    ['C03-06 upload chronology', (_, p) => { p.artifacts[0].uploadedAt = ago(4); }],
    ['C03-07 deployment chronology', (_, p) => { p.deployment[0].deployedAt = ago(4); }],
    ['C03-08 artifact expiry', (_, p) => { p.artifacts[0].expiresAt = ago(2); }],
    ['C03-09 missing persistence', (_, p) => { p.persistence = []; }],
    ['C03-10 missing artifact', (_, p) => { p.artifacts = []; }],
    ['C03-11 missing deployment', (_, p) => { p.deployment = []; }],
    ['C03-12 current served', (_, p) => { p.served[0].historical = false; }],
    ['C03-13 cross-run replay', (_, p) => { p.served[0].runId = 'other'; }],
    ['C03-14 cross-attempt replay', (_, p) => { p.served[0].attempt = 2; }],
    ['C03-15 cross-purpose replay', (_, p) => { p.served[0].purpose = 'current'; }],
    ['C03-16 raw flags only', (run, p) => { p.served = []; run.attempts[0].deployment.publication.servedVerified = true; }],
    ['C03-17 deployment job alone', (_, p) => { p.served = []; p.jobs[1].conclusion = 'success'; }],
    ['C03-18 HTTP 200 only', (_, p) => { p.served = [{ id: 'http', runId: r, attempt: 1, status: 200 }]; }]
  ];
  for (const [name, mutate] of cases) {
    const raw = structuredClone(item), resource = structuredClone(base);
    mutate(raw, resource[r].perAttempt[1]);
    const transport = async route => {
      const parts = route.split('?')[0].split('/');
      return { status: 200, data: { records: parts.length === 2 ? [raw] : parts.length === 4 ? resource[r][parts[3]] :
        resource[r].perAttempt[1][parts[5]], next: null } };
    };
    const result = calculateHealth(await configured.acquire({ ...input, transport }), T);
    assert.equal(result.rates.pipeline, null, name);
    assert.equal(result.latest.pipeline, 'unknown', name);
  }
});

test('mock traversal follows two approved pages, deduplicates identical records and never touches global fetch', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => { throw Error('forbidden network'); };
  try {
    const seen = [];
    const transport = async route => { seen.push(route); return route === '/runs?page=1' ?
      { status: 200, data: { records: [{ id: 'r1' }], next: '/runs?page=2' } } :
      { status: 200, data: { records: [{ id: 'r1' }, { id: 'r2' }], next: null } }; };
    const result = await acquirePages({ transport, initial: '/runs?page=1', allowPrefixes: ['/runs?'], clock: () => 0, schedule: async () => {} });
    assert.deepEqual(result.records.map(x => x.id), ['r1', 'r2']);
    assert.deepEqual(seen, ['/runs?page=1', '/runs?page=2']);
  } finally { globalThis.fetch = original; }
});

test('strict route family rejects prefix confusion and ambiguous encoded paths', async () => {
  for (const route of ['/runs-private?page=1', '/runs?page=1&evil=1', '/runs?page=1&page=2',
    '/runs/%2e%2e?page=1', '/runs?page=%2f', 'https://api.github.com/runs?page=1']) {
    let called = false;
    await assert.rejects(acquirePages({ transport: async () => { called = true; return { status: 200, data: { records: [], next: null } }; },
      initial: route, allowPrefixes: ['/runs'], clock: () => 0, schedule: async () => {} }), e => e.code === 'unapproved_route');
    assert.equal(called, false);
  }
});

test('capped half-open windows subdivide with shared budgets', async () => {
  const seen = [];
  const transport = async route => { seen.push(route); const q = new URL(route, 'https://synthetic.invalid').searchParams;
    const start = Number(q.get('start')), end = Number(q.get('end'));
    return { status: 200, data: end - start > 2 ? { records: [], next: null, capped: true } :
      { records: [{ id: String(start), start }], next: null, capped: false } }; };
  const result = await acquireWindow({ transport, start: 0, end: 8, clock: () => 0, schedule: async () => {},
    budgets: { maxDepth: 3, minWindowMs: 1, maxRequests: 8 } });
  assert.deepEqual(result.records.map(r => r.start), [0, 2, 4, 6]);
  assert.equal(seen.length, 7);
  await assert.rejects(acquireWindow({ transport, start: 0, end: 8, clock: () => 0, schedule: async () => {},
    budgets: { maxDepth: 3, minWindowMs: 1, maxRequests: 3 } }), e => e.code === 'request_budget');
  await assert.rejects(acquireWindow({ transport, start: 0, end: 8, clock: () => 0, schedule: async () => {},
    budgets: { maxDepth: 1, minWindowMs: 1 } }), e => e.code === 'subdivision_depth');
});

test('reconciliation withholds a changed run, attempt or job inventory', () => {
  const source = run('r1');
  const expected = { installation: 'fixture-install', repository: 'fixture-repo', workflow: 'RepoPulse', path: '.github/workflows/collect.yml', ref: 'refs/heads/main' };
  source.installation = expected.installation; source.repository = expected.repository; source.path = expected.path;
  source.attempts[0].jobs = [{ id: 'job-a', runId: 'r1', attempt: 1, stage: 'collection', conclusion: 'success' }];
  assert.equal(reconcileInventory([source], [structuredClone(source)], expected).consistent, true);
  const changed = structuredClone(source);
  changed.attempts[0].jobs[0].id = 'job-b';
  assert.equal(reconcileInventory([source], [changed], expected).consistent, false);
  const rerun = structuredClone(source);
  rerun.attempts.push({ number: 2, status: 'in_progress', startedAt: ago(0.2), jobs: [] });
  assert.equal(reconcileInventory([source], [rerun], expected).consistent, false);
  assert.equal(reconcileInventory([source], [source, run('new')], expected).consistent, false);
});

test('mock acquisition rejects cycle, external continuation, contradictory duplicate and budget exhaustion', async () => {
  for (const [body, code] of [
    [{ records: [], next: '/runs?page=1' }, 'pagination_cycle'],
    [{ records: [], next: 'https://api.github.com/private' }, 'unapproved_route'],
    [{ records: [{ id: 'same', value: 1 }, { id: 'same', value: 2 }], next: null }, 'contradictory_duplicate']
  ]) {
    await assert.rejects(acquirePages({ transport: async () => ({ status: 200, data: body }), initial: '/runs?page=1', allowPrefixes: ['/runs?'], clock: () => 0, schedule: async () => {} }),
      error => error.code === code);
  }
  await assert.rejects(acquirePages({ transport: async () => ({ status: 200, data: { records: [], next: '/runs?page=2' } }), initial: '/runs?page=1', allowPrefixes: ['/runs?'], clock: () => 0, schedule: async () => {}, budgets: { maxRequests: 1 } }),
    error => error.code === 'request_budget');
});

test('mock retry is bounded and deterministic, invalid JSON and 401 are terminal', async () => {
  let attempts = 0; const delays = [];
  const recovered = await acquirePages({ transport: async () => ++attempts < 3 ? { status: 503, data: {} } : { status: 200, data: { records: [], next: null } },
    initial: '/runs?page=1', allowPrefixes: ['/runs?'], clock: () => 0, schedule: ms => { delays.push(ms); } });
  assert.equal(recovered.records.length, 0);
  assert.equal(attempts, 3);
  assert.equal(delays.length, 2);
  for (const response of [{ status: 401, data: {} }, { status: 200, body: '{bad' }]) {
    await assert.rejects(acquirePages({ transport: async () => response, initial: '/runs?page=1', allowPrefixes: ['/runs?'], clock: () => 0 }));
  }
});

test('self-declared proof flags cannot confer collection or historical publication success', () => {
  const raw = run('r1');
  const verified = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T }, { attest: () => false });
  const normalized = normalizeEvidence({ runs: [raw], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, verified);
  const result = calculateHealth(normalized, T);
  assert.equal(result.rates.collection, null);
  assert.equal(result.rates.deployment, null);
  assert.equal(result.latest.pipeline, 'unknown');
});

test('repeated successful pages alone cannot create as-of proof', () => {
  const raw = run('r1');
  const proof = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T }, { attest: () => false });
  const result = calculateHealth(normalizeEvidence({ runs: [raw], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T,
    inventoryComplete: true, asOfVerified: true }, proof), T);
  assert.equal(result.rates.pipeline, null);
  assert.equal(result.latest.pipeline, 'unknown');
});

test('trusted synthetic witness establishes complete collection but not deployment publication', () => {
  const raw = run('r1');
  const verification = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T }, { attest: kind => ['as-of', 'inventory', 'collection'].includes(kind) });
  const normalized = normalizeEvidence({ runs: [raw], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, verification);
  const result = calculateHealth(normalized, T);
  assert.deepEqual(result.rates.collection, { eligible: 1, successful: 1 });
  assert.equal(result.rates.deployment, null);
});

test('trusted historical served proof must bind exact identities and observation chronology', () => {
  const raw = run('r1');
  const verification = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T }, { attest: () => true });
  const normalized = normalizeEvidence({ runs: [raw], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, verification);
  assert.deepEqual(calculateHealth(normalized, T).rates.pipeline, { eligible: 1, successful: 1 });
  const mismatched = structuredClone(raw);
  for (const key of ['generated', 'uploaded', 'deployed', 'served']) mismatched.attempts[0].deployment.publication[key] = 'other';
  const wrong = normalizeEvidence({ runs: [mismatched], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, verification);
  assert.equal(calculateHealth(wrong, T).rates.deployment, null);
});

test('raw publication flags cannot override missing independent deployment witness', () => {
  const raw = run('r1');
  const proof = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T }, { attest: kind => kind !== 'deployment' });
  const normalized = normalizeEvidence({ runs: [raw], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, proof);
  assert.equal(calculateHealth(normalized, T).rates.deployment, null);
});

test('acquisition budgets prevent oversized response and expired observation', async () => {
  const make = (budgets, clock) => acquirePages({ transport: async () => ({ status: 200, data: { records: [{ id: 'r1' }], next: null } }),
    initial: '/runs?page=1', allowPrefixes: ['/runs?'], clock, schedule: async () => {}, budgets });
  await assert.rejects(make({ maxBytes: 5 }, () => 0), e => e.code === 'response_budget');
  let n = 0;
  await assert.rejects(make({ maxDurationMs: 1 }, () => ++n * 10), e => e.code === 'deadline');
  let time = 0;
  await assert.rejects(acquirePages({ transport: async () => { time = 100; return { status: 200, data: { records: [], next: null } }; },
    initial: '/runs?page=1', allowPrefixes: ['/runs?'], clock: () => time, schedule: async () => {}, budgets: { maxDurationMs: 1 } }),
    e => e.code === 'deadline');
  await assert.rejects(acquirePages({ transport: async route => ({ status: 200, data: { records: [{ id: route, value: 'x'.repeat(20) }],
      next: route === '/runs?page=1' ? '/runs?page=2' : null } }), initial: '/runs?page=1', allowPrefixes: ['/runs?'],
    clock: () => 0, schedule: async () => {}, budgets: { maxBytes: 100 } }), e => e.code === 'response_budget');
});

test('unknown dispatch mode invalidates calculator inventory through normalized input', () => {
  const raw = run('unknown', { event: 'workflow_dispatch', mode: 'unknown' });
  const proof = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T }, { attest: () => true });
  const normalized = normalizeEvidence({ runs: [raw], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, proof);
  assert.equal(calculateHealth(normalized, T).rates.collection, null);
});

test('trusted witness cannot establish success from absent persistence identifiers', () => {
  const raw = run('no-revision');
  delete raw.attempts[0].collection.persistence.revision;
  delete raw.attempts[0].collection.persistence.readbackRevision;
  const proof = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T }, { attest: () => true });
  const normalized = normalizeEvidence({ runs: [raw], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, proof);
  assert.equal(calculateHealth(normalized, T).rates.collection, null);
});

test('verification cannot be replayed over changed stage outcome or observation cutoff', () => {
  const original = run('r1');
  const proof = validateProofEnvelope({ version: 1, runs: [original], observationStartedAt: ago(1), observationEndedAt: T }, { attest: () => true });
  const changed = structuredClone(original);
  changed.attempts[0].deployment.conclusion = 'failure';
  const altered = normalizeEvidence({ runs: [changed], evaluationAt: T, observationStartedAt: ago(1), observationEndedAt: T }, proof);
  assert.equal(calculateHealth(altered, T).rates.pipeline, null);
  const moved = normalizeEvidence({ runs: [original], evaluationAt: T, observationStartedAt: ago(2), observationEndedAt: T }, proof);
  assert.equal(calculateHealth(moved, T).rates.pipeline, null);
});

test('raw publication Boolean cannot veto independently witnessed publication facts', () => {
  const raw = run('r1');
  const unsafe = structuredClone(raw);
  unsafe.attempts[0].deployment.publication.servedVerified = false;
  const proof = validateProofEnvelope({ version: 1, runs: [unsafe], observationStartedAt: ago(1), observationEndedAt: T }, { attest: () => true });
  const normalized = normalizeEvidence({ runs: [unsafe], observationStartedAt: ago(1), observationEndedAt: T }, proof);
  assert.deepEqual(calculateHealth(normalized, T).rates.deployment, { successful: 1, eligible: 1 });
});

test('proof witness cannot be substituted by a raw envelope field', () => {
  const raw = run('r1');
  raw.attest = () => true;
  const verification = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(1), observationEndedAt: T,
    attest: () => true }, { expected: { installation: 'fixture' } });
  assert.equal(verification.asOfVerified, false);
});

test('publication identities must bind revision, artifact, deployment and historical observation', () => {
  const raw = run('r1');
  const p = raw.attempts[0].deployment.publication;
  p.revision = 'state-a'; p.generated = 'sha-a'; p.uploaded = 'sha-a'; p.deployed = 'sha-a'; p.served = 'sha-a';
  p.artifactId = 'artifact-a'; p.uploadedArtifactId = 'artifact-a'; p.deploymentId = 'deploy-a';
  p.servedObservationAt = ago(0.5); p.historical = true;
  const prove = candidate => validateProofEnvelope({ version: 1, runs: [candidate], observationStartedAt: ago(1), observationEndedAt: T },
    { attest: () => true, expected: { installation: 'fixture' } });
  for (const change of [x => { x.attempts[0].deployment.publication.uploaded = 'other'; },
    x => { x.attempts[0].deployment.publication.deploymentId = null; },
    x => { x.attempts[0].deployment.publication.servedObservationAt = T; },
    x => { x.attempts[0].deployment.publication.historical = false; }]) {
    const candidate = structuredClone(raw); change(candidate);
    const normalized = normalizeEvidence({ runs: [candidate], observationStartedAt: ago(1), observationEndedAt: T }, prove(candidate));
    assert.equal(calculateHealth(normalized, T).rates.deployment, null);
  }
});

test('served observation outside bounded observation interval cannot prove publication', () => {
  const raw = run('r1');
  raw.attempts[0].deployment.publication.servedObservationAt = ago(0.9);
  const proof = validateProofEnvelope({ version: 1, runs: [raw], observationStartedAt: ago(0.5), observationEndedAt: T }, { attest: () => true });
  const result = calculateHealth(normalizeEvidence({ runs: [raw], observationStartedAt: ago(0.5), observationEndedAt: T }, proof), T);
  assert.equal(result.rates.deployment, null);
});
