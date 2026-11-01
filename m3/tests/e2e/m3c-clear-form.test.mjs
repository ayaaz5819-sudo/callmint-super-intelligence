// M3-c regression: stale idea fields must not leak into a new draft, and a restored autosave must be announced.
// Fake provider only, AI checkbox unticked: no network, no cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { createApp, readConfig } from '../../backend/server.mjs';
const require = createRequire(import.meta.url);
const pw = require(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
const ROOT = new URL('../../', import.meta.url).pathname;
const PHONE = { idea: 'A repair booking page for a mobile phone repair shop', audience: 'Local phone owners', features: 'Screen repair\nBattery replacement' };
const DEFAULTS = { idea: 'A booking page for a home cleaning business', kind: 'booking', audience: 'People looking for a trusted cleaner', features: 'Deep cleaning\nRegular weekly cleaning\nMove-out cleaning' };

test('Clear form stops earlier phone-repair text leaking into a home-cleaning draft; restored autosave is announced', async () => {
  const app = createApp(readConfig({ EDITOR_FILE: join(ROOT, 'dist/callmint-builder-m2.html') }));
  const a = await app.listen(0), url = `http://127.0.0.1:${a.port}/`;
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(url); await page.waitForSelector('.editor');
    assert.doesNotMatch(await page.textContent('.status'), /Restored/, 'fresh browser: no restored notice');
    const dlg = 'dialog.sheet';
    const open = async () => { await page.click('button:has-text("Start from idea")'); await page.waitForSelector(`${dlg}[open]`); };
    const editorText = async () => page.$eval('.editor', e => e.innerText);
    // 1. earlier session: a phone-repair draft
    await open();
    await page.fill(`${dlg} [name=idea]`, PHONE.idea); await page.fill(`${dlg} [name=audience]`, PHONE.audience); await page.fill(`${dlg} [name=features]`, PHONE.features);
    await page.click(`${dlg} button[type=submit]`); await page.waitForSelector(`${dlg}[open]`, { state: "detached" });
    assert.match(await editorText(), /phone/i, 'phone draft created');
    // 2. reopen: the old values are still there (this is how the mix happened)
    await open();
    assert.equal(await page.inputValue(`${dlg} [name=audience]`), PHONE.audience, 'old audience kept in the dialog');
    // 3. Clear form resets all four fields to the documented defaults
    await page.click(`${dlg} button:has-text("Clear form")`);
    for (const [k, v] of Object.entries(DEFAULTS)) assert.equal(await page.inputValue(`${dlg} [name=${k}]`), v, k);
    await page.click(`${dlg} button[type=submit]`); await page.waitForSelector(`${dlg}[open]`, { state: "detached" });
    const t = await editorText();
    assert.match(t, /cleaning/i); assert.doesNotMatch(t, /phone/i, 'no phone-repair text in the new draft');
    // 4. reload: the autosaved page comes back, and the editor says so
    await page.waitForTimeout(700); await page.reload(); await page.waitForSelector('.editor');
    assert.match(await page.textContent('.status'), /Restored your last autosaved page from this browser/);
    assert.match(await editorText(), /cleaning/i);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await app.close(); }
});
