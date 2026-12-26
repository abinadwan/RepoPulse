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

const engines = { chromium, firefox, webkit };
const engine = process.env.BROWSER_ENGINE;
assert.ok(Object.hasOwn(engines, engine), 'Set BROWSER_ENGINE to chromium, firefox or webkit');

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
    boxes: ['#filters', '#repo', '#compare', '#start', '#end', '#resetDates', '#csv', '#json', '#chart', '#comparison', 'table'].map(selector => {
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
    server = createServer((request, response) => {
      if (request.method === 'GET' && request.url === '/RepoPulse/') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } else if (request.method === 'GET' && request.url === '/RepoPulse/feed.json') {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(feed);
      } else {
        response.writeHead(404).end();
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;

    browser = await engines[engine].launch();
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
    assert.deepEqual(await page.locator('#cards strong').allTextContents(), ['289', '42']);
    await assertLocale(page, 'en');
    const unknownEn = 'Coverage unknown: approved publication start is unavailable.';
    const unknownAr = 'تغطية البيانات غير معروفة: نطاق النشر المؤهل غير متاح.';
    // The legacy v1 feed has no approved publication boundary: row counts are not eligible-range coverage.
    assert.equal(await page.locator('#coverageNote').textContent(), unknownEn);
    assert.deepEqual(await page.locator('#cards small').allTextContents(), [
      `Measured days / eligible UTC days: ${unknownEn}`, `Measured days / eligible UTC days: ${unknownEn}`
    ]);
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
    assert.deepEqual(await page.locator('#comparison .views .compare-entry p').allTextContents(), [
      `119 · Measured days / eligible UTC days: ${unknownEn}`,
      `49 · Measured days / eligible UTC days: ${unknownEn}`
    ]);
    assert.deepEqual(await page.locator('#comparison .clones .compare-entry p').allTextContents(), [
      `12 · Measured days / eligible UTC days: ${unknownEn}`,
      `11 · Measured days / eligible UTC days: ${unknownEn}`
    ]);

    // Keep a per-document sentinel so a reload cannot satisfy the language assertions.
    await page.evaluate(() => { document.documentElement.dataset.smokeDocument = 'original'; });
    for (const language of ['en', 'ar']) {
      await page.locator('#language').selectOption(language);
      await assertLocale(page, language);
      assert.equal(await page.locator('#coverageNote').textContent(), language === 'en' ? unknownEn : unknownAr);
      assert.equal(await page.locator('#cards small').first().textContent(), language === 'en'
        ? `Measured days / eligible UTC days: ${unknownEn}`
        : `أيام القياس / الأيام المؤهلة بتوقيت UTC: ${unknownAr}`);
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
    server = createServer((request, response) => {
      if (request.url === legacyPath || request.url === eligiblePath) {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } else if (feeds.has(request.url)) {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(feeds.get(request.url));
      } else response.writeHead(404).end();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await engines[engine].launch();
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
    assert.match(await page.locator('#cards').textContent(), /Coverage unknown: approved publication start is unavailable/);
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
    assert.match(await page.locator('#cards').textContent(), /تغطية البيانات غير معروفة/);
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
        cards: ['Measured days / eligible UTC days: 1 / 3', 'Measured days / eligible UTC days: 0 / 3'],
      },
      ar: {
        dir: 'rtl',
        rows: ['١٢', 'جزئي', '٧', 'جزئي'],
        note: 'أيام الزوّار الفريدون المقاسة: ١ من أصل ٣ يومًا مؤهلًا بتوقيت UTC · أيام المستنسخون الفريدون المقاسة: ٠ من أصل ٣.',
        cards: ['أيام القياس / الأيام المؤهلة بتوقيت UTC: ١ / ٣', 'أيام القياس / الأيام المؤهلة بتوقيت UTC: ٠ / ٣'],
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
      assert.deepEqual(await eligiblePage.locator('#cards small').allTextContents(), expected.cards);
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
