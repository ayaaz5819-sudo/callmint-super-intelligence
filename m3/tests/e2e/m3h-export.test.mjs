// M3-h: the exported HTML works as a standalone file: anchors, mailto/tel, escaping, no scripts, mobile layout. No AI, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, readConfig } from '../../backend/server.mjs';
import { seedFromPlan } from '../../src/seed.js';
import { save } from '../../src/storage.js';
const require = createRequire(import.meta.url);
const pw = require(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
const ROOT = new URL('../../', import.meta.url).pathname;
test('standalone export: every section has its anchor, links work, user text is escaped, no scripts, fits a phone', async () => {
  const data = seedFromPlan({ name: 'Tutor booking', audience: 'Parents', problem: 'Hard to book', features: ['Booking'], blocks: ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact'] });
  const hero = data.content.find(b => b.type === 'Hero'), contact = data.content.find(b => b.type === 'Contact');
  hero.props.heading = 'Tutors <img src=x onerror=alert(1)>'; hero.props.buttonLink = '#pricing';
  Object.assign(contact.props, { email: 'hello@example.com', phone: '+1 555 0100' });
  const m = new Map(); save(data, { getItem: () => null, setItem: (k, v) => m.set(k, v) });
  const app = createApp(readConfig({ EDITOR_FILE: join(ROOT, 'dist/callmint-builder-m2.html') })); const a = await app.listen(0);
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } }); const page = await ctx.newPage();
    await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, Object.fromEntries(m));
    await page.goto(`http://127.0.0.1:${a.port}/`); await page.waitForSelector('.editor .cm-site');
    await page.click('button:has-text("Export")'); await page.click('button:has-text("Show HTML")');
    const html = await page.$eval('dialog.sheet[open]', d => { const t = d.querySelector('textarea'); return (t && t.value) || d.innerText; });
    for (const id of ['top', 'features', 'pricing', 'booking', 'faq', 'contact']) assert.match(html, new RegExp(`id="${id}"`), 'anchor #' + id);
    assert.match(html, /class="cm-btn" href="#pricing"/, 'hero button points at #pricing');
    assert.match(html, /href="mailto:hello@example.com"/); assert.match(html, /href="tel:\+15550100"/);
    assert.doesNotMatch(html, /<script|<img|<[^>]*\son[a-z]+\s*=/i, 'no script, no user tags, no event attributes inside real tags'); assert.match(html, /Tutors &lt;img/);
    assert.match(html, /name="viewport"/); assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
    await ctx.close();
    // open the exported file on its own, like a downloaded file on a phone
    const f = join(mkdtempSync(join(tmpdir(), 'cm-export-')), 'page.html'); writeFileSync(f, html);
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); const errors = []; phone.on('pageerror', e => errors.push(String(e)));
    await phone.goto('file://' + f);
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll at 390 px');
    await phone.click('.cm-hero .cm-btn'); await phone.waitForTimeout(300);
    assert.equal(await phone.evaluate(() => location.hash), '#pricing');
    assert.ok(await phone.evaluate(() => { const r = document.getElementById('pricing').getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight; }), 'the Pricing section is on screen after the tap');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await app.close(); }
});
