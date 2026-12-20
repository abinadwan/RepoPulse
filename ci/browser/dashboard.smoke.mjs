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
  const updatedAt = now.toISOString(), date = new Date(+now - 86_400_000).toISOString().slice(0, 10);
  const eligibleStart = new Date(Date.parse(date + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
  const eligibleDays = Math.round((Date.parse(updatedAt.slice(0, 10) + 'T00:00:00Z') -
    Date.parse(eligibleStart + 'T00:00:00Z')) / 86_400_000) + 1;
  const feed = JSON.stringify({ schemaVersion: 2, datasetKind: 'approved-public', updatedAt, repositories: [{
    label: 'example/project', daily: [{
      date, views: 12, uniqueViews: 7, viewsState: 'available',
      clones: null, uniqueClones: null, clonesState: 'partial'
    }]
  }] });
  let servedFeed = feed;
  let server, browser;
  try {
    await mkdir(input);
    await writeFile(join(input, 'feed.json'), feed);
    await buildLivePages(site, input, createHash('sha256').update(feed).digest('hex'), { verifyPublic: async () => true });
    const html = await readFile(join(site, 'index.html'));
    server = createServer((request, response) => {
      if (request.url === '/RepoPulse/') response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      else if (request.url === '/RepoPulse/feed.json') response.writeHead(200, { 'Content-Type': 'application/json' }).end(servedFeed);
      else response.writeHead(404).end();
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
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(origin + '/RepoPulse/');
    await page.getByRole('link', { name: 'example/project' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'example/project' }).getAttribute('href'), 'https://github.com/example/project');
    assert.match(await page.locator('#feedFreshness').textContent(), /Last successful update.*UTC.*48 hours/);
    assert.match(await page.locator('#rows').textContent(), /12.*Partial.*7.*Partial/);
    const unknownEn = 'Coverage unknown: approved publication start is unavailable.';
    const unknownAr = 'تغطية البيانات غير معروفة: نطاق النشر المؤهل غير متاح.';
    assert.equal(await page.locator('#coverageNote').textContent(), unknownEn);
    assert.match(await page.locator('#cards').textContent(), /Coverage unknown: approved publication start is unavailable/);
    await page.getByLabel('Measure').selectOption('uniques');
    assert.match(await page.locator('#cards').textContent(), /Unique visitors.*Sum of daily uniques.*7/);
    await page.keyboard.press('Tab');
    await page.locator('#chart .point').first().focus();
    assert.match(await page.locator('#tooltip').textContent(), /Unique visitors: 7.*Unique cloners: Partial/);
    const data = await downloadText(page, 'csv');
    assert.match(data, /uniqueViews,uniqueClones,viewsState,clonesState/);
    assert.match(data, /,12,,7,,available,partial$/);
    await page.evaluate(() => {
      window.__smokeLocaleEvents = [];
      document.getElementById('language').addEventListener('change', () =>
        window.__smokeLocaleEvents.push(document.getElementById('language').value));
    });
    const localeState = async (stage) => ({ stage, ...(await page.evaluate(() => {
      const language = document.getElementById('language');
      const note = document.getElementById('coverageNote').textContent;
      return {
        selectedLanguage: language.value,
        storedLanguage: localStorage.getItem('language'),
        documentLanguage: document.documentElement.lang,
        direction: document.documentElement.dir,
        coverageNote: note,
        englishReady: document.documentElement.lang === 'en' && note.startsWith('Measured Views:'),
        rowCells: [...document.querySelectorAll('#rows tr td:not(:first-child)')].map(cell => cell.textContent),
        events: window.__smokeLocaleEvents ?? [],
      };
    })) });
    await page.locator('#language').selectOption('ar');
    await page.setViewportSize({ width: 375, height: 900 });
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.match(await page.locator('#feedFreshness').textContent(), /آخر تحديث ناجح/);
    assert.equal(await page.locator('#coverageNote').textContent(), unknownAr);
    assert.match(await page.locator('#cards').textContent(), /تغطية البيانات غير معروفة/);
    t.diagnostic(JSON.stringify(await localeState('before reload')));
    // A valid, synthetic eligible boundary changes only coverage, not rows or exports.
    const approvedFeed = JSON.parse(feed);
    approvedFeed.repositories[0].eligibleStart = eligibleStart;
    servedFeed = JSON.stringify(approvedFeed);
    await page.reload();
    t.diagnostic(JSON.stringify(await localeState('after reload')));
    await page.getByRole('link', { name: 'example/project' }).waitFor();
    t.diagnostic(JSON.stringify(await localeState('after initialization, before selecting English')));
    // Browser form restoration can retain Arabic across reload; establish English before English assertions.
    await page.locator('#language').selectOption('en');
    t.diagnostic(JSON.stringify(await localeState('after selecting English')));
    try {
      await page.waitForFunction(() => document.documentElement.lang === 'en' &&
        document.getElementById('coverageNote').textContent.startsWith('Measured Views:'), null, { timeout: 3000 });
    } catch (error) {
      t.diagnostic(JSON.stringify(await localeState('readiness failure')));
      t.diagnostic(JSON.stringify({ pageErrors }));
      throw error;
    }
    assert.deepEqual(await page.locator('#rows tr td:not(:first-child)').allTextContents(),
      ['12', 'Partial', '7', 'Partial']);
    assert.match(await downloadText(page, 'csv'), /,12,,7,,available,partial$/);
    assert.equal(await page.locator('#coverageNote').textContent(),
      `Measured Views: 1 of ${eligibleDays} eligible UTC days · measured Clones: 0 of ${eligibleDays}.`);
    assert.deepEqual(await page.locator('#cards small').allTextContents(), [
      `Measured days / eligible UTC days: 1 / ${eligibleDays}`, `Measured days / eligible UTC days: 0 / ${eligibleDays}`
    ]);
    await page.locator('#language').selectOption('ar');
    await page.waitForFunction(() => document.documentElement.lang === 'ar' &&
      document.getElementById('coverageNote').textContent.startsWith('أيام المشاهدات المقاسة:'));
    assert.deepEqual(await page.locator('#rows tr td:not(:first-child)').allTextContents(),
      ['١٢', 'جزئي', '٧', 'جزئي']);
    const arabicDays = new Intl.NumberFormat('ar', { numberingSystem: 'arab' }).format(eligibleDays);
    assert.equal(await page.locator('#coverageNote').textContent(),
      `أيام المشاهدات المقاسة: ١ من أصل ${arabicDays} يومًا مؤهلًا بتوقيت UTC · أيام عمليات الاستنساخ المقاسة: ٠ من أصل ${arabicDays}.`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(outside, []);
    t.diagnostic('Production builder tested only with synthetic observations.');
  } finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});
