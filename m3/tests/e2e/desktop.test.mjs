import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pw, serve, openPage } from './helpers.mjs';

let server, browser;
before(async () => { server = await serve(); browser = await pw.chromium.launch(); });
after(async () => { await browser?.close(); await server?.close(); });

const DESKTOP = { viewport: { width: 1366, height: 900 } };
const order = page => page.$$eval('[data-puck-component]', es => es.map(e => e.getAttribute('data-puck-component').split('-')[0]));
const block = (page, id) => page.locator(`[data-puck-component="${id}"]`);
// Waits (max 5 s) until the canvas shows exactly this block order; the assertion after it still checks it strictly.
const waitForOrder = (page, want) => page.waitForFunction(w => JSON.stringify([...document.querySelectorAll('[data-puck-component]')].map(e => e.getAttribute('data-puck-component').split('-')[0])) === JSON.stringify(w), want, { timeout: 5000 }).catch(() => {});
const field = (page, name) => page.locator(`input[name="${name}"]:visible, textarea[name="${name}"]:visible`).first();

async function mouseDrag(page, src, dst) {
  await dst.scrollIntoViewIfNeeded();
  const a = await src.boundingBox(), c = await dst.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, a.y + 40, { steps: 5 });
  await page.mouse.move(c.x + c.width / 2, c.y + 10, { steps: 25 });
  await page.waitForTimeout(200);
  await page.mouse.move(c.x + c.width / 2, c.y + 5, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}
async function download(page, testId) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
  const text = await readFile(await dl.path(), 'utf8');
  await page.getByRole('button', { name: 'Close' }).click();
  return { name: dl.suggestedFilename(), text };
}
function clean(problems) {
  assert.deepEqual(problems.page, [], 'page errors');
  assert.deepEqual(problems.console, [], 'console errors');
  assert.deepEqual(problems.external, [], 'requests that left this machine');
}

test('loads the seeded draft with no errors and no external requests', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  assert.match(await page.locator('.cm-site h1').innerText(), /home cleaning business/);
  await page.waitForTimeout(500);
  clean(problems);
  await context.close();
});

test('edit a block field: canvas updates', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  await block(page, 'Hero-seed-1').click();
  await field(page, 'heading').fill('Sparkle Home Cleaning');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.cm-site h1').innerText(), 'Sparkle Home Cleaning');
  clean(problems);
  await context.close();
});

test('drag to reorder, drag a new block in from the sidebar', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  await mouseDrag(page, block(page, 'Features-seed-2'), block(page, 'Hero-seed-1'));
  assert.deepEqual(await order(page), ['Features', 'Hero', 'BookingForm', 'FAQ', 'Contact']);
  const pricing = page.locator('[class*="_DrawerItem-name"]', { hasText: 'Pricing' }).first();
  await mouseDrag(page, pricing, page.locator('[data-puck-component]').first());
  const o = await order(page);
  assert.equal(o.length, 6);
  assert.ok(o.includes('Pricing'), 'Pricing inserted');
  clean(problems);
  await context.close();
});

test('delete a block, then undo brings it back', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  await block(page, 'FAQ-seed-4').click();
  // The selected block's own canvas toolbar. NOT the sidebar's per-question "Delete" buttons, which also match
  // button[title="Delete"] and made this test flaky (it sometimes deleted a FAQ question instead of the block).
  const blockDelete = page.locator('[class*="DraggableComponent-actions"] button[title="Delete"]:visible');
  await assert.doesNotReject(blockDelete.waitFor({ timeout: 5000 }));
  assert.equal(await blockDelete.count(), 1, 'exactly one block toolbar Delete button');
  await blockDelete.click();
  await waitForOrder(page, ['Hero', 'Features', 'BookingForm', 'Contact']); // wait for the editor, instead of a fixed 300 ms
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'Contact']);
  await page.getByRole('button', { name: 'undo' }).click();
  await waitForOrder(page, ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  clean(problems);
  await context.close();
});

test('autosave: edits survive a page reload', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  await block(page, 'Hero-seed-1').click();
  await field(page, 'heading').fill('Saved heading 42');
  await page.waitForTimeout(900);
  await page.reload();
  await page.locator('.cm-site h1').waitFor();
  assert.equal(await page.locator('.cm-site h1').innerText(), 'Saved heading 42');
  clean(problems);
  await context.close();
});

test('HTML export: one file, no scripts, renders with JavaScript off, no sideways scroll at 390px', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  await block(page, 'Hero-seed-1').click();
  await field(page, 'heading').fill('Export <check> & test');
  await page.waitForTimeout(300);
  const { name, text } = await download(page, 'export-html');
  assert.equal(name, 'a-booking-page-for-a-home-cleaning-business.html');
  assert.doesNotMatch(text, /<script/i, 'no script tags');
  assert.doesNotMatch(text, /data-puck/i, 'no editor attributes');
  assert.doesNotMatch(text, /(src|href)="https?:\/\//i, 'no external resources');
  assert.match(text, /Export &lt;check&gt; &amp; test/, 'text escaped');
  assert.match(text, /<details>/);
  assert.match(text, /action="mailto:hello@example.com"/);

  const off = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const p2 = await off.newPage();
  const external = [];
  p2.on('request', r => { if (!/^(data:|about:)/.test(r.url())) external.push(r.url()); });
  await p2.setContent(text);
  assert.equal(await p2.locator('h1').innerText(), 'Export <check> & test');
  assert.equal(await p2.locator('.cm-booking form').count(), 1);
  const { sw, cw } = await p2.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(sw <= cw, `no horizontal scroll (${sw} <= ${cw})`);
  assert.deepEqual(external, []);
  await p2.screenshot({ path: 'tests/e2e/artifacts/export-390.png', fullPage: true });
  await off.close();
  clean(problems);
  await context.close();
});

test('JSON export then import restores the exact page', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  await block(page, 'Hero-seed-1').click();
  await field(page, 'heading').fill('Round trip page');
  await page.waitForTimeout(300);
  const { name, text } = await download(page, 'export-json');
  assert.match(name, /\.json$/);
  const exported = JSON.parse(text);
  assert.equal(exported.format, 'callmint-builder');

  // Replace the page with a different draft, then import the saved JSON.
  await page.getByRole('button', { name: 'Start from idea' }).click();
  await page.locator('dialog select[name="kind"]').selectOption('landing');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.waitForTimeout(300);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'FAQ', 'Contact']);

  await page.getByTestId('import-input').setInputFiles({ name: name, mimeType: 'application/json', buffer: Buffer.from(text) });
  await page.waitForTimeout(500);
  assert.match(await page.locator('p.status').innerText(), /Imported/);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  assert.equal(await page.locator('.cm-site h1').innerText(), 'Round trip page');

  const again = JSON.parse((await download(page, 'export-json')).text);
  assert.deepEqual(again.data.content, exported.data.content, 'content identical after round trip');
  assert.deepEqual(again.data.root, exported.data.root, 'root identical after round trip');
  clean(problems);
  await context.close();
});

test('import rejects a bad file and keeps the current page', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  const bad = JSON.stringify({ content: [{ type: 'Script', props: { id: 'x' } }] });
  await page.getByTestId('import-input').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(bad) });
  await page.waitForTimeout(300);
  assert.match(await page.locator('p.status').innerText(), /Import failed: .*unknown type/);
  assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  clean(problems);
  await context.close();
});

test('start from idea: calculator kind shows an honest note', async () => {
  const { page, problems, context } = await openPage(browser, server.url, DESKTOP);
  await page.getByRole('button', { name: 'Start from idea' }).click();
  await page.locator('dialog textarea[name="idea"]').fill('A loan repayment calculator');
  await page.locator('dialog select[name="kind"]').selectOption('calculator');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.cm-site h1').innerText(), 'A loan repayment calculator');
  assert.match(await page.locator('p.status').innerText(), /planned for a later milestone/);
  await page.screenshot({ path: 'tests/e2e/artifacts/desktop.png' });
  clean(problems);
  await context.close();
});
