import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { validateLiveFeed } from '../history/live-feed-schema.mjs';
import { liveFeedBytes } from './export-live-feed.mjs';
const publicationMaxAge = 48 * 60 * 60 * 1000;

const syntheticDigest = '9ca8eaa913296111bf8c82e81ee6ce5713ca9931c1c21d6ac9747ef361c9aca6';
const analyticsFile = 'traffic-analytics.mjs';
const analyticsSource = new URL(`../../dashboard/${analyticsFile}`, import.meta.url);

export async function buildSyntheticPages(output) {
  const [html, feed, license, analytics] = await Promise.all([
    ...['dashboard/index.html', 'dashboard/feed.json', 'LICENSE'].map(file => readFile(new URL(`../../${file}`, import.meta.url))),
    readFile(analyticsSource)
  ]);
  const normalized = feed.toString('utf8').replace(/\r\n/g, '\n');
  if (createHash('sha256').update(normalized).digest('hex') !== syntheticDigest) throw new Error('Expected the pinned synthetic fixture');
  await mkdir(output);
  await writeFile(join(output, 'index.html'), html, { flag: 'wx' });
  await writeFile(join(output, 'feed.json'), feed, { flag: 'wx' });
  await writeFile(join(output, 'LICENSE'), license, { flag: 'wx' });
  await writeFile(join(output, analyticsFile), analytics, { flag: 'wx' });
}

export async function readLiveFeed(directory, digest, { now = Date.now, filename = 'feed.json' } = {}) {
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest) ||
      !/^feed(?:-[1-9]\d*-[1-9]\d*)?\.json$/.test(filename) ||
      !(await lstat(directory)).isDirectory() || (await readdir(directory)).join(',') !== filename) {
    throw new Error('Unexpected live input');
  }
  const file = join(directory, filename);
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

export async function buildLivePages(output, directory, digest, { verifyPublic, beforeWrite, now, filename } = {}) {
  if (typeof verifyPublic !== 'function') throw new Error('Public visibility verification is required');
  const { bytes, feed } = await readLiveFeed(directory, digest, { now, filename });
  for (const { label } of feed.repositories) {
    if (!await verifyPublic(label)) throw new Error('Public visibility could not be confirmed');
  }
  const [source, license, analytics] = await Promise.all([
    readFile(new URL('../../dashboard/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../../LICENSE', import.meta.url)),
    readFile(analyticsSource)
  ]);
  const marker = '/* REPOPULSE_LIVE_VALIDATOR */ null';
  if (source.split(marker).length !== 2) throw new Error('Missing dashboard validator marker');
  const html = source.replace(marker, () => '(' + validateLiveFeed.toString() + ')');
  if (beforeWrite) await beforeWrite();
  await mkdir(output);
  await writeFile(join(output, 'index.html'), html, { flag: 'wx' });
  await writeFile(join(output, 'feed.json'), bytes, { flag: 'wx' });
  await writeFile(join(output, 'LICENSE'), license, { flag: 'wx' });
  await writeFile(join(output, analyticsFile), analytics, { flag: 'wx' });
}
