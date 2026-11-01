import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, readConfig } from '../../backend/server.mjs';
import { createBudget } from '../../backend/budget.mjs';
import { generateDraft } from '../../shared/draft-pipeline.js';
import { createFakeProvider, FAKE_SCENARIOS } from '../../shared/fake-provider.js';

const INPUT = { idea: 'A booking page for home tutors', kind: 'booking', audience: 'Parents', features: 'Maths\nScience' };
let realFetch, outgoing = [];
before(() => { realFetch = globalThis.fetch; globalThis.fetch = (u, ...a) => { if (!String(u).startsWith('http://127.0.0.1')) outgoing.push(String(u)); return realFetch(u, ...a); }; });
after(() => { globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'backend made no outgoing network requests'); });

async function withApp(env, fn) {
  const app = createApp(readConfig({ ALLOWED_ORIGINS: 'http://127.0.0.1:5173', PROVIDER_TIMEOUT_MS: '800', ...env }));
  const { address, port } = await app.listen(0);
  try { await fn(`http://${address}:${port}`, app, address); } finally { await app.close(); }
}
const post = (base, body, headers = {}) => fetch(base + '/api/page-draft', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('binds to 127.0.0.1 only and reports the fake provider honestly', () => withApp({}, async (base, app, address) => {
  assert.equal(address, '127.0.0.1');
  const h = await (await fetch(base + '/api/health')).json();
  assert.deepEqual(h, { ok: true, provider: 'fake', isRealAI: false, enabled: true });
}));
test('refuses unknown providers, and refuses sinorouter without the live gate and a key (M2-c)', () => {
  for (const p of ['openai', 'gemini', 'deepseek', 'ollama']) assert.throws(() => createApp(readConfig({ AI_PROVIDER: p })), /is not available/);
  assert.throws(() => createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_API_KEY: 'TEST-ONLY-NOT-A-REAL-KEY-000000' })), /switched off/);
  assert.throws(() => createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on' })), /missing or not a valid key/);
});
test('valid draft: 200, validated page, no CORS header, no-store', () => withApp({}, async base => {
  const r = await post(base, INPUT);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const b = await r.json();
  assert.equal(b.ok, true); assert.equal(b.isRealAI, false); assert.equal(b.page.blocks[0].type, 'Hero');
}));
test('every bad AI answer is rejected with 502 invalid_output after one retry', () => withApp({ AI_DAILY_PER_CLIENT: '100' }, async base => {
  for (const s of ['malformed', 'oversized', 'html', 'badtype', 'badlink', 'toomany', 'unknownblock']) {
    const r = await post(base, { ...INPUT, testScenario: s });
    const b = await r.json();
    assert.equal(r.status, 502, s); assert.equal(b.error, 'invalid_output', s); assert.equal(b.page, undefined, s);
  }
}).then(() => {}), { timeout: 20000 });
test('fixable answer succeeds on the single retry', async () => {
  const p = createFakeProvider({ scenario: 'fixable' });
  const r = await generateDraft(p, INPUT);
  assert.equal(r.ok, true); assert.equal(r.attempts, 2); assert.equal(p.calls, 2);
  const bad = createFakeProvider({ scenario: 'malformed' });
  assert.equal((await generateDraft(bad, INPUT)).ok, false); assert.equal(bad.calls, 2, 'never more than 2 attempts');
});
test('provider failure -> 502, slow provider -> 504 timeout', () => withApp({}, async base => {
  const e = await post(base, { ...INPUT, testScenario: 'error' });
  assert.equal(e.status, 502); assert.equal((await e.json()).error, 'provider_error');
  const t0 = Date.now(); const s = await post(base, { ...INPUT, testScenario: 'slow' });
  assert.equal(s.status, 504); assert.equal((await s.json()).error, 'timeout');
  assert.ok(Date.now() - t0 < 3000, 'timeout fired quickly');
}));
test('request checks: bad JSON, wrong type, too large, bad input, unknown scenario, wrong method/path, foreign origin', () => withApp({ AI_DAILY_PER_CLIENT: '100' }, async base => {
  assert.equal((await post(base, '{nope')).status, 400);
  assert.equal((await fetch(base + '/api/page-draft', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await post(base, { ...INPUT, features: 'x'.repeat(9000) })).status, 413);
  assert.equal((await post(base, { ...INPUT, idea: 'short' })).status, 400);
  assert.equal((await post(base, { ...INPUT, idea: { x: 1 } })).status, 400);
  assert.equal((await post(base, { ...INPUT, testScenario: 'rm -rf' })).status, 400);
  assert.equal((await fetch(base + '/api/page-draft')).status, 405);
  assert.equal((await fetch(base + '/admin')).status, 404);
  assert.equal((await post(base, INPUT, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(base, INPUT, { origin: 'http://127.0.0.1:5173' })).status, 200);
}));
test('test scenarios can be switched off', () => withApp({ ALLOW_FAKE_SCENARIOS: 'false' }, async base => {
  assert.equal((await post(base, { ...INPUT, testScenario: 'valid' })).status, 400);
}));
test('kill switch: AI_ENABLED=false -> 503', () => withApp({ AI_ENABLED: 'false' }, async base => {
  const r = await post(base, INPUT); assert.equal(r.status, 503); assert.equal((await r.json()).error, 'disabled');
}));
test('daily limit per client: 6th request -> 429', () => withApp({}, async base => {
  for (let i = 0; i < 5; i++) assert.equal((await post(base, INPUT)).status, 200);
  const r = await post(base, INPUT); assert.equal(r.status, 429); assert.equal((await r.json()).error, 'rate_limited');
}));
test('budget: daily and monthly dollar caps block BEFORE any provider call', () => {
  const b = createBudget({ perClientDaily: 100, dailyUsd: 0.08, monthlyUsd: 20, usdPerMInput: 1, usdPerMOutput: 4, maxOutputTokens: 2000, estInputTokens: 2500 });
  // worst case per request (patch 5, output reserved at 4x the cap) = (5000*1 + 8000*4)/1e6 = $0.037
  // cap $0.08: 2 x 0.037 = 0.074 fits, the 3rd would be 0.111 -> blocked (same logic as before, caps resized)
  assert.ok(b.reserve('a').ok); assert.ok(b.reserve('a').ok);
  assert.equal(b.reserve('a').code, 'budget_exhausted');
  const m = createBudget({ perClientDaily: 100, dailyUsd: 5, monthlyUsd: 0.05, usdPerMInput: 1, usdPerMOutput: 4 }); // 1 x 0.037 fits, 2nd blocked
  assert.ok(m.reserve('a').ok); assert.equal(m.reserve('b').code, 'budget_exhausted');
  let day = new Date('2026-10-24T10:00:00Z');
  const r = createBudget({ perClientDaily: 1, now: () => day });
  assert.ok(r.reserve('x').ok); assert.equal(r.reserve('x').code, 'rate_limited');
  day = new Date('2026-10-25T00:01:00Z'); assert.ok(r.reserve('x').ok, 'resets next day');
});
test('settle replaces the reservation with real cost', () => {
  const b = createBudget({ dailyUsd: 5, usdPerMInput: 1, usdPerMOutput: 1 });
  const r = b.reserve('a'); b.settle(r, { inputTokens: 1000, outputTokens: 1000 });
  assert.ok(Math.abs(b.snapshot().daySpend - 0.002) < 1e-9);
});
test('every fake scenario is covered by a test', () => {
  assert.deepEqual([...FAKE_SCENARIOS].sort(), ['badlink', 'badtype', 'error', 'fixable', 'html', 'malformed', 'oversized', 'slow', 'toomany', 'unknownblock', 'valid']);
});
