import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validToken } from '../github/client.mjs';
import { validateConfiguration } from '../github/collector.mjs';
import { collectConfigured } from './collect.mjs';
import { githubSaveFailureReason, githubStorage, validateStorageDestination } from './github-storage.mjs';
import { persistCollection } from './persist.mjs';

export async function runPrivate({ args, env, output, report, storageFactory = githubStorage, collect = collectConfigured }) {
  let stage = 'preflight', code = 'invalid_arguments';
  try {
    if (args.length !== 1) throw new Error();
    const { REPOPULSE_TARGETS_JSON: targets, REPOPULSE_GITHUB_TOKEN: token, REPOPULSE_STORAGE_TOKEN: storageToken } = env;
    code = 'missing_targets';
    if (!targets?.trim()) throw new Error();
    code = 'missing_collection_token';
    if (!token?.trim()) throw new Error();
    code = 'missing_storage_token';
    if (!storageToken?.trim()) throw new Error();
    code = 'invalid_collection_token';
    if (!validToken(token)) throw new Error();
    code = 'invalid_storage_token';
    if (!validToken(storageToken)) throw new Error();
    code = 'credentials_not_separate';
    if (storageToken === token) throw new Error();
    code = 'invalid_targets';
    if (Buffer.byteLength(targets) > 64 * 1024) throw new Error();
    const configuration = JSON.parse(targets);
    if (!validateConfiguration(configuration).some(target => target.enabled)) throw new Error();
    code = 'invalid_storage_destination';
    const id = env.REPOPULSE_STORAGE_REPOSITORY_ID;
    if (typeof id !== 'string' || !/^[1-9][0-9]*$/.test(id)) throw new Error();
    const destination = { repository: env.REPOPULSE_STORAGE_REPOSITORY, repositoryId: Number(id), branch: env.REPOPULSE_STORAGE_BRANCH };
    validateStorageDestination(destination);
    code = 'history_directory_unusable';
    const root = await realpath(args[0]);
    if (!(await stat(root)).isDirectory()) throw new Error();
    await access(root, constants.W_OK);
    stage = 'restore'; code = 'restore_failed';
    const storage = storageFactory(root, { ...destination, token: storageToken });
    delete env.REPOPULSE_STORAGE_TOKEN;
    const totals = await persistCollection({
      restore: () => storage.restore(),
      collect: () => {
        stage = 'collect'; code = 'collection_failed';
        return collect(root, configuration, { collector: { auth: () => token } });
      },
      save: revision => { stage = 'save'; code = 'save_failed'; return storage.save(revision); },
    });
    output(JSON.stringify(totals));
    return totals.status === 'incomplete' ? 2 : 0;
  } catch (error) {
    const reason = stage === 'save' ? githubSaveFailureReason(error) : undefined;
    report(JSON.stringify({ status: 'failed', stage, code, ...(reason ? { reason } : {}) }));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runPrivate({ args: process.argv.slice(2), env: process.env, output: console.log, report: console.error });
}
