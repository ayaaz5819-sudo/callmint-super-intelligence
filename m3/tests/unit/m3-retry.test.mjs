// M3-a patches 1-3: time-aware retry, no retry after a length cut-off, safe finish-reason logging, compact JSON.
// Fake providers and a local mock SinoRouter only. No real request is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateDraft, generatePlan, INSTRUCTIONS, PLAN_INSTRUCTIONS } from '../../shared/draft-pipeline.js';
import { validateAiPage } from '../../shared/page-schema.js';
import { createFakeProvider } from '../../shared/fake-provider.js';
import { createApp, readConfig } from '../../backend/server.mjs';

const INPUT = { idea: 'A booking page for home tutors', kind: 'booking', audience: 'Parents', features: 'Maths' };
const TEST_KEY = 'TEST-ONLY-NOT-A-REAL-KEY-0123456789';
const scripted = answers => ({ name: 'scripted', isRealAI: false, calls: 0, async complete() { return answers[this.calls++] ?? answers.at(-1); } });
const BAD = { text: '{"title": "cut off', usage: { inputTokens: 100, outputTokens: 2000 } };
let realFetch, outgoing = [];
before(() => { realFetch = globalThis.fetch; globalThis.fetch = (u, ...a) => { if (!String(u).startsWith('http://127.0.0.1')) { outgoing.push(String(u)); return Promise.reject(new Error('blocked')); } return realFetch(u, ...a); }; });
after(() => { globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'no external network'); });

test('confirmed length cut-off: no retry, 1 call, usage kept, reason recorded', async () => {
  const p = scripted([{ ...BAD, finishReason: 'length' }]);
  const r = await generateDraft(p, INPUT, { deadline: Date.now() + 60000, minRetryMs: 1000 });
  assert.equal(r.ok, false); assert.equal(r.code, 'invalid_output'); assert.equal(p.calls, 1); assert.equal(r.attempts, 1);
  assert.equal(r.finishReason, 'length'); assert.equal(r.stopReason, 'length');
  assert.deepEqual(r.usage, { inputTokens: 100, outputTokens: 2000 });
  // also without a deadline (length rule always applies)
  const q = scripted([{ ...BAD, finishReason: 'length' }]); await generatePlan(q, INPUT); assert.equal(q.calls, 1);
});

test('not enough time left: no retry; enough time: retries once (fake clock)', async () => {
  let t = 0; const now = () => t;
  const slow = scripted([{ ...BAD, finishReason: 'stop' }]); slow.complete = async function () { this.calls++; t += 700; return { ...BAD, finishReason: 'stop' }; };
  const r = await generateDraft(slow, INPUT, { deadline: 1000, minRetryMs: 400, now });
  assert.equal(slow.calls, 1); assert.equal(r.stopReason, 'no_time'); assert.equal(r.attempts, 1); assert.equal(r.code, 'invalid_output');
  t = 0;
  const quick = scripted([]); quick.complete = async function () { this.calls++; t += 300; return { ...BAD, finishReason: 'stop' }; };
  const r2 = await generateDraft(quick, INPUT, { deadline: 1000, minRetryMs: 400, now });
  assert.equal(quick.calls, 2, '700 ms left >= 400 ms: retry allowed'); assert.equal(r2.attempts, 2); assert.equal(r2.stopReason, undefined);
  assert.deepEqual(r2.usage, { inputTokens: 200, outputTokens: 4000 }, 'usage summed over both attempts');
});

test('a successful retry still works and is never blocked by the length rule on the LAST attempt', async () => {
  const good = (await createFakeProvider().complete({ task: 'page', input: INPUT })).text;
  const p = scripted([{ ...BAD, finishReason: 'stop' }, { text: good, finishReason: 'stop', usage: { inputTokens: 1, outputTokens: 1 } }]);
  const r = await generateDraft(p, INPUT, { deadline: Date.now() + 60000, minRetryMs: 1000 });
  assert.equal(r.ok, true); assert.equal(r.attempts, 2);
  const last = scripted([{ ...BAD, finishReason: 'stop' }, { ...BAD, finishReason: 'length' }]);
  const r2 = await generateDraft(last, INPUT, { deadline: Date.now() + 60000, minRetryMs: 1000 });
  assert.equal(last.calls, 2); assert.equal(r2.stopReason, undefined); assert.equal(r2.finishReason, 'length');
});

test('no deadline (fake / in-page use): behaviour identical to before — 2 attempts on bad output', async () => {
  const p = createFakeProvider({ scenario: 'malformed' });
  const r = await generateDraft(p, INPUT);
  assert.equal(p.calls, 2); assert.equal(r.attempts, 2); assert.equal(r.code, 'invalid_output');
});

test('finish reason is cleaned: only a short lowercase code word is kept', async () => {
  for (const [given, kept] of [['stop', 'stop'], ['length', 'length'], ['content_filter', 'content_filter'], ['STOP', undefined], ['stop<script>', undefined], ['x'.repeat(30), undefined], [{ a: 1 }, undefined], [undefined, undefined]]) {
    const r = await generateDraft(scripted([{ ...BAD, finishReason: given }]), INPUT, { maxAttempts: 1 });
    assert.equal(r.finishReason, kept, String(given));
  }
});

test('compact-JSON instruction added to the page prompt only; schema description and validation unchanged', () => {
  assert.match(INSTRUCTIONS, /compact JSON on a single line/);
  assert.match(INSTRUCTIONS, /Return ONLY one JSON object/); assert.match(INSTRUCTIONS, /Hero:/);
  assert.doesNotMatch(PLAN_INSTRUCTIONS, /compact JSON/);
  const page = { title: 'T', theme: 'midnight', blocks: [{ type: 'Contact', props: { heading: 'h', text: 't', email: 'hello@example.com', phone: '' } }] };
  assert.ok(validateAiPage(JSON.stringify(page)).ok, 'compact accepted');
  assert.ok(validateAiPage(JSON.stringify(page, null, 2)).ok, 'pretty still accepted');
  assert.equal(validateAiPage(JSON.stringify({ ...page, extra: 1 })).ok, false, 'strictness unchanged');
});

test('defaults: retry needs >= 40% of the time budget (22 s of 55 s real since M3-f, 8 s of 20 s fake); configurable', () => {
  assert.equal(readConfig({ AI_PROVIDER: 'sinorouter' }).minRetryMs, 22000);
  assert.equal(readConfig({}).minRetryMs, 8000);
  assert.equal(readConfig({ PROVIDER_TIMEOUT_MS: '1000' }).minRetryMs, 400);
  assert.equal(readConfig({ AI_MIN_RETRY_MS: '5000' }).minRetryMs, 5000);
});

// ---- backend + local mock SinoRouter ----
let mock, mockUrl, mode, delayMs = 0, calls = 0;
before(async () => {
  mock = createServer(async (q, r) => {
    for await (const _ of q) {}
    calls++;
    if (delayMs) await new Promise(x => setTimeout(x, delayMs));
    const finish = mode === 'length' ? 'length' : 'stop';
    r.writeHead(200, { 'content-type': 'application/json' });
    r.end(JSON.stringify({ choices: [{ message: { content: '{"title": "cut' }, finish_reason: finish }], usage: { prompt_tokens: 685, completion_tokens: 2497 } }));
  });
  await new Promise(x => mock.listen(0, '127.0.0.1', x)); mockUrl = `http://127.0.0.1:${mock.address().port}/v1`;
});
after(() => { mock.closeAllConnections?.(); mock.close(); });
async function withLive(env, fn) {
  const logs = [];
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: mockUrl, AI_DAILY_PER_CLIENT: '50', ...env }), { log: e => logs.push(JSON.stringify(e)) });
  const { port } = await app.listen(0);
  try { await fn(`http://127.0.0.1:${port}`, logs); } finally { await app.close(); }
}
const post = base => fetch(base + '/api/page-draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(INPUT) });

test('backend: length cut-off -> 1 call, fast 502 (not 504), log has finish/stop words but no key, prompt or idea text', () => withLive({}, async (base, logs) => {
  mode = 'length'; delayMs = 0; calls = 0;
  const r = await post(base);
  assert.equal(r.status, 502); assert.equal((await r.json()).error, 'invalid_output'); assert.equal(calls, 1);
  const line = logs.at(-1);
  const e = JSON.parse(line);
  assert.equal(e.finish, 'length'); assert.equal(e.stop, 'length'); assert.equal(e.attempts, 1); assert.equal(e.outTok, 2497);
  for (const secret of [TEST_KEY, 'home tutors', 'Parents', 'small business web page', 'cut']) assert.equal(line.includes(secret), false, `log must not contain "${secret}"`);
}));

test('backend: slow first answer leaves too little time -> no doomed retry, 502 before the deadline', () => withLive({ PROVIDER_TIMEOUT_MS: '1000', AI_MIN_RETRY_MS: '500' }, async (base, logs) => {
  mode = 'stop'; delayMs = 700; calls = 0;
  const t0 = Date.now(); const r = await post(base);
  assert.equal(r.status, 502, 'falls back as invalid output, not a timeout'); assert.equal(calls, 1);
  assert.ok(Date.now() - t0 < 1000, 'answered before the 1 s deadline');
  assert.equal(JSON.parse(logs.at(-1)).stop, 'no_time');
  delayMs = 0;
}));

test('backend: quick bad answers with time left still get exactly one retry', () => withLive({ PROVIDER_TIMEOUT_MS: '5000' }, async (base, logs) => {
  mode = 'stop'; delayMs = 0; calls = 0;
  assert.equal((await post(base)).status, 502); assert.equal(calls, 2);
  assert.equal(JSON.parse(logs.at(-1)).stop, null);
}));

// ---- patches 4-5: experimental thinking switch (off by default) and 4x output reservation. Local mock only. ----
import { createBudget } from '../../backend/budget.mjs';
import { createSinoRouterProvider } from '../../backend/providers/sinorouter.mjs';
let bodies = [], replyStatus = 200;
let spy, spyUrl;
before(async () => {
  spy = createServer(async (q, r) => {
    let raw = ''; for await (const c of q) raw += c; bodies.push(JSON.parse(raw));
    r.writeHead(replyStatus, { 'content-type': 'application/json' });
    r.end(JSON.stringify(replyStatus === 200 ? { choices: [{ message: { content: '{}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } } : { error: { message: 'unknown parameter enable_thinking' } }));
  });
  await new Promise(x => spy.listen(0, '127.0.0.1', x)); spyUrl = `http://127.0.0.1:${spy.address().port}/v1`;
});
after(() => { spy.closeAllConnections?.(); spy.close(); });
async function bodyFor(env) {
  bodies = []; replyStatus = 200;
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: spyUrl, AI_DAILY_PER_CLIENT: '50', PROVIDER_TIMEOUT_MS: '3000', ...env }));
  const { port } = await app.listen(0);
  try {
    for (const path of ['/api/plan', '/api/page-draft']) await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(INPUT) });
  } finally { await app.close(); }
  return bodies;
}

test('thinking switch: OFF by default — enable_thinking is never sent', async () => {
  const b = await bodyFor({});
  assert.ok(b.length >= 2, 'plan and page requests reached the mock');
  for (const x of b) assert.equal('enable_thinking' in x, false);
});
test('thinking switch: only the exact value "on" sends enable_thinking:false, for plan AND page', async () => {
  const b = await bodyFor({ SINOROUTER_DISABLE_THINKING: 'on' });
  assert.ok(b.length >= 2);
  for (const x of b) assert.equal(x.enable_thinking, false);
  for (const v of ['ON', 'true', '1', 'yes', 'off', ' on', '']) {
    const c = await bodyFor({ SINOROUTER_DISABLE_THINKING: v });
    for (const x of c) assert.equal('enable_thinking' in x, false, `value "${v}" must not enable it`);
  }
});
test('thinking switch: other request fields unchanged (model, max_tokens, stream, messages)', async () => {
  const [off] = await bodyFor({}); const [on] = await bodyFor({ SINOROUTER_DISABLE_THINKING: 'on' });
  const { enable_thinking, ...rest } = on;
  assert.deepEqual(rest, off);
});
test('thinking switch: if SinoRouter rejects the field (HTTP 400), the failure is safe — provider_error, no retry, no key echoed', async () => {
  bodies = []; replyStatus = 400;
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: spyUrl, SINOROUTER_DISABLE_THINKING: 'on', AI_DAILY_PER_CLIENT: '50' }));
  const { port } = await app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/page-draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(INPUT) });
    const t = await r.text();
    assert.equal(r.status, 502); assert.equal(JSON.parse(t).error, 'provider_error');
    assert.equal(bodies.length, 1, 'not retried'); assert.equal(t.includes(TEST_KEY), false); assert.equal(t.includes('unknown parameter'), false);
  } finally { await app.close(); replyStatus = 200; }
});
test('thinking switch: provider default is off even when created directly', async () => {
  bodies = []; replyStatus = 200;
  await createSinoRouterProvider({ apiKey: TEST_KEY, baseUrl: spyUrl }).complete({ instructions: 'x', input: INPUT });
  assert.equal('enable_thinking' in bodies[0], false);
});
test('budget (patch 5): worst-case reservation is 2x estimated input + 4x the output cap', () => {
  const b = createBudget({ perClientDaily: 100, dailyUsd: 100, monthlyUsd: 100, usdPerMInput: 1, usdPerMOutput: 4, maxOutputTokens: 2000, estInputTokens: 2500 });
  const r = b.reserve('a');
  assert.ok(Math.abs(r.worst - (5000 * 1 + 8000 * 4) / 1e6) < 1e-12, `worst = ${r.worst}`);
  assert.ok(r.worst >= (2 * 2497 * 4 + 2 * 685) / 1e6, 'covers two attempts like the observed 685 in / 2,497 out call');
  b.settle(r, { inputTokens: 685, outputTokens: 2497 });
  assert.ok(Math.abs(b.snapshot().daySpend - (685 + 2497 * 4) / 1e6) < 1e-12, 'settle still replaces the reservation with the real cost');
});
test('budget (patch 5): real-AI defaults — per-day limit of 5 still triggers before the $0.25 daily cap', () => {
  const c = readConfig({ AI_PROVIDER: 'sinorouter' }).budget;
  const b = createBudget(c);
  for (let i = 0; i < 5; i++) assert.ok(b.reserve('phone').ok, `request ${i + 1}`);
  assert.equal(b.reserve('phone').code, 'rate_limited', 'blocked by the 5/day limit, not by the dollar cap');
});
test('budget (patch 5): a cap below one reservation fails CLOSED (blocks), never open', () => {
  const b = createBudget({ dailyUsd: 5, monthlyUsd: 0.03, usdPerMInput: 1, usdPerMOutput: 4 });
  assert.equal(b.reserve('a').code, 'budget_exhausted');
});
