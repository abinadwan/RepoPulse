import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ApiError, repositorySlug, validToken } from '../github/client.mjs';
import { validateLiveFeed } from '../history/live-feed-schema.mjs';
import { liveFeedBytes } from './export-live-feed.mjs';
import { githubRead, publicationMaxAge } from './live-delivery.mjs';

const syntheticDigest = 'e90b2701eb8e707888c8e8e5ffd56a6041d4f2480a205415c63532be49b0a305';

export async function buildSyntheticPages(output) {
  const [html, feed, license] = await Promise.all(['dashboard/index.html', 'dashboard/feed.json', 'LICENSE'].map(file => readFile(new URL(`../../${file}`, import.meta.url))));
  const normalized = feed.toString('utf8').replace(/\r\n/g, '\n');
  if (createHash('sha256').update(normalized).digest('hex') !== syntheticDigest) throw new Error('Expected the pinned synthetic fixture');
  await mkdir(output);
  await writeFile(join(output, 'index.html'), html, { flag: 'wx' });
  await writeFile(join(output, 'feed.json'), feed, { flag: 'wx' });
  await writeFile(join(output, 'LICENSE'), license, { flag: 'wx' });
}

export async function readLiveFeed(directory, digest, { now = Date.now } = {}) {
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest) ||
      !(await lstat(directory)).isDirectory() || (await readdir(directory)).join(',') !== 'feed.json') {
    throw new Error('Unexpected live input');
  }
  const file = join(directory, 'feed.json');
  const info = await lstat(file);
  if (!info.isFile() || info.nlink !== 1 || info.size < 1 || info.size > liveFeedBytes) throw new Error('Invalid live feed file');
  const bytes = await readFile(file);
  if (bytes.length !== info.size || createHash('sha256').update(bytes).digest('hex') !== digest) {
    throw new Error('Live feed integrity check failed');
  }
  const feed = validateLiveFeed(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  // JSON.parse collapses duplicate keys; never publish bytes it silently discarded.
  const compact = JSON.stringify(feed);
  if (!bytes.equals(Buffer.from(compact)) && !bytes.equals(Buffer.from(compact + '\n'))) {
    throw new Error('Noncanonical live feed');
  }
  const age = now() - Date.parse(feed.updatedAt);
  if (age < -60_000 || age > publicationMaxAge) throw new Error('Live feed is outside the freshness window');
  return { feed, bytes };
}

export async function buildLivePages(output, directory, digest, { verifyPublic, now } = {}) {
  if (typeof verifyPublic !== 'function') throw new Error('Public visibility verification is required');
  const { bytes, feed } = await readLiveFeed(directory, digest, { now });
  for (const { label } of feed.repositories) {
    if (!await verifyPublic(label)) throw new Error('Public visibility could not be confirmed');
  }
  const [source, license] = await Promise.all([
    readFile(new URL('../../dashboard/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../../LICENSE', import.meta.url))
  ]);
  const marker = '/* REPOPULSE_LIVE_VALIDATOR */ null';
  if (source.split(marker).length !== 2) throw new Error('Missing dashboard validator marker');
  const html = source.replace(marker, () => '(' + validateLiveFeed.toString() + ')');
  await mkdir(output);
  await writeFile(join(output, 'index.html'), html, { flag: 'wx' });
  await writeFile(join(output, 'feed.json'), bytes, { flag: 'wx' });
  await writeFile(join(output, 'LICENSE'), license, { flag: 'wx' });
}

export async function verifyPublicRepository(name, token, transport) {
  if (!validToken(token)) throw new Error('Invalid API request');
  const route = repositorySlug(name);
  const repo = await githubRead('/repos/' + route, token, transport);
  return repo?.private === false && repo.visibility === 'public' && repositorySlug(repo.full_name) === route;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let stage = 'input validation';
  try {
    const { FEED_SHA256: sha, FEED_READ_TOKEN: token } = process.env;
    const [, , directory, output, extra] = process.argv;
    if (!directory || !output || extra !== undefined) throw new Error();
    stage = 'read credential configuration';
    if (!validToken(token)) throw new Error();
    stage = 'input validation';
    await buildLivePages(output, directory, sha, {
      verifyPublic: async name => {
        stage = 'authenticated public metadata';
        const isPublic = await verifyPublicRepository(name, token);
        stage = 'visibility or site assembly';
        return isPublic;
      }
    });
  } catch (error) {
    const status = error instanceof ApiError ? error.httpStatus : null;
    const detail = stage === 'authenticated public metadata' && Number.isInteger(status) && status >= 100 && status <= 599
      ? ` (HTTP ${status}${error.quotaExhausted ? '; quota exhausted' : ''})` : '';
    console.error('Live Pages build refused: ' + stage + detail);
    process.exitCode = 1;
  }
}
