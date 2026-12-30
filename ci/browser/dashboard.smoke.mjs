import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium, firefox, webkit } from 'playwright-core';
import { buildLivePages, buildSyntheticPages } from '../../src/automation/pages.mjs';
import { validateLiveFeed } from '../../src/history/live-feed-schema.mjs';

const engines = { chromium, firefox, webkit };
const engine = process.env.BROWSER_ENGINE;
assert.ok(Object.hasOwn(engines, engine), 'Set BROWSER_ENGINE to chromium, firefox or webkit');
const launch = () => engines[engine].launch({ executablePath: process.env.P04_BROWSER_PATH });

const filteredRows = [
  { date: '2026-01-03', views: 61, clones: 12 },
  { date: '2026-01-05', views: 58, clones: null },
];
const localized = {
  en: { dir: 'ltr', status: 'Synthetic demo', chart: 'Daily traffic', views: 'Views', empty: 'No data in the selected range.' },
  ar: { dir: 'rtl', status: 'بيانات تجريبية', chart: 'الحركة اليومية', views: 'المشاهدات', empty: 'لا توجد بيانات في الفترة المحدّدة.' },
};

async function assertLocale(page, language, { empty = false } = {}) {
  const copy = localized[language];
  assert.equal(await page.locator('html').getAttribute('lang'), language);
  assert.equal(await page.locator('html').getAttribute('dir'), copy.dir);
  assert.equal(await page.locator('#status').textContent(), copy.status);
  assert.equal(await page.locator('#rangeMessage').textContent(), empty ? copy.empty : '');
  if (!empty) {
    assert.equal(await page.locator('#chart').getAttribute('aria-label'), copy.chart);
    assert.equal(await page.locator('#viewsHead').textContent(), copy.views);
  }
}

async function assertLayout(page, width) {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForFunction(() => {
    const chart = document.getElementById('chart');
    return chart.viewBox.baseVal.width === Math.max(260, chart.clientWidth) &&
      chart.viewBox.baseVal.height === Math.max(180, chart.clientHeight);
  });
  const layout = await page.evaluate(() => ({
    viewport: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    boxes: ['#filters', '#repo', '#compare', '#start', '#end', '#resetDates', '#csv', '#json', '#chart', '#comparison', '#records'].map(selector => {
      const { left, right, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { left, right, width, height };
    }),
  }));
  assert.equal(layout.viewport, width);
  assert.ok(layout.scrollWidth <= layout.clientWidth, `Page scrolls horizontally at ${width}px: ${layout.scrollWidth}px`);
  for (const { left, right, width: boxWidth, height } of layout.boxes) {
    assert.ok(boxWidth > 0 && height > 0 && left >= -1 && right <= width + 1,
      `Expected a visible in-bounds control/chart/table at ${width}px, got [${left}, ${right}]`);
  }
}

async function downloadText(page, format) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: format.toUpperCase(), exact: true }).click(),
  ]);
  assert.equal(download.suggestedFilename(), `repopulse.${format}`);
  return readFile(await download.path(), 'utf8');
}

test(`${engine}: synthetic Pages boots, switches locale, resizes and exports`, { timeout: 90_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'repopulse-browser-'));
  const site = join(root, 'site');
  let server;
  let browser;
  try {
    await buildSyntheticPages(site);
    const html = await readFile(join(site, 'index.html'));
    const feed = await readFile(join(site, 'feed.json'));
    const analytics = await readFile(join(site, 'traffic-analytics.mjs'));
    server = createServer((request, response) => {
      if (request.method === 'GET' && request.url === '/RepoPulse/') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } else if (request.method === 'GET' && request.url === '/RepoPulse/feed.json') {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(feed);
      } else if (request.method === 'GET' && request.url === '/RepoPulse/traffic-analytics.mjs') {
        response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(analytics);
      } else {
        response.writeHead(404).end();
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;

    browser = await launch();
    t.diagnostic(`Browser version: ${browser.version()}`);
    const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
    const outbound = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      outbound.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    let fixtureFailures = 0;
    await context.route('**/feed.json', route => {
      if (fixtureFailures++ === 0) return route.fulfill({ status: 503 });
      return route.fallback();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    assert.equal((await page.goto(origin + '/RepoPulse/')).status(), 200);
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    assert.equal(await page.locator('#status').textContent(), 'The data feed could not be loaded or validated.');
    assert.equal(await page.locator('#filters').isHidden(), true);
    await retry.click();
    await page.locator('#rows tr').first().waitFor({ state: 'visible' });
    assert.equal(fixtureFailures, 2);
    assert.equal(await retry.isHidden(), true);
    assert.equal(await page.locator('#repo option:checked').textContent(), 'Example project');
    assert.equal(await page.locator('#rows tr').count(), 5);
    assert.deepEqual(await page.locator('#cards > [data-metric] strong').allTextContents(), ['289', '42', 'Not reported in this feed', 'Not reported in this feed']);
    await assertLocale(page, 'en');
    const unknownEn = 'Coverage unknown: approved publication start is unavailable.';
    const unknownAr = 'تغطية البيانات غير معروفة: نطاق النشر المؤهل غير متاح.';
    // The legacy v1 feed has no approved publication boundary: row counts are not eligible-range coverage.
    assert.equal(await page.locator('#coverageNote').textContent(), unknownEn);
    assert.equal(await page.locator('#cards > [data-metric="views"]').getAttribute('data-availability'), 'unknown');
    const chart = page.locator('#chart');
    assert.equal(await chart.locator('.point[tabindex="0"]').count(), 1);
    await chart.locator('.point[tabindex="0"]').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    assert.match(await page.locator('#tooltip').textContent(), /Jan 4, 2026.*Views: —.*Clones: —/);
    await page.keyboard.press('ArrowRight');
    assert.match(await page.locator('#tooltip').textContent(), /Jan 5, 2026.*Views: 58.*Clones: —/);
    await page.keyboard.press('Escape');
    assert.match(await page.locator('#tooltip').textContent(), /arrow keys/);
    assert.equal(await chart.locator('path.views').getAttribute('d').then(value => (value.match(/M/g) ?? []).length), 2);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

    await page.locator('#compare').selectOption({ label: 'Example library' });
    await page.locator('#start').fill('2026-01-03');
    await page.locator('#end').fill('2026-01-05');
    await page.waitForFunction(() => document.querySelectorAll('#rows tr').length === 2);
    assert.deepEqual(await page.locator('#rows time').evaluateAll(items => items.map(item => item.dateTime)), ['2026-01-03', '2026-01-05']);
    assert.deepEqual(await page.locator('#rows time').allTextContents(), ['Jan 3, 2026', 'Jan 5, 2026']);
    assert.deepEqual(await page.locator('#rows td:not(:first-child)').allTextContents(), ['61', '12', '58', '—']);
    assert.deepEqual(await page.locator('#comparison [data-metric="views"] .compare-entry p').allTextContents(), ['119', '49']);
    assert.deepEqual(await page.locator('#comparison [data-metric="clones"] .compare-entry p').allTextContents(), ['12', '11']);
    assert.equal(await page.locator('#comparison .track').count(), 0, 'Legacy coverage cannot support comparison bars');

    // Keep a per-document sentinel so a reload cannot satisfy the language assertions.
    await page.evaluate(() => { document.documentElement.dataset.smokeDocument = 'original'; });
    for (const language of ['en', 'ar']) {
      await page.locator('#language').selectOption(language);
      await assertLocale(page, language);
      assert.equal(await page.locator('#coverageNote').textContent(), language === 'en' ? unknownEn : unknownAr);
      assert.match(await page.locator('#cards > [data-metric="views"] small').textContent(), language === 'en'
        ? /Eligible days unknown/ : /الأيام المؤهلة غير معروفة/);
      for (const theme of ['light', 'dark']) {
        await page.locator('#theme').selectOption(theme);
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        for (const width of [320, 375, 390, 768, 1024, 1280, 1440, 1920]) await assertLayout(page, width);
      }
      assert.equal(await downloadText(page, 'csv'), 'date,views,clones\r\n2026-01-03,61,12\r\n2026-01-05,58,');
      assert.deepEqual(JSON.parse(await downloadText(page, 'json')), {
        schemaVersion: 1,
        datasetKind: 'synthetic',
        repositories: [{ label: 'Example project', daily: filteredRows }],
      });
    }

    await page.locator('#start').fill('2026-02-01');
    await page.locator('#end').fill('2026-02-02');
    await page.waitForFunction(() => document.getElementById('details').hidden);
    await assertLocale(page, 'ar', { empty: true });
    await page.locator('#language').selectOption('en');
    await assertLocale(page, 'en', { empty: true });
    assert.equal(await page.locator('html').getAttribute('data-smoke-document'), 'original');
    assert.equal(await page.locator('#details').isHidden(), true);
    for (const format of ['csv', 'json']) assert.equal(await page.locator(`#${format}`).isDisabled(), true);
    await page.locator('#resetDates').click();
    assert.equal(await page.locator('#start').inputValue(), '');
    assert.equal(await page.locator('#end').inputValue(), '');
    assert.equal(await page.locator('#rows tr').count(), 5);
    await page.locator('#repo').selectOption({ label: 'Example library' });
    assert.equal(await page.locator('#compare').inputValue(), '');
    assert.equal(await page.locator('#comparison').isHidden(), true);
    await page.locator('#start').fill('2026-01-06');
    await page.locator('#end').fill('2026-01-01');
    await page.waitForFunction(() => document.getElementById('start').getAttribute('aria-invalid') === 'true');
    assert.equal(await page.locator('#rangeMessage').textContent(), 'Choose an end date on or after the start date.');
    assert.equal(await page.locator('#csv').isDisabled(), true);
    await context.close();
    assert.deepEqual(pageErrors, [], 'No uncaught dashboard script errors');
    assert.deepEqual(outbound, [], 'Dashboard should not request external origins');
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  }
});

test(`${engine}: dashboard analytics, comparison and unchanged exports`, { timeout: 90_000 }, async t => {
  const source = new URL('../../dashboard/', import.meta.url);
  const day = n => `2026-01-0${n}`;
  const row = (n, views, clones) => ({
    date: day(n), views, clones, uniqueViews: views === null ? null : Math.ceil(views / 2),
    uniqueClones: clones === null ? null : Math.ceil(clones / 2),
    viewsState: views === null ? 'partial' : 'available', clonesState: clones === null ? 'partial' : 'available',
  });
  const primary = [row(1, 0, 2), row(2, 0, 1), row(3, 10, 0), row(4, 10, null)];
  const secondary = [row(1, 1, 1), row(2, 1, 2), row(3, 3, null), row(4, 9, null)];
  const feed = {
    schemaVersion: 2, datasetKind: 'approved-public', updatedAt: '2026-01-05T12:00:00.000Z',
    repositories: [{ label: 'example/alpha', eligibleStart: day(1), daily: primary },
      { label: 'example/beta', eligibleStart: day(1), daily: secondary }],
  };
  validateLiveFeed(feed);
  const html = await readFile(new URL('index.html', source), 'utf8');
  const assets = new Map([
    ['/test/', ['text/html; charset=utf-8', html.replace('/* REPOPULSE_LIVE_VALIDATOR */ null', () => `(${validateLiveFeed})`)]],
    ['/test/traffic-analytics.mjs', ['text/javascript', await readFile(new URL('traffic-analytics.mjs', source))]],
    ['/test/feed.json', ['application/json', JSON.stringify(feed)]],
  ]);
  const server = createServer((request, response) => {
    const asset = assets.get(request.url);
    if (request.method !== 'GET' || !asset) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': asset[0] }).end(asset[1]);
  });
  let browser;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await launch();
    const context = await browser.newContext({
      timezoneId: 'UTC', acceptDownloads: true, serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    const outbound = [], errors = [], failed = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      outbound.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) failed.push(response.url()); });
    await page.goto(origin + '/test/');
    await page.locator('#status[data-state="ready"]').waitFor();
    await page.locator('#language').selectOption('en');
    await page.locator('#repo').selectOption({ label: 'example/alpha' });
    await page.locator('#compare').selectOption({ label: 'example/beta' });
    await page.locator('#start').fill(day(3));
    await page.locator('#end').fill(day(4));
    const cards = metric => page.locator(`#cards > [data-metric="${metric}"]`);
    const overview = metric => page.locator(`#overviewCards > [data-metric="${metric}"]`);
    const rankings = metric => page.locator(`#rankings [data-metric="${metric}"]`);
    const comparison = metric => page.locator(`#comparison [data-metric="${metric}"] .compare-entry`);
    assert.equal(await cards('views').locator('strong').first().textContent(), '20');
    assert.equal(await cards('clones').locator('strong').first().textContent(), '0');
    assert.equal(await overview('views').locator('strong').first().textContent(), '32');
    assert.equal(await overview('clones').locator('strong').first().textContent(), '0');
    assert.match(await rankings('views').innerText(), /example\/alpha[\s\S]*example\/beta/);
    assert.doesNotMatch(await rankings('clones').innerText(), /example\/(alpha|beta)/);
    assert.equal(await comparison('views').count(), 2);
    assert.equal(await comparison('views').locator('.track').count(), 2);
    assert.equal(await comparison('clones').count(), 2);
    assert.match(await comparison('clones').last().innerText(), /No measurements/i);
    assert.equal(await comparison('clones').locator('.track').count(), 0);
    assert.equal(await cards('clones').getAttribute('data-availability'), 'partial');
    assert.match(await page.locator('#individualWindow').innerText(), /Jan 3[\s\S]*Jan 4[\s\S]*Jan 1[\s\S]*Jan 2/);
    await cards('views').locator('summary').click();
    assert.match(await cards('views').innerText(), /2026-01-03, 2026-01-04/);
    assert.match(await cards('views').innerText(), /\+20 · Percentage unavailable/);
    await page.locator('#metricMode').selectOption('uniques');
    assert.equal(await cards('uniqueViews').locator('strong').first().textContent(), '10');
    assert.equal(await overview('uniqueViews').locator('strong').first().textContent(), '17');
    assert.match(await cards('uniqueViews').innerText(), /sum of daily uniques/i);
    const csv = 'date,views,clones,uniqueViews,uniqueClones,viewsState,clonesState\r\n' +
      `${day(3)},10,0,5,0,available,available\r\n${day(4)},10,,5,,available,partial`;
    const expectedJSON = { ...feed, repositories: [{ label: 'example/alpha', daily: primary.slice(2) }] };
    const output = process.env.P04_KPI_SCREENSHOTS;
    if (output) await mkdir(output, { recursive: true });
    for (const language of ['en', 'ar']) {
      await page.locator('#language').selectOption(language);
      assert.equal(await page.locator('html').getAttribute('dir'), language === 'en' ? 'ltr' : 'rtl');
      assert.equal(await downloadText(page, 'csv'), csv);
      assert.deepEqual(JSON.parse(await downloadText(page, 'json')), expectedJSON);
      for (const theme of ['light', 'dark']) {
        await page.locator('#theme').selectOption(theme);
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        for (const [size, width] of [['desktop', 1280], ['mobile', 375]]) {
          await assertLayout(page, width);
          if (size === 'mobile') {
            const hint = page.locator('#recordsScrollHint');
            assert.equal(await hint.isVisible(), true);
            assert.match(await hint.innerText(), language === 'en' ? /Scroll horizontally/ : /مرّر أفقيًا/);
            const table = await page.locator('#records').evaluate(node => {
              const viewport = node.querySelector('.records-scroll');
              return {
                focusable: viewport?.tabIndex === 0,
                horizontallyScrollable: viewport ? viewport.scrollWidth > viewport.clientWidth : false,
                namedRegion: viewport?.getAttribute('role') === 'region' && viewport.getAttribute('aria-labelledby') === 'caption',
                described: viewport?.getAttribute('aria-describedby') === 'recordsScrollHint',
                splitsWords: getComputedStyle(node.querySelector('th')).overflowWrap !== 'normal',
              };
            });
            assert.deepEqual(table, { focusable: true, horizontallyScrollable: true, namedRegion: true, described: true, splitsWords: false });
            const scroller = page.locator('.records-scroll');
            await scroller.evaluate(node => { node.scrollLeft = 0; });
            await scroller.focus();
            assert.equal(await scroller.evaluate(node => node.ownerDocument.activeElement === node), true);
            await page.keyboard.press(language === 'en' ? 'ArrowRight' : 'ArrowLeft');
            await page.waitForFunction(() => Math.abs(document.querySelector('.records-scroll').scrollLeft) > 0);
            await page.keyboard.press(language === 'en' ? 'ArrowLeft' : 'ArrowRight');
            await page.waitForFunction(() => document.querySelector('.records-scroll').scrollLeft === 0);
            await scroller.evaluate(node => node.blur());
          } else {
            assert.equal(await page.locator('#recordsScrollHint').isVisible(), false);
          }
          assert.deepEqual(await insufficientAnalyticsContrast(page), [], `${language}/${theme}/${size} text contrast`);
          if (output) {
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.screenshot({ path: join(output, `p04-kpi-${language}-${theme}-${size}.png`),
              fullPage: true, animations: 'disabled' });
          }
        }
      }
    }
    await page.locator('#language').selectOption('en');
    await page.locator('#start').fill(day(4));
    assert.equal(await page.locator('#rows tr').count(), 1);
    assert.equal(await cards('clones').locator('strong').textContent(), 'No measurements');
    assert.equal(await cards('clones').getAttribute('data-availability'), 'unavailable');
    await page.locator('#resetDates').click();
    assert.equal(await page.locator('#rows tr').count(), primary.length);
    assert.deepEqual(errors, []);
    assert.deepEqual(outbound, []);
    assert.deepEqual(failed, []);
    t.diagnostic('All observations were authored in this test; no external requests were made.');
  } finally {
    try { await browser?.close(); }
    finally { if (server.listening) await new Promise(resolve => server.close(resolve)); }
  }
});

// WCAG text contrast for visible text with a solid, opaque computed backdrop.
// This is intentionally not a full audit of gradients, non-text contrast or focus.
async function insufficientAnalyticsContrast(page) {
  return page.locator('#cards, #overviewCards, #rankings, #comparison').evaluateAll(roots => {
    const rgb = value => {
      const match = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(value);
      return match && match.slice(1).map(Number);
    };
    const luminance = channels => channels.map(c => c / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    let measured = 0;
    const failures = [];
    for (const root of roots) for (const element of [root, ...root.querySelectorAll('*')]) {
      if (!element.getClientRects().length || !Array.from(element.childNodes)
        .some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())) continue;
      const style = getComputedStyle(element);
      const foreground = rgb(style.color);
      let background;
      for (let node = element; node; node = node.parentElement) {
        const layer = getComputedStyle(node);
        if (layer.backgroundImage !== 'none') break;
        background = rgb(layer.backgroundColor);
        if (background || layer.backgroundColor !== 'rgba(0, 0, 0, 0)') break;
      }
      if (!foreground || !background) continue;
      measured++;
      const [high, low] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
      const ratio = (high + 0.05) / (low + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.67 && parseInt(style.fontWeight, 10) >= 700);
      if (ratio < (large ? 3 : 4.5)) failures.push(`${root.id}: ${element.textContent.slice(0, 50)} (${ratio.toFixed(2)})`);
    }
    return measured > 0 ? failures : ['No supported analytics text contrast samples'];
  });
}

test(engine + ': live Pages uses verified links, daily uniques, UTC freshness and partial states', { timeout: 90_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'repopulse-live-browser-'));
  const input = join(root, 'input'), site = join(root, 'site');
  const now = new Date();
  const day = 86_400_000;
  const updatedAt = now.toISOString();
  const date = new Date(+now - day).toISOString().slice(0, 10);
  const eligibleStart = new Date(+now - 2 * day).toISOString().slice(0, 10);
  const legacyFeed = { schemaVersion: 2, datasetKind: 'approved-public', updatedAt, repositories: [{
    label: 'example/project', daily: [{
      date, views: 12, uniqueViews: 7, viewsState: 'available',
      clones: null, uniqueClones: null, clonesState: 'partial'
    }]
  }] };
  const feed = JSON.stringify(legacyFeed);
  const eligibleFeed = JSON.stringify({
    ...legacyFeed, repositories: [{ ...legacyFeed.repositories[0], eligibleStart }]
  });
  const legacyPath = '/RepoPulse/';
  const eligiblePath = '/RepoPulse/eligible/';
  const feeds = new Map([[legacyPath + 'feed.json', feed], [eligiblePath + 'feed.json', eligibleFeed]]);
  let server, browser;
  try {
    await mkdir(input);
    await writeFile(join(input, 'feed.json'), feed);
    await buildLivePages(site, input, createHash('sha256').update(feed).digest('hex'), { verifyPublic: async () => true });
    const html = await readFile(join(site, 'index.html'));
    const analytics = await readFile(join(site, 'traffic-analytics.mjs'));
    server = createServer((request, response) => {
      if (request.url === legacyPath || request.url === eligiblePath) {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } else if (feeds.has(request.url)) {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(feeds.get(request.url));
      } else if ([legacyPath, eligiblePath].some(path => request.url === path + 'traffic-analytics.mjs')) {
        response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(analytics);
      } else response.writeHead(404).end();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await launch();
    const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' });
    const outside = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      outside.push(route.request().url());
      return route.abort();
    });
    const pageErrors = [];
    const openDashboard = async path => {
      const page = await context.newPage();
      page.on('pageerror', error => pageErrors.push(error.message));
      assert.equal((await page.goto(origin + path)).status(), 200);
      await page.locator('#status[data-state="ready"]').waitFor();
      return page;
    };

    const page = await openDashboard(legacyPath);
    await page.locator('#language').selectOption('en');
    await page.locator('#metricMode').selectOption('totals');
    assert.equal(await page.locator('#language').inputValue(), 'en');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.locator('#metricMode').inputValue(), 'totals');
    const repositoryLink = page.getByRole('link', { name: 'example/project' });
    assert.equal(await repositoryLink.getAttribute('href'), 'https://github.com/example/project');
    assert.match(await page.locator('#feedFreshness').textContent(), /Last successful update.*UTC.*48 hours/);
    assert.deepEqual(await page.locator('#rows tr td:not(:first-child)').allTextContents(),
      ['12', 'Partial', '7', 'Partial']);
    const unknownEn = 'Coverage unknown: approved publication start is unavailable.';
    const unknownAr = 'تغطية البيانات غير معروفة: نطاق النشر المؤهل غير متاح.';
    assert.equal(await page.locator('#coverageNote').textContent(), unknownEn);
    assert.match(await page.locator('#cards').textContent(), /Eligible days unknown/);
    await page.getByLabel('Measure').selectOption('uniques');
    assert.equal(await page.locator('#metricMode').inputValue(), 'uniques');
    assert.match(await page.locator('#cards').textContent(), /Unique visitors.*Sum of daily uniques.*7/);
    await page.keyboard.press('Tab');
    await page.locator('#chart .point').first().focus();
    assert.match(await page.locator('#tooltip').textContent(), /Unique visitors: 7.*Unique cloners: Partial/);
    const csv = 'date,views,clones,uniqueViews,uniqueClones,viewsState,clonesState\r\n' +
      date + ',12,,7,,available,partial';
    assert.equal(await downloadText(page, 'csv'), csv);
    assert.deepEqual(JSON.parse(await downloadText(page, 'json')), legacyFeed);
    await page.locator('#language').selectOption('ar');
    await page.setViewportSize({ width: 375, height: 900 });
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.match(await page.locator('#feedFreshness').textContent(), /آخر تحديث ناجح/);
    assert.equal(await page.locator('#coverageNote').textContent(), unknownAr);
    assert.match(await page.locator('#cards').textContent(), /الأيام المؤهلة غير معروفة/);
    await page.close();

    // Use a fresh page for the eligible feed so session history cannot restore the selectors.
    const eligiblePage = await openDashboard(eligiblePath);
    await eligiblePage.setViewportSize({ width: 375, height: 900 });
    await eligiblePage.locator('#metricMode').selectOption('uniques');
    const eligibleCoverage = {
      en: {
        dir: 'ltr',
        rows: ['12', 'Partial', '7', 'Partial'],
        note: 'Measured Unique visitors: 1 of 3 eligible UTC days · measured Unique cloners: 0 of 3.',
        cards: ['Measured days / eligible UTC days: 1 / 3 · Partial', 'Measured days / eligible UTC days: 0 / 3 · Partial'],
      },
      ar: {
        dir: 'rtl',
        rows: ['١٢', 'جزئي', '٧', 'جزئي'],
        note: 'أيام الزوّار الفريدون المقاسة: ١ من أصل ٣ يومًا مؤهلًا بتوقيت UTC · أيام المستنسخون الفريدون المقاسة: ٠ من أصل ٣.',
        cards: ['أيام القياس / الأيام المؤهلة بتوقيت UTC: ١ / ٣ · جزئي', 'أيام القياس / الأيام المؤهلة بتوقيت UTC: ٠ / ٣ · جزئي'],
      },
    };
    for (const [language, expected] of Object.entries(eligibleCoverage)) {
      await eligiblePage.locator('#language').selectOption(language);
      assert.equal(await eligiblePage.locator('#language').inputValue(), language);
      assert.equal(await eligiblePage.locator('#metricMode').inputValue(), 'uniques');
      assert.equal(await eligiblePage.locator('html').getAttribute('lang'), language);
      assert.equal(await eligiblePage.locator('html').getAttribute('dir'), expected.dir);
      assert.deepEqual(await eligiblePage.locator('#rows tr td:not(:first-child)').allTextContents(), expected.rows);
      assert.equal(await eligiblePage.locator('#coverageNote').textContent(), expected.note);
      assert.deepEqual(await eligiblePage.locator('#cards > [data-metric^="unique"] small').allTextContents(), expected.cards);
    }
    assert.equal(await downloadText(eligiblePage, 'csv'), csv);
    assert.deepEqual(JSON.parse(await downloadText(eligiblePage, 'json')), legacyFeed);
    assert.equal(await eligiblePage.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(outside, []);
    t.diagnostic('Production builder tested only with synthetic observations.');
  } finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});
