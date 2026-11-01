// M3-e: a new draft never destroys the previous page; it can be reopened from Versions, and Versions survive a reload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { createApp, readConfig } from '../../backend/server.mjs';
const require = createRequire(import.meta.url);
const pw = require(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
const ROOT = new URL('../../', import.meta.url).pathname;
test('idea -> draft -> new draft keeps the old one in Versions -> reopen it -> both survive a reload -> export still works', async () => {
  const app = createApp(readConfig({ EDITOR_FILE: join(ROOT, 'dist/callmint-builder-m2.html') })); const a = await app.listen(0);
  const browser = await pw.chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true })).newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${a.port}/`); await page.waitForSelector('.editor');
    const dlg = 'dialog.sheet', text = () => page.$eval('.editor', e => e.innerText);
    const draft = async (idea, audience) => { await page.click('button:has-text("Start from idea")'); await page.waitForSelector(`${dlg}[open]`);
      await page.fill(`${dlg} [name=idea]`, idea); await page.fill(`${dlg} [name=audience]`, audience); await page.click(`${dlg} button[type=submit]`); await page.waitForSelector(`${dlg}[open]`, { state: 'detached' }); };
    await draft('A repair booking page for a mobile phone repair shop', 'Local phone owners'); assert.match(await text(), /phone/i);
    await draft('A booking page for a home cleaning business', 'People looking for a trusted cleaner'); assert.doesNotMatch(await text(), /phone/i);
    await page.click('button:has-text("Versions")'); await page.waitForSelector('[data-testid=versions][open]');
    assert.equal(await page.locator('[data-testid=versions] li').count(), 2, 'the default page and the phone page are both kept');
    await page.click('[data-testid=versions] li:first-child button:has-text("Open")'); await page.waitForSelector('[data-testid=versions][open]', { state: 'detached' });
    assert.match(await text(), /phone/i, 'the earlier phone page is back'); assert.match(await page.textContent('.status'), /Opened an earlier version/);
    await page.waitForTimeout(700); await page.reload(); await page.waitForSelector('.editor');
    assert.match(await text(), /phone/i, 'reopened page was autosaved');
    await page.click('button:has-text("Versions")'); await page.waitForSelector('[data-testid=versions][open]');
    assert.match(await page.textContent('[data-testid=versions]'), /cleaning/i, 'the cleaning page was kept when the phone page was reopened, and survived the reload');
    await page.click('[data-testid=versions] button:has-text("Close")'); await page.click('button:has-text("Export")'); await page.click('button:has-text("Show HTML")');
    assert.match(await page.$eval('dialog.sheet[open]', d => { const t = d.querySelector('textarea'); return (t && t.value) || d.innerText; }), /<!doctype html>/i, 'standalone HTML export still works');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await app.close(); }
});
