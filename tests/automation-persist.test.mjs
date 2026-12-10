import test from 'node:test';
import assert from 'node:assert/strict';
import { persistCollection } from '../src/automation/persist.mjs';

test('saves incomplete collection against the restored revision before reporting status', async () => {
  const events = [];
  const result = await persistCollection({
    restore: async () => { events.push('restore'); return 'baseline'; },
    collect: async () => { events.push('collect'); return { available: 4, partial: 1, unavailable: 1 }; },
    save: async revision => { assert.equal(revision, 'baseline'); events.push('save'); },
  });
  assert.deepEqual(events, ['restore', 'collect', 'save']);
  assert.equal(result.status, 'incomplete');
});

test('does not save after a failed restore or collection, and propagates stale saves', async () => {
  for (const failed of ['restore', 'collect', 'save']) {
    const events = [];
    const calls = Object.fromEntries(['restore', 'collect', 'save'].map(step => [step, async () => {
      events.push(step);
      if (step === failed) throw Error(`fixture ${step} failure`);
      return step === 'restore' ? 'baseline' : { available: 6, partial: 0, unavailable: 0 };
    }]));
    await assert.rejects(persistCollection(calls), new RegExp(`fixture ${failed} failure`));
    assert.equal(events.at(-1), failed);
  }
});
