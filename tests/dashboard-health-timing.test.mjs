import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dashboard = new URL('../dashboard/index.html', import.meta.url);

test('operational indicators distinguish observation and historical rate provenance in both languages', async () => {
  const html = await readFile(dashboard, 'utf8');
  for (const field of ['statusObservedAt', 'rateWindow', 'lastVerified', 'lastSuccessfulCollectionAt', 'lastSuccessfulDeploymentAt'])
    assert.match(html, new RegExp(`health\\.${field}`));
  assert.match(html, /rateWindow\.calculatedAt/);
  assert.match(html, /Latest operation observed at/);
  assert.match(html, /آخر رصد تشغيلي/);
  assert.match(html, /Success rates for/);
  assert.match(html, /فترة معدلات النجاح/);
  assert.match(html, /No verified rate/);
  assert.match(html, /لا يوجد معدل موثّق/);
  assert.match(html, /Previously verified completed operation/);
  assert.match(html, /عملية سابقة مكتملة ومتحقق منها/);
  assert.match(html, /dir = 'ltr'/);
  assert.match(html, /timeZone: 'UTC'/);
});
