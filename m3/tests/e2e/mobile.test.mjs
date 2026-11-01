// Touch tests in Chromium with phone emulation. Real Android Chrome and iOS Safari are checked by hand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pw, serve, openPage } from './helpers.mjs';

let server, browser;
before(async () => { server = await serve(); browser = await pw.chromium.launch(); });
after(async () => { await browser?.close(); await server?.close(); });

const order = page => page.$$eval('[data-puck-component]', es => es.map(e => e.getAttribute('data-puck-component').split('-')[0]));
// Puck's phone tabs (Blocks, Outline, Fields) are not <button> elements, so find them by visible text.
const tab = (page, name) => page.getByText(name, { exact: true }).locator('visible=true').last();
const block = (page, id) => page.locator(`[data-puck-component="${id}"]`);

async function touchDrag(page, src, dst, hold = 400) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const a = await src.boundingBox(), c = await dst.boundingBox();
  const x = a.x + a.width / 2, y = a.y + Math.min(30, a.height / 2);
  const tx = c.x + c.width / 2, ty = c.y + c.height * 0.35, n = 25; // inside the target's top half, clear of the auto-scroll edge
  await touch('touchStart', x, y); await page.waitForTimeout(hold);
  for (let i = 1; i <= n; i++) { await touch('touchMove', x + (tx - x) * i / n, y + (ty - y) * i / n); await page.waitForTimeout(16); }
  await page.waitForTimeout(250);
  await touch('touchMove', tx, ty - 3);
  await touch('touchEnd');
  await page.waitForTimeout(500);
  await cdp.detach();
}
async function noSideScroll(page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(sw <= cw, `no horizontal scroll (${sw} <= ${cw})`);
}
function clean(problems) {
  assert.deepEqual(problems.page, [], 'page errors');
  assert.deepEqual(problems.console, [], 'console errors');
  assert.deepEqual(problems.external, [], 'requests that left this machine');
}

const PHONES = {
  'Pixel 7': () => pw.devices['Pixel 7'],
  'iPhone 13 size (Chromium)': () => ({ ...pw.devices['iPhone 13'], defaultBrowserType: undefined }),
  '390px touch': () => ({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }),
};

for (const [label, device] of Object.entries(PHONES)) {
  test(`${label}: layout fits, tap to select, edit in Fields tab`, async () => {
    const { page, problems, context } = await openPage(browser, server.url, device());
    await page.waitForTimeout(500);
    await noSideScroll(page);
    await block(page, 'Hero-seed-1').tap();
    await tab(page, 'Fields').tap();
    const input = page.locator('input[name="heading"]:visible').first();
    await input.tap();
    await input.fill('Edited on a phone');
    await page.waitForTimeout(300);
    await tab(page, 'Fields').tap(); // close the panel again
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.cm-site h1').innerText(), 'Edited on a phone');
    await noSideScroll(page);
    await page.screenshot({ path: `tests/e2e/artifacts/${label.replace(/\W+/g, '-')}.png` });
    clean(problems);
    await context.close();
  });

  test(`${label}: press-and-hold drag reorders, quick swipe does not`, async () => {
    // Uses two short blocks so both fit above Puck's bottom tab bar on every phone size.
    // Long drags that need auto-scroll are on the manual checklist.
    const { page, problems, context } = await openPage(browser, server.url, device());
    const faq = block(page, 'FAQ-seed-4'), contact = block(page, 'Contact-seed-5');
    const toFaq = () => faq.evaluate(e => { e.scrollIntoView({ block: 'start' }); e.closest('[class*="_PuckCanvas_"]')?.scrollBy(0, -60); });
    await toFaq();
    await page.waitForTimeout(300);
    const vh = page.viewportSize().height, cb = await contact.boundingBox();
    assert.ok(cb.y + 30 < vh - 120, `drag start point is on screen above the tab bar (${Math.round(cb.y + 30)} < ${vh - 120})`);
    await touchDrag(page, contact, faq, 50);
    assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact'], 'quick swipe must not move blocks');
    await toFaq();
    await page.waitForTimeout(300);
    await touchDrag(page, contact, faq, 400);
    assert.deepEqual(await order(page), ['Hero', 'Features', 'BookingForm', 'Contact', 'FAQ']);
    clean(problems);
    await context.close();
  });

  test(`${label}: dialogs fit on screen and export works`, async () => {
    const { page, problems, context } = await openPage(browser, server.url, device());
    await page.getByRole('button', { name: 'Start from idea' }).tap();
    const vw = page.viewportSize().width;
    const box = await page.locator('dialog[open]').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= vw, 'idea dialog inside the screen');
    await page.getByRole('button', { name: 'Cancel' }).tap();
    await page.getByRole('button', { name: 'Export', exact: true }).tap();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-html').tap()]);
    assert.match(dl.suggestedFilename(), /\.html$/);
    clean(problems);
    await context.close();
  });
}

test('Pixel 7: drag a new block in from the Blocks tab by touch', async () => {
  const { page, problems, context } = await openPage(browser, server.url, pw.devices['Pixel 7']);
  await tab(page, 'Blocks').tap();
  await page.waitForTimeout(300);
  const pricing = page.locator('[class*="_DrawerItem-name"]:visible', { hasText: 'Pricing' }).first();
  await touchDrag(page, pricing, page.locator('[data-puck-component]').first(), 400);
  const o = await order(page);
  assert.equal(o.length, 6, `expected 6 blocks, got ${o.join(',')}`);
  assert.ok(o.includes('Pricing'));
  clean(problems);
  await context.close();
});
