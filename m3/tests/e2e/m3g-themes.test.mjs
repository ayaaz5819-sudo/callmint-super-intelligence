// M3-g: page themes in the built editor. No AI, no network: the backend only serves the editor page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { createApp, readConfig } from '../../backend/server.mjs';
import { seedFromIdea, DEFAULT_INPUT } from '../../src/seed.js';
import { save, pushHistory } from '../../src/storage.js';
const require = createRequire(import.meta.url);
const pw = require(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
const ROOT = new URL('../../', import.meta.url).pathname;
const withTheme = (theme, idea = 'A booking page for a home cleaning business') => { const d = seedFromIdea({ ...DEFAULT_INPUT, idea }).data; if (theme === undefined) delete d.root.props.theme; else d.root.props.theme = theme; return d; };
const capture = fn => { const m = new Map(); fn({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }); return Object.fromEntries(m); };

test('four themes render and export identically; unknown values fall back to Midnight; autosave and Versions keep the theme', async () => {
  const app = createApp(readConfig({ EDITOR_FILE: join(ROOT, 'dist/callmint-builder-m2.html') })); const a = await app.listen(0), url = `http://127.0.0.1:${a.port}/`;
  const browser = await pw.chromium.launch();
  try {
    // the helper sets the saved project only when nothing is saved yet, so a reload keeps what the editor itself saved
    const open = async (store) => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } }); const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, store); await page.goto(url); await page.waitForSelector('.editor .cm-site'); return { ctx, page, errors }; };
    const canvasTheme = page => page.getAttribute('.editor .cm-site', 'data-theme');
    const exportedTheme = async page => { await page.click('button:has-text("Export")'); await page.click('button:has-text("Show HTML")');
      const html = await page.$eval('dialog.sheet[open]', d => { const t = d.querySelector('textarea'); return (t && t.value) || d.innerText; }); await page.keyboard.press('Escape'); return (html.match(/class="cm-site" data-theme="([^"]*)"/) || [])[1]; };
    // 1. every allowed value, and unknown values -> same theme on canvas and in exported HTML
    const cases = [['midnight', 'midnight'], ['light', 'light'], ['ocean', 'ocean'], ['sunset', 'sunset'], ['LIGHT', 'midnight'], ['ocean ', 'midnight'], ['<img src=x onerror=1>', 'midnight'], ['', 'midnight'], [undefined, 'midnight']];
    for (const [stored, want] of cases) {
      const { ctx, page, errors } = await open(capture(s => save(withTheme(stored), s)));
      assert.equal(await canvasTheme(page), want, `canvas, stored ${JSON.stringify(stored)}`); assert.equal(await exportedTheme(page), want, `export, stored ${JSON.stringify(stored)}`);
      assert.deepEqual(errors, [], JSON.stringify(stored)); await ctx.close();
    }
    // 2. the Page style selector offers all four, and choosing one changes the canvas, is autosaved, and is exported
    const { ctx, page } = await open(capture(s => save(withTheme('midnight'), s)));
    // Puck renders each option as <option value='{"value":"sunset"}' label="Sunset">, so match the value and read the label attribute
    const sel = page.locator('select:visible', { has: page.locator('option[value*="sunset"]') }).first();
    const labels = await sel.locator('option').evaluateAll(os => os.map(o => o.label)); assert.deepEqual(labels, ['Midnight', 'Light', 'Ocean', 'Sunset'], 'selector offers all four, in order; got ' + JSON.stringify(labels));
    await sel.selectOption({ label: 'Sunset' }); await page.waitForTimeout(800);
    assert.equal(await canvasTheme(page), 'sunset', 'canvas after choosing Sunset'); assert.equal(await exportedTheme(page), 'sunset', 'export after choosing Sunset');
    assert.match(await page.evaluate(() => localStorage.getItem('callmint-builder-m1:project')), /"theme":"sunset"/, 'autosave holds the chosen theme');
    const ink = await page.$eval('.editor .cm-site', e => getComputedStyle(e).backgroundColor); assert.equal(ink, 'rgb(255, 247, 240)', 'Sunset page background is applied');
    await page.reload(); await page.waitForSelector('.editor .cm-site'); assert.equal(await canvasTheme(page), 'sunset', 'the chosen theme survives a reload'); await ctx.close();
    // 3. a theme kept in Versions comes back with the page
    const store = capture(s => { save(withTheme('midnight', 'A booking page for a home cleaning business'), s); pushHistory(withTheme('ocean', 'A repair booking page for a phone repair shop'), s); });
    const h = await open(store); await h.page.click('button:has-text("Versions")'); await h.page.waitForSelector('[data-testid=versions][open]');
    await h.page.click('[data-testid=versions] li:first-child button:has-text("Open")'); await h.page.waitForSelector('[data-testid=versions][open]', { state: 'detached' });
    assert.equal(await canvasTheme(h.page), 'ocean', 'Versions restores the Ocean page and its theme'); await h.ctx.close();
  } finally { await browser.close(); await app.close(); }
});
