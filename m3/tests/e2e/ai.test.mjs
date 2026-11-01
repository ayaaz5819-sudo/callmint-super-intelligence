// M2-a browser tests: the real editor + the real private backend (fake provider) + the preview build.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pw, serve, openPage } from './helpers.mjs';
import { createApp, readConfig } from '../../backend/server.mjs';

let web, browser, backend, backendUrl = null;
const DESKTOP = { viewport: { width: 1366, height: 900 } };
before(async () => {
  browser = await pw.chromium.launch();
  web = await serve('dist', { api: () => backendUrl });
  backend = createApp(readConfig({ ALLOWED_ORIGINS: web.origin, PROVIDER_TIMEOUT_MS: '1000', AI_DAILY_PER_CLIENT: '100' }));
  const a = await backend.listen(0); backendUrl = `http://${a.address}:${a.port}`;
});
after(async () => { await browser?.close(); await web?.close(); await backend?.close(); });

const order = page => page.$$eval('[data-puck-component]', es => es.map(e => e.getAttribute('data-puck-component').split('-')[0]));
const ids = page => page.$$eval('[data-puck-component]', es => es.map(e => e.getAttribute('data-puck-component')));
const status = page => page.locator('p.status').innerText();
function clean(problems, { allowApiError = false } = {}) {
  assert.deepEqual(problems.page, [], 'page errors');
  const consoleErrs = problems.console.filter(m => !(allowApiError && /Failed to load resource|ERR_EMPTY_RESPONSE|net::/.test(m)));
  assert.deepEqual(consoleErrs, [], 'console errors');
  assert.deepEqual(problems.external, [], 'requests that left this machine');
}
async function aiDraft(page, scenario, { useAi = true } = {}) {
  await page.getByRole('button', { name: 'Start from idea' }).click();
  await page.locator('dialog input[name="useAi"]').setChecked(useAi); // the dialog remembers the last choice until reload
  if (useAi) await page.locator('dialog select[name="scenario"]').selectOption(scenario);
  await page.getByRole('button', { name: /Create draft|Writing/ }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10000 });
  await page.waitForTimeout(300);
}

test('AI switch is OFF by default and the template path is unchanged', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  await page.getByRole('button', { name: 'Start from idea' }).click();
  assert.equal(await page.locator('dialog input[name="useAi"]').isChecked(), false);
  assert.equal(await page.locator('dialog select[name="scenario"]').count(), 0);
  await page.locator('dialog input[name="useAi"]').check();
  assert.match(await page.locator('dialog .ai-box').innerText(), /fake provider[\s\S]*No real AI/);
  await page.locator('dialog input[name="useAi"]').uncheck();
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.waitForTimeout(300);
  assert.match(await status(page), /Draft created from your idea/);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  clean(problems);
  await context.close();
});

test('valid fake AI draft loads into the editor; edit, autosave and HTML export still work', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  await aiDraft(page, 'valid');
  assert.match(await status(page), /fake provider \(test only, no real AI\)/);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact']);
  assert.ok((await ids(page)).every(id => /-ai-\d+$/.test(id)));
  await page.locator('[data-puck-component="Hero-ai-1"]').click();
  await page.locator('input[name="heading"]:visible').first().fill('Edited after AI');
  await page.waitForTimeout(900);
  await page.reload(); await page.locator('.cm-site h1').waitFor();
  assert.equal(await page.locator('.cm-site h1').innerText(), 'Edited after AI', 'autosave kept the AI draft + edit');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-html').click()]);
  const html = await readFile(await dl.path(), 'utf8');
  assert.doesNotMatch(html, /<script/i); assert.match(html, /Edited after AI/); assert.match(html, /Ask for a quote/);
  clean(problems);
  await context.close();
});

for (const s of ['malformed', 'oversized', 'html', 'badtype', 'badlink', 'toomany', 'unknownblock']) {
  test(`bad AI answer "${s}" is rejected and the template draft is loaded instead`, async () => {
    const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
    await aiDraft(page, s);
    assert.match(await status(page), /AI draft not used: the AI answer did not pass our safety checks\. Loaded the template draft instead\./);
    assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
    assert.equal(await page.locator('.cm-site img').count(), 0, 'no injected markup reached the page');
    clean(problems, { allowApiError: true });
    await context.close();
  });
}

test('provider error and backend timeout fall back to the template', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  await aiDraft(page, 'error');
  assert.match(await status(page), /AI draft not used: the AI service failed/);
  const t0 = Date.now();
  await aiDraft(page, 'slow');
  assert.match(await status(page), /AI draft not used: the AI service took too long/);
  assert.ok(Date.now() - t0 < 8000);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  clean(problems, { allowApiError: true });
  await context.close();
});

test('backend switched off or unreachable: template fallback with a clear message', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  const saved = backendUrl; backendUrl = null;
  try {
    await aiDraft(page, 'valid');
    assert.match(await status(page), /AI draft not used: the AI service could not be reached\. Loaded the template draft instead\./);
    assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  } finally { backendUrl = saved; }
  clean(problems, { allowApiError: true });
  await context.close();
});

test('while writing, buttons are disabled so a draft cannot be requested twice', async () => {
  const { page, context } = await openPage(browser, web.url, DESKTOP);
  await page.getByRole('button', { name: 'Start from idea' }).click();
  await page.locator('dialog input[name="useAi"]').check();
  await page.locator('dialog select[name="scenario"]').selectOption('slow');
  await page.getByRole('button', { name: 'Create draft' }).click();
  const busy = page.getByRole('button', { name: 'Writing…' });
  await busy.waitFor();
  assert.equal(await busy.isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Cancel' }).isDisabled(), true);
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10000 });
  await context.close();
});

test('JSON export/import still round-trips an AI draft', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  await aiDraft(page, 'valid');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-json').click()]);
  const text = await readFile(await dl.path(), 'utf8');
  await page.getByRole('button', { name: 'Close' }).click();
  await aiDraft(page, 'valid', { useAi: false });
  assert.equal((await order(page)).includes('Pricing'), false);
  await page.getByTestId('import-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await page.waitForTimeout(400);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact']);
  clean(problems);
  await context.close();
});

test('preview build (fake provider inside the page): valid, rejected and phone layout', async () => {
  const pv = await serve('dist-preview', { file: 'callmint-builder-m2-preview.html' });
  try {
    const { page, problems, context } = await openPage(browser, pv.url, pw.devices['Pixel 7']);
    await page.getByRole('button', { name: 'Start from idea' }).tap();
    await page.locator('dialog input[name="useAi"]').tap();
    assert.match(await page.locator('dialog .ai-box').innerText(), /nothing leaves this page/);
    const box = await page.locator('dialog[open]').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width, 'dialog fits the phone');
    await page.getByRole('button', { name: 'Create draft' }).tap();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForTimeout(300);
    assert.deepEqual(await order(page), ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact']);
    await aiDraft(page, 'html');
    assert.match(await status(page), /did not pass our safety checks/);
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(sw <= cw);
    await page.screenshot({ path: 'tests/e2e/artifacts/m2-preview-pixel7.png' });
    clean(problems);
    await context.close();
  } finally { await pv.close(); }
});
