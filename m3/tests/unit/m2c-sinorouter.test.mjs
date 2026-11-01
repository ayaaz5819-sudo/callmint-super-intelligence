// M2-c tests. A FAKE SinoRouter runs on 127.0.0.1 inside the test. No real SinoRouter request is ever made.
// TEST_KEY is an obviously fake value, not a real credential.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createApp, readConfig } from '../../backend/server.mjs';
import { createSinoRouterProvider, checkBaseUrl } from '../../backend/providers/sinorouter.mjs';
import { createFakeProvider } from '../../shared/fake-provider.js';

const TEST_KEY = 'TEST-ONLY-NOT-A-REAL-KEY-0123456789';
const INPUT = { idea: 'A booking page for home tutors', kind: 'booking', audience: 'Parents', features: 'Maths\nScience' };
let mock, mockUrl, mode = 'valid', requests = [], realFetch, outgoing = [];

async function goodPageText() { return (await createFakeProvider().complete({ input: INPUT })).text; } // ```json fenced, like many models
async function reply(res, status, body) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); }
const completion = (content, u = { prompt_tokens: 512, completion_tokens: 640 }) => ({ id: 'x', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: u });

before(async () => {
  realFetch = globalThis.fetch;
  globalThis.fetch = (u, ...a) => { if (!/^http:\/\/127\.0\.0\.1:/.test(String(u))) { outgoing.push(String(u)); return Promise.reject(new Error('BLOCKED: external network in tests')); } return realFetch(u, ...a); };
  mock = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    requests.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
    if (req.url !== '/v1/chat/completions' || req.method !== 'POST') return reply(res, 404, { error: 'not found' });
    const n = requests.filter(r => r.url === '/v1/chat/completions').length;
    switch (mode) {
      case 'valid': return reply(res, 200, completion(await goodPageText()));
      case 'invalid-then-valid': return reply(res, 200, completion(n % 2 === 1 ? '{"title": "x"' : await goodPageText()));
      case 'invalid': return reply(res, 200, completion('Sure! <script>alert(1)</script>'));
      case 'empty': return reply(res, 200, { choices: [] });
      case 'notjson': res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html>oops</html>');
      case '401': return reply(res, 401, { error: { message: `invalid key ${req.headers.authorization}` } });
      case '402': return reply(res, 402, { error: { message: 'quota exceeded' } });
      case '429': return reply(res, 429, { error: { message: 'slow down' } });
      case '500': return reply(res, 500, { error: { message: 'boom' } });
      case 'redirect': res.writeHead(302, { location: 'http://127.0.0.1:9/steal' }); return res.end();
      case 'hang': return; // never answers
    }
  });
  await new Promise(r => mock.listen(0, '127.0.0.1', r));
  mockUrl = `http://127.0.0.1:${mock.address().port}/v1`;
});
after(async () => { mock.closeAllConnections?.(); await new Promise(r => mock.close(r)); globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'no request ever left this machine'); });

const LIVE = { AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY };
async function withLive(env, fn) {
  const logs = [];
  const app = createApp(readConfig({ ...LIVE, SINOROUTER_BASE_URL: mockUrl, PROVIDER_TIMEOUT_MS: '600', AI_DAILY_PER_CLIENT: '100', ...env }), { log: e => logs.push(JSON.stringify(e)) });
  const { port } = await app.listen(0);
  try { await fn(`http://127.0.0.1:${port}`, logs); } finally { await app.close(); }
}
const post = (base, body = INPUT) => fetch(base + '/api/page-draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const calls = () => requests.filter(r => r.url === '/v1/chat/completions').length;

test('fake stays the default provider; sinorouter needs the live gate AND a valid key', () => {
  assert.equal(readConfig({}).provider, 'fake');
  assert.throws(() => createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_API_KEY: TEST_KEY })), /switched off/);
  assert.throws(() => createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'yes', SINOROUTER_API_KEY: TEST_KEY })), /switched off/);
  for (const bad of [undefined, '', 'short', 'has a space in it 1234567890', 'x'.repeat(300)]) assert.throws(() => createApp(readConfig({ ...LIVE, SINOROUTER_API_KEY: bad })), /missing or not a valid key/, String(bad));
});

test('address is locked to https://api.sinorouter.ai/v1 (plus 127.0.0.1 for tests)', () => {
  assert.equal(checkBaseUrl('https://api.sinorouter.ai/v1'), 'https://api.sinorouter.ai/v1');
  for (const bad of ['http://api.sinorouter.ai/v1', 'https://api.sinorouter.ai.evil.com/v1', 'https://evil.example/v1', 'https://api.sinorouter.ai/v1/', 'http://localhost:9/v1', 'https://api.sinorouter.ai@evil.com/v1'])
    assert.throws(() => checkBaseUrl(bad), /must be/, bad);
  assert.throws(() => createApp(readConfig({ ...LIVE, SINOROUTER_BASE_URL: 'https://evil.example/v1' })), /must be/);
});

test('conservative defaults for real AI: assumed-high prices, $0.25/day, $1/month, 55 s timeout (M3-f), 2,000-token cap', () => {
  const c = readConfig({ AI_PROVIDER: 'sinorouter' });
  assert.deepEqual([c.budget.usdPerMInput, c.budget.usdPerMOutput, c.budget.dailyUsd, c.budget.monthlyUsd, c.timeoutMs, c.budget.maxOutputTokens], [1, 4, 0.25, 1, 55000, 2000]);
  assert.throws(() => createApp(readConfig({ ...LIVE, AI_MAX_OUTPUT_TOKENS: '5000' })), /between 1 and 4000/);
});

test('request shape: endpoint, Bearer key header, model qwen3.8-flash, max_tokens cap, no streaming, no redirects', async () => {
  requests = []; mode = 'valid';
  let seenInit;
  const p = createSinoRouterProvider({ apiKey: TEST_KEY, baseUrl: mockUrl, maxOutputTokens: 1234, fetchImpl: (u, init) => { seenInit = init; return fetch(u, init); } });
  const r = await p.complete({ instructions: 'SYSTEM RULES', input: INPUT, previousErrors: [] });
  const q = requests[0];
  assert.equal(q.url, '/v1/chat/completions'); assert.equal(q.method, 'POST');
  assert.equal(q.headers.authorization, `Bearer ${TEST_KEY}`);
  assert.equal(q.body.model, 'qwen3.8-flash'); assert.equal(q.body.max_tokens, 1234); assert.equal(q.body.stream, false);
  assert.equal(q.body.messages[0].role, 'system'); assert.equal(q.body.messages[0].content, 'SYSTEM RULES');
  assert.match(q.body.messages[1].content, /home tutors/);
  assert.equal(seenInit.redirect, 'error');
  assert.deepEqual(r.usage, { inputTokens: 512, outputTokens: 640 });
});

test('valid answer: 200, real-AI flag, model and token usage returned, editor page validated', () => withLive({}, async base => {
  requests = []; mode = 'valid';
  const r = await post(base); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.isRealAI, true); assert.equal(b.provider, 'sinorouter'); assert.equal(b.model, 'qwen3.8-flash');
  assert.deepEqual(b.usage, { inputTokens: 512, outputTokens: 640 });
  assert.equal(b.page.blocks[0].type, 'Hero'); assert.equal(calls(), 1);
}));

test('one retry: invalid then valid -> 200 after exactly 2 calls, retry tells the model what was wrong', () => withLive({}, async base => {
  requests = []; mode = 'invalid-then-valid';
  const b = await (await post(base)).json();
  assert.equal(b.ok, true); assert.equal(b.attempts, 2); assert.equal(calls(), 2);
  assert.match(requests[1].body.messages[1].content, /previous answer was rejected/);
}));

test('bad answers never reach the editor: invalid/HTML, empty and non-JSON replies', () => withLive({}, async base => {
  for (const [m, code] of [['invalid', 'invalid_output'], ['empty', 'invalid_output'], ['notjson', 'provider_error']]) {
    requests = []; mode = m;
    const r = await post(base); const b = await r.json();
    assert.equal(b.ok, false, m); assert.equal(b.error, code, m); assert.equal(b.page, undefined, m);
    assert.ok(calls() <= 2, `${m}: at most 2 calls`);
  }
}));

test('provider errors map to clear codes; the key and provider text are never passed back', () => withLive({}, async (base, logs) => {
  for (const [m, status, code] of [['401', 502, 'provider_auth'], ['402', 502, 'provider_quota'], ['429', 503, 'provider_busy'], ['500', 502, 'provider_error'], ['redirect', 502, 'provider_unreachable']]) {
    requests = []; mode = m;
    const r = await post(base); const text = await r.text();
    assert.equal(r.status, status, m); assert.equal(JSON.parse(text).error, code, m);
    assert.equal(text.includes(TEST_KEY), false, `${m}: key not in response`);
    assert.equal(text.includes('invalid key') || text.includes('boom'), false, `${m}: provider text not echoed`);
    assert.equal(calls(), 1, `${m}: errors are not retried`);
  }
  assert.equal(requests.some(r => r.url === '/steal'), false, 'redirect was not followed');
  assert.equal(logs.join('\n').includes(TEST_KEY), false, 'key not in logs');
}));

test('timeout: a provider that never answers is abandoned -> 504', () => withLive({}, async base => {
  requests = []; mode = 'hang';
  const t0 = Date.now(); const r = await post(base);
  assert.equal(r.status, 504); assert.equal((await r.json()).error, 'timeout'); assert.ok(Date.now() - t0 < 3000);
}));

test('spending guards block BEFORE calling SinoRouter (per-day count and dollar cap)', async () => {
  await withLive({ AI_DAILY_PER_CLIENT: '2' }, async base => {
    requests = []; mode = 'valid';
    assert.equal((await post(base)).status, 200); assert.equal((await post(base)).status, 200);
    const r = await post(base); assert.equal(r.status, 429); assert.equal((await r.json()).error, 'rate_limited');
    assert.equal(calls(), 2, 'third request never reached SinoRouter');
  });
  await withLive({ AI_DAILY_USD: '0.001' }, async base => {
    requests = [];
    const r = await post(base); assert.equal(r.status, 429); assert.equal((await r.json()).error, 'budget_exhausted');
    assert.equal(calls(), 0, 'blocked before any call');
  });
});

test('fake test scenarios cannot be used with the real provider', () => withLive({}, async base => {
  requests = [];
  assert.equal((await post(base, { ...INPUT, testScenario: 'valid' })).status, 400); assert.equal(calls(), 0);
}));

test('health shows provider and model but never the key; editor page served only at "/" with strict headers', () => withLive({}, async base => {
  const h = await (await fetch(base + '/api/health')).text();
  assert.deepEqual(JSON.parse(h), { ok: true, provider: 'sinorouter', isRealAI: true, enabled: true, model: 'qwen3.8-flash' });
  assert.equal(h.includes(TEST_KEY), false);
  const page = await fetch(base + '/');
  assert.equal(page.status, 200); assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal((await page.text()).includes(TEST_KEY), false);
  for (const p of ['/package.json', '/dist/callmint-builder-m2.html', '/backend/server.mjs', '/..%2fpackage.json']) assert.equal((await fetch(base + p)).status, 404, p);
}));

test('kill switch AI_ENABLED=false: no call to SinoRouter', () => withLive({ AI_ENABLED: 'false' }, async base => {
  requests = []; assert.equal((await post(base)).status, 503); assert.equal(calls(), 0);
}));

// ---- the phone start script, run for real (bash), key typed via stdin as it would be in Termux ----
function runScript(stdinText, env = {}) {
  return new Promise(resolve => {
    // M3-d: give the started backend a throwaway spending record so tests never touch the real one in ~/.callmint-m3
    const p = spawn('bash', ['scripts/start-phone.sh'], { env: { ...process.env, PORT: '0', AI_BUDGET_FILE: `${process.env.TMPDIR || '/tmp'}/callmint-test-budget-${process.pid}-${Date.now()}.json`, ...env } });
    let out = '', ready = null;
    const onData = d => { out += d; const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (m && !ready) ready = `http://127.0.0.1:${m[1]}`; };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.stdin.end(stdinText);
    const waitReady = async () => { for (let i = 0; i < 50 && !ready && p.exitCode === null; i++) await new Promise(r => setTimeout(r, 100)); return ready; };
    resolve({ p, waitReady, output: () => out, exited: () => new Promise(r => (p.exitCode !== null ? r(p.exitCode) : p.on('exit', r))) });
  });
}

test('start script: Enter alone starts the FAKE provider', async () => {
  const s = await runScript('\n');
  const base = await s.waitReady(); assert.ok(base, s.output());
  const h = await (await fetch(base + '/api/health')).json();
  assert.equal(h.provider, 'fake'); assert.equal(h.isRealAI, false);
  s.p.kill(); await s.exited();
});

test('start script: real AI refused unless LIVE is typed', async () => {
  const s = await runScript('2\nlive\n' + TEST_KEY + '\n');
  assert.equal(await s.exited(), 1); assert.match(s.output(), /Not confirmed/);
  assert.equal(s.output().includes(TEST_KEY), false);
});

test('start script: LIVE + hidden key starts SinoRouter; key never printed', async () => {
  requests = []; mode = 'valid';
  const s = await runScript('2\nLIVE\n' + TEST_KEY + '\n', { SINOROUTER_BASE_URL: mockUrl });
  const base = await s.waitReady(); assert.ok(base, s.output());
  assert.equal((await (await fetch(base + '/api/health')).json()).provider, 'sinorouter');
  assert.equal((await post(base)).status, 200);
  assert.equal(requests.at(-1).headers.authorization, `Bearer ${TEST_KEY}`, 'key reached the provider');
  assert.equal(s.output().includes(TEST_KEY), false, 'key never printed by script or backend');
  s.p.kill(); await s.exited();
});
