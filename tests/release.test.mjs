import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('package, Unreleased entry and draft agree on the planned stable tag', async () => {
  const { version } = JSON.parse(await read('package.json'));
  assert.equal(version, '0.1.1');
  const tag = `v${version}`;
  const path = `docs/RELEASE-${tag}.md`;
  const changelog = await read('CHANGELOG.md');
  assert.equal(changelog.match(/^## (.+)$/m)?.[1], `Unreleased — ${tag}`);
  assert.ok(changelog.includes(`](${path})`));
  const notes = await read(path);
  assert.equal(notes.split(/\r?\n/, 1)[0], `# RepoPulse ${tag} — draft release notes`);
  assert.ok(notes.includes(`Planned Git tag: \`${tag}\``));
  assert.ok(notes.includes(`Package version: \`${version}\``));
});

test('the first README badge links to the latest official stable release, not a planned version', async () => {
  const readme = await read('README.md');
  const firstBadge = readme.split(/\r?\n/).find(line => /^(?:\[)?!\[/.test(line));
  const link = firstBadge?.match(/^\[!\[([^\]]+)\]\(([^)]+)\)\]\(([^)]+)\)$/);
  assert.ok(link, 'expected a linked release badge');
  const [, alt, image, destination] = link;
  assert.match(alt, /release/i);
  const upstream = 'abinadwan/RepoPulse';
  const url = new URL(image);
  assert.equal(url.username, '');
  assert.equal(url.password, '');
  assert.equal(url.hash, '');
  assert.equal(url.origin + url.pathname, `https://img.shields.io/github/v/release/${upstream}`);
  assert.equal(url.searchParams.get('style'), 'for-the-badge');
  assert.equal(url.searchParams.get('logo'), 'github');
  assert.equal(url.searchParams.has('include_prereleases'), false);
  assert.equal(destination, `https://github.com/${upstream}/releases/latest`);
  const [owner, repo] = upstream.split('/');
  assert.ok(!readme.replace(firstBadge, '').includes(upstream));
  assert.ok(!readme.includes(`${owner}.github.io/${repo}`));
});
