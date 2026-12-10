// The adapter must restore validated bytes and reject a save if its revision is stale.
// A failed restore or collection never reaches the persistence step.
export async function persistCollection({ restore, collect, save }) {
  const revision = await restore();
  const totals = await collect();
  await save(revision);
  return { ...totals, status: totals.partial || totals.unavailable ? 'incomplete' : 'available' };
}
