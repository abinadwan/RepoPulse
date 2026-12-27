import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('package, approved release entry and notes agree on the planned stable tag', async () => {
  const { version } = JSON.parse(await read('package.json'));
  assert.equal(version, '0.1.3');
  const tag = `v${version}`;
  const path = `docs/RELEASE-${tag}.md`;
  const changelog = await read('CHANGELOG.md');
  assert.equal(changelog.match(/^## (.+)$/m)?.[1], `${tag} — approved for publication 2026-12-27`);
  assert.ok(changelog.includes(`](${path})`));
  const notes = await read(path);
  assert.equal(notes.split(/\r?\n/, 1)[0], `# RepoPulse ${tag} — System Health`);
  assert.ok(notes.includes('Status: **Approved for publication; tag and Release pending verification**'));
  assert.ok(notes.includes(`Planned Git tag: \`${tag}\``));
  assert.ok(notes.includes(`Package version: \`${version}\``));
});

test('the first README badge links to the latest official stable release, not a planned version', async () => {
  const readme = await read('README.md');
  const lines = readme.split(/\r?\n/);
  const firstBadge = lines[2];
  assert.equal(lines.find(line => /^(?:\[)?!\[/.test(line)), firstBadge);
  const link = firstBadge?.match(/^\[!\[([^\]]+)\]\(([^)]+)\)\]\(([^)]+)\)$/);
  assert.ok(link, 'expected a linked release badge');
  const [, alt, image, destination] = link;
  assert.equal(alt, 'Latest Release');
  const upstream = 'abinadwan/RepoPulse';
  const url = new URL(image);
  assert.equal(url.username, '');
  assert.equal(url.password, '');
  assert.equal(url.hash, '');
  assert.equal(url.origin + url.pathname, `https://img.shields.io/github/v/release/${upstream}`);
  assert.equal(image, `https://img.shields.io/github/v/release/${upstream}?style=flat-square&label=Release&color=blue`);
  assert.equal(url.searchParams.has('include_prereleases'), false);
  assert.equal(destination, `https://github.com/${upstream}/releases/latest`);
  const [owner, repo] = upstream.split('/');
  for (const [index, label, workflow] of [[3, 'CI', 'p05-ci.yml'], [4, 'Security', 'security-audit.yml']]) {
    const badge = `https://img.shields.io/github/actions/workflow/status/${upstream}/${workflow}?branch=main&style=flat-square&label=${label}`;
    assert.equal(lines[index], `[![${label}](${badge})](https://github.com/${upstream}/actions/workflows/${workflow})`);
    assert.match(await read(`.github/workflows/${workflow}`), /^name:/m);
  }
  assert.equal(lines[5], '[![MIT license](https://img.shields.io/badge/License-MIT-2EA44F?style=flat-square)](LICENSE)');
  assert.ok(!lines.filter((_, i) => i < 2 || i > 4).join('\n').includes(upstream));
  const live = `https://${owner}.github.io/${repo}/`;
  assert.ok(readme.includes(`[Live Dashboard](${live})`));
  assert.ok(readme.includes(`<a href="${live}">`));
  assert.match(readme, /owner-accepted v0\.1\.3 production deployment\. The official v0\.1\.3 GitHub Release is approved and pending publication/);
});

test('installation and release guidance disclose public Git history and the two-secret setup', async () => {
  for (const file of ['README.md', 'docs/RELEASE-v0.1.3.md']) {
    const text = await read(file);
    assert.deepEqual([...new Set(text.match(/REPOPULSE_[A-Z_]+/g))].sort(),
      ['REPOPULSE_ENABLED', 'REPOPULSE_GITHUB_TOKEN', 'REPOPULSE_TARGETS_JSON']);
    for (const term of ['history.json', 'publishFrom', '48 MiB', '16 MiB', 'permanent', 'public']) {
      assert.ok(text.includes(term), `${file} missing ${term}`);
    }
  }
});
