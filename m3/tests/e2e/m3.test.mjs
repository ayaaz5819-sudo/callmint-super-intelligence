// M3-a browser tests: idea -> reviewed, editable plan -> page. Fake provider only (real backend, no network).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pw, serve, openPage } from './helpers.mjs';
import { createApp, readConfig } from '../../backend/server.mjs';

let web, browser, backend, backendUrl = null;
before(async () => {
  browser = await pw.chromium.launch();
  web = await serve('dist', { api: () => backendUrl });
  backend = createApp(readConfig({ ALLOWED_ORIGINS: web.origin, PROVIDER_TIMEOUT_MS: '1000', AI_DAILY_PER_CLIENT: '100' }));
  const a = await backend.listen(0); backendUrl = `http://${a.address}:${a.port}`;
});
after(async () => { await browser?.close(); await web?.close(); await backend?.close(); });

const DESKTOP = { viewport: { width: 1366, height: 900 } };
const order = page => page.$$eval('[data-puck-component]', es => es.map(e => e.getAttribute('data-puck-component').split('-')[0]));
const planBlocks = page => page.$$eval('[data-testid="plan-review"] .plan-blocks li', ls => ls.map(l => l.dataset.block));
const status = page => page.locator('p.status').innerText();
const clean = (p, allow502 = false) => {
  assert.deepEqual(p.page, []);
  assert.deepEqual(p.console.filter(m => !(allow502 && /status of 50[24]/.test(m))), []);
  assert.deepEqual(p.external, []);
};
async function toPlan(page, scenario = 'valid', act = 'click') {
  await page.getByRole('button', { name: 'Start from idea' })[act]();
  await page.locator('dialog input[name="useAi"]').setChecked(true);
  await page.locator('dialog select[name="scenario"]').selectOption(scenario);
  await page.getByRole('button', { name: 'Create plan' })[act]();
  await page.getByTestId('plan-review').waitFor({ timeout: 10000 });
}
async function build(page, act = 'click') {
  await page.getByRole('button', { name: 'Build page from plan' })[act]();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10000 });
  await page.waitForTimeout(300);
}

test('desktop: AI plan -> edit name, feature, sections and order -> page follows the edited plan exactly', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  await toPlan(page);
  assert.match(await page.getByTestId('plan-review').innerText(), /Suggested by the fake provider \(test only, no real AI\)/);
  assert.deepEqual(await planBlocks(page), ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact']);
  await page.locator('input[name="planName"]').fill('Sparkle Cleaning Co');
  await page.getByRole('button', { name: 'Remove feature 1' }).click();
  await page.getByRole('button', { name: 'Remove FAQ' }).click();
  await page.getByRole('button', { name: 'Move Contact up' }).click();
  assert.deepEqual(await planBlocks(page), ['Hero', 'Features', 'Pricing', 'Contact', 'BookingForm']);
  await build(page);
  assert.match(await status(page), /from your plan \(test only, no real AI\)/);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'Pricing', 'Contact', 'BookingForm']);
  assert.equal(await page.locator('.cm-site h1').innerText(), 'Sparkle Cleaning Co');
  assert.equal(await page.locator('.cm-site .cm-feature h3').count(), 2, 'one feature removed (3 -> 2)');
  // editor, autosave and export unchanged
  await page.reload(); await page.locator('.cm-site h1').waitFor();
  assert.equal(await page.locator('.cm-site h1').innerText(), 'Sparkle Cleaning Co');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-html').click()]);
  assert.doesNotMatch(await readFile(await dl.path(), 'utf8'), /<script/i);
  clean(problems);
  await context.close();
});

test('fallbacks: bad AI plan -> editable template plan; bad AI page -> page built from the plan with templates', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  await toPlan(page, 'html');
  assert.match(await page.getByTestId('plan-review').innerText(), /AI plan not used: the AI answer did not pass our safety checks\. This is a template plan\./);
  assert.deepEqual(await planBlocks(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  await page.getByRole('button', { name: 'Remove FAQ' }).click();
  await build(page); // page step uses the same "html" scenario -> rejected -> template page from plan
  assert.match(await status(page), /AI page not used: the AI answer did not pass our safety checks\. Built the page from your plan with templates instead\./);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'Contact']);
  assert.equal(await page.locator('.cm-site img').count(), 0);
  clean(problems, true);
  await context.close();
});

test('invalid edits are blocked in the review screen; Back returns to the idea form', async () => {
  const { page, context } = await openPage(browser, web.url, DESKTOP);
  await toPlan(page);
  await page.locator('input[name="planName"]').fill('<b>Bold</b>');
  await page.getByRole('button', { name: 'Build page from plan' }).click();
  assert.match(await page.locator('[data-testid="plan-review"] .err').innerText(), /Name contains HTML/);
  assert.equal(await page.locator('dialog[open]').count(), 1, 'still reviewing');
  await page.getByRole('button', { name: 'Back' }).click();
  assert.equal(await page.locator('dialog textarea[name="idea"]').count(), 1);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact'], 'page unchanged');
  await context.close();
});

test('direct "Create draft" with AI still works as in M2 (no plan step)', async () => {
  const { page, problems, context } = await openPage(browser, web.url, DESKTOP);
  await page.getByRole('button', { name: 'Start from idea' }).click();
  await page.locator('dialog input[name="useAi"]').setChecked(true);
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(300);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact']);
  clean(problems);
  await context.close();
});

test('phone (Pixel 7): full plan flow by touch, review screen fits the phone', async () => {
  const { page, problems, context } = await openPage(browser, web.url, pw.devices['Pixel 7']);
  await toPlan(page, 'valid', 'tap');
  const vw = page.viewportSize().width, box = await page.locator('dialog[open]').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= vw, 'dialog inside the screen');
  const dw = await page.locator('dialog[open]').evaluate(d => ({ sw: d.scrollWidth, cw: d.clientWidth }));
  assert.ok(dw.sw <= dw.cw, 'no sideways scroll inside the review screen');
  await page.getByRole('button', { name: 'Remove Pricing' }).tap();
  await page.getByRole('button', { name: 'Move Contact up' }).tap();
  await page.screenshot({ path: 'tests/e2e/artifacts/m3-review-pixel7.png' });
  await build(page, 'tap');
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'Contact', 'FAQ']);
  clean(problems);
  await context.close();
});

test('preview build (fake provider inside the page): plan -> review -> page', async () => {
  const pv = await serve('dist-preview', { file: 'callmint-builder-m2-preview.html' });
  try {
    const { page, problems, context } = await openPage(browser, pv.url, DESKTOP);
    await toPlan(page);
    await page.getByRole('button', { name: 'Remove Pricing' }).click();
    await build(page);
    assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
    clean(problems);
    await context.close();
  } finally { await pv.close(); }
});
