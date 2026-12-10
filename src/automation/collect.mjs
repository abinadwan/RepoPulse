import { readFile } from 'node:fs/promises';
import { runCollection } from '../history/store.mjs';

export async function collectPrivate(root, configPath, options = {}) {
  return collectConfigured(root, JSON.parse(await readFile(configPath, 'utf8')), options);
}

export async function collectConfigured(root, configuration, options = {}) {
  if (!Array.isArray(configuration?.repositories) || !configuration.repositories.some(target => target?.enabled === true)) throw new Error('No enabled collection targets');
  const { collection } = await runCollection(root, configuration, options);
  const totals = { available: 0, partial: 0, unavailable: 0 };
  for (const result of collection.results) for (const operation of Object.values(result.operations)) totals[operation.outcome]++;
  return totals;
}
