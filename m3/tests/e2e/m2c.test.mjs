// M2-c browser tests: the backend serves the editor itself (as on the phone) under its strict security headers.
// SinoRouter is FAKE (local 127.0.0.1 server). No real request is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pw } from './helpers.mjs';
import { createApp, readConfig } from '../../backend/server.mjs';
import { createFakeProvider } from '../../shared/fake-provider.js';

const TEST_KEY = 'TEST-ONLY-NOT-A-REAL-KEY-0123456789';
let browser, mock, mockUrl, mode = 'valid', seen = [];
before(async () => {
  browser = await pw.chromium.launch();
  mock = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c; seen.push(req.headers.authorization);
    const content = mode === 'valid' ? (await createFakeProvider().complete({ input: { idea: 'A booking page for home tutors', kind: 'booking', audience: 'Parents', features: 'Maths' } })).text : '<b>bad</b>';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 500, completion_tokens: 600 } }));
  });
  await new Promise(r => mock.listen(0, '127.0.0.1', r)); mockUrl = `http://127.0.0.1:${mock.address().port}/v1`;
});
after(async () => { await browser?.close(); mock.closeAllConnections?.(); await new Promise(r => mock.close(r)); });

async function start(env) {
  const app = createApp(readConfig({ PROVIDER_TIMEOUT_MS: '3000', ...env }));
  const { port } = await app.listen(0);
  return { app, url: `http://127.0.0.1:${port}/` };
}
async function open(url) {
  const context = await browser.newContext({ ...pw.devices['Pixel 7'], acceptDownloads: true });
  const page = await context.newPage(); const problems = { console: [], page: [], external: [], bodies: [] };
  page.on('console', m => { if (m.type() === 'error') problems.console.push(m.text()); });
  page.on('pageerror', e => problems.page.push(String(e)));
  page.on('request', r => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:|about:)/.test(r.url())) problems.external.push(r.url()); });
  page.on('response', async r => { try { problems.bodies.push(await r.text()); } catch {} });
  await page.goto(url); await page.locator('.cm-site').first().waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const order = page => page.$$eval('[data-puck-component]', es => es.map(e => e.getAttribute('data-puck-component').split('-')[0]));
async function aiDraft(page) {
  await page.getByRole('button', { name: 'Start from idea' }).tap();
  await page.locator('dialog input[name="useAi"]').setChecked(true);
  await page.waitForTimeout(400);
  return page;
}

test('phone setup, fake provider (default): page served by backend works under its security headers', async () => {
  const { app, url } = await start({});
  try {
    const { page, problems, context } = await open(url);
    await aiDraft(page);
    assert.match(await page.locator('dialog .ai-box').innerText(), /fake provider/);
    await page.getByRole('button', { name: 'Create draft' }).tap();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForTimeout(300);
    assert.match(await page.locator('p.status').innerText(), /test only, no real AI/);
    assert.deepEqual(problems.page, []); assert.deepEqual(problems.console, [], 'no errors, including security-policy violations'); assert.deepEqual(problems.external, []);
    await context.close();
  } finally { await app.close(); }
});

test('phone setup, SinoRouter (fake server): real-AI disclosure, no scenarios, draft loads, key never reaches the browser', async () => {
  const { app, url } = await start({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: mockUrl });
  try {
    const { page, problems, context } = await open(url);
    await aiDraft(page);
    const box = await page.getByTestId('ai-real').innerText();
    assert.match(box, /Real AI: SinoRouter, model qwen3\.8-flash/); assert.match(box, /costs a small amount of credit/);
    assert.equal(await page.locator('dialog select[name="scenario"]').count(), 0, 'no fake scenarios with real AI');
    const box2 = await page.locator('dialog[open]').boundingBox();
    assert.ok(box2.x >= 0 && box2.x + box2.width <= page.viewportSize().width, 'dialog fits the phone');
    seen = []; mode = 'valid';
    await page.getByRole('button', { name: 'Create draft' }).tap();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10000 });
    await page.waitForTimeout(300);
    assert.match(await page.locator('p.status').innerText(), /Draft written by real AI \(sinorouter\)\. Check every word/);
    assert.deepEqual(await order(page), ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact']);
    assert.equal(seen.at(-1), `Bearer ${TEST_KEY}`, 'backend sent the key to the provider');
    assert.equal(problems.bodies.some(b => b.includes(TEST_KEY)), false, 'key never in anything the browser received');
    assert.equal((await page.content()).includes(TEST_KEY), false);
    // bad answer from "SinoRouter" -> template fallback
    mode = 'bad';
    await aiDraft(page);
    await page.getByRole('button', { name: 'Create draft' }).tap();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10000 });
    await page.waitForTimeout(300);
    assert.match(await page.locator('p.status').innerText(), /did not pass our safety checks\. Loaded the template draft instead/);
    // export still has no scripts
    await page.getByRole('button', { name: 'Export', exact: true }).tap();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-html').tap()]);
    assert.doesNotMatch(await readFile(await dl.path(), 'utf8'), /<script/i);
    // The bad-answer step makes the backend reply 502 on purpose; Chrome logs that one line. Nothing else is allowed.
    assert.deepEqual(problems.page, []);
    assert.deepEqual(problems.console.filter(m => !/^Failed to load resource: the server responded with a status of 502/.test(m)), []);
    assert.ok(problems.console.length <= 1);
    assert.deepEqual(problems.external, []);
    await page.screenshot({ path: 'tests/e2e/artifacts/m2c-real-ai-disclosure.png' });
    await context.close();
  } finally { await app.close(); }
});
