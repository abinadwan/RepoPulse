import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('../../', import.meta.url);
const current = await readFile(new URL('dashboard/index.html', root));
const analytics = await readFile(new URL('dashboard/traffic-analytics.mjs', root));
const screenshots = process.env.P04_SCREENSHOTS;
const screenshotBaselineSha = '24e0951db6c64ca3c801a34f8656c37cab0d0217';
const baseline = screenshots ? execFileSync('git', ['show', `${screenshotBaselineSha}:dashboard/index.html`], { cwd: new URL(root) }) : current;
if (screenshots) {
  assert.match(baseline.toString(), /\.health-item \{/);
  assert.match(current.toString(), /health-group--lead/);
  assert.notDeepEqual(baseline, current, 'Screenshot baseline must differ from the current dashboard');
}
const feed = JSON.parse(await readFile(new URL('dashboard/feed.json', root), 'utf8'));
const server = createServer((request, response) => {
  if (request.url?.endsWith('/feed.json')) {
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(feed));
  } else if (request.url === '/after/traffic-analytics.mjs') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(analytics);
  } else if (request.url === '/before/' || request.url === '/after/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      .end(request.url === '/before/' ? baseline : current);
  } else response.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.P04_BROWSER_PATH });
try {
  const context = await browser.newContext({ colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (screenshots) await mkdir(screenshots, { recursive: true });
  const states = [
    ['success', { overall: 'healthy', freshness: 'fresh', latest: { collection: 'success', deployment: 'success', pipeline: 'success' } }],
    ['failed', { overall: 'critical', freshness: 'critical', latest: { collection: 'failed', deployment: 'skipped', pipeline: 'failed' } }],
    ['stale', { overall: 'degraded', freshness: 'stale', latest: { collection: 'success', deployment: 'success', pipeline: 'success' } }],
    ['partial', { overall: 'degraded', freshness: 'fresh', latest: { collection: 'success', deployment: 'unknown', pipeline: 'unknown' } }],
    ['unknown', { overall: 'unknown', freshness: 'unknown', latest: { collection: 'unknown', deployment: 'unknown', pipeline: 'unknown' } }],
  ];
  for (const [name, state] of states) {
    Object.assign(feed.health, state);
    feed.health.rates = name === 'success' ? {
      collection: { successful: 4, eligible: 5 }, deployment: { successful: 4, eligible: 5 },
      pipeline: { successful: 4, eligible: 5 }
    } : name === 'failed' ? {
      collection: { successful: 0, eligible: 5 }, deployment: null, pipeline: { successful: 0, eligible: 5 }
    } : { collection: null, deployment: null, pipeline: null };
    feed.health.rateWindow = ['success', 'failed'].includes(name) ? {
      start: '2025-12-08T00:00:00.000Z', end: '2026-01-07T00:00:00.000Z',
      calculatedAt: '2026-01-07T00:00:00.000Z'
    } : null;
    feed.health.lastVerified = name === 'unknown' ? {
      collection: 'success', deployment: 'success', pipeline: 'success', observedAt: '2026-01-06T02:00:00.000Z'
    } : null;
    feed.health.statusObservedAt = name === 'unknown' ? null : '2026-01-07T00:00:00.000Z';
    for (const language of ['en', 'ar']) for (const theme of ['light', 'dark', 'system']) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(origin + '/after/');
      await page.locator('#language').selectOption(language);
      await page.locator('#theme').selectOption(theme);
      assert.equal(await page.locator('html').getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme === 'system' ? 'light' : theme);
      assert.equal(await page.locator('.health-group').count(), 4);
      assert.equal(await page.locator('.health-value[data-state="' + state.latest.collection + '"]').count() > 0, true);
      if (name === 'unknown') {
        assert.match(await page.locator('#healthGrid').innerText(), language === 'ar' ? /عملية سابقة/ : /Previously verified/);
        assert.equal(await page.locator('.health-value[data-state="unknown"]').count() > 0, true);
      }
      if (name === 'success') assert.equal(await page.locator('.health-group--rates .health-summary bdi[dir="ltr"]').count(), 3);
      else if (name === 'failed') {
        assert.equal(await page.locator('.health-group--rates .health-summary bdi[dir="ltr"]').count(), 2);
        assert.equal(await page.locator('.health-group--rates .health-summary bdi').first().innerText(), '0/5');
        assert.equal(await page.locator('.health-value[data-state="unavailable"]').count(), 1);
      }
      else assert.equal(await page.locator('.health-value[data-state="unavailable"]').count(), 3);
      for (const width of [1280, 768, 375]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
          `${name} ${language} ${theme} overflow at ${width}px`);
      }
      if (screenshots && name === 'unknown' && language === 'en' && theme === 'light') {
        await page.locator('.health-group--rates').waitFor();
        await page.locator('#health').screenshot({ path: join(screenshots, 'p04-health-after-mobile.png') });
        await page.goto(origin + '/before/');
        await page.locator('#healthGrid .health-item:last-child').waitFor();
        await page.locator('#health').screenshot({ path: join(screenshots, 'p04-health-before-mobile.png') });
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.locator('#health').screenshot({ path: join(screenshots, 'p04-health-before-desktop.png') });
        await page.goto(origin + '/after/');
        await page.locator('.health-group--rates').waitFor();
        await page.locator('#health').screenshot({ path: join(screenshots, 'p04-health-after-desktop.png') });
      }
    }
  }
  assert.deepEqual(errors, []);
  await context.close();
} finally {
  await browser.close();
  server.close();
}
