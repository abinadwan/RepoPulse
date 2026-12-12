import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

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
