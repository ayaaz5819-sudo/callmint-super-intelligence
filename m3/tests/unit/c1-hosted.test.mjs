// C1: hosted mode, safe startup, proxy-aware addresses, repeat-request protection. Fake provider only: no network, no cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp, readConfig } from '../../backend/server.mjs';
import { clientIp, createIdempotency, hostedProblems, hostedSettings } from '../../backend/hosted.mjs';
const GOOD = { APP_MODE: 'hosted', SESSION_SECRET: 'x'.repeat(40), MONGODB_URI: 'mongodb+srv://u:p@cluster0.example.mongodb.net/callmint', PUBLIC_ORIGIN: 'https://app.callmint.si' };
const A = { idea: 'A booking page for home tutors', kind: 'app', users: 'Independent tutors', problem: 'They lose time chasing payments', features: 'Booking page\nReminders' };
async function up(env) { const app = createApp(readConfig(env)); const a = await app.listen(0); return { app, a, base: `http://127.0.0.1:${a.port}` }; }
const post = (base, key, extra = {}) => fetch(base + '/api/blueprint', { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify({ ...A, ...extra }) });

test('local mode is the default and unchanged: 127.0.0.1 only, AI works', async () => {
  assert.equal(readConfig({}).mode, 'local');
  const { app, a, base } = await up({}); try { assert.equal(a.address, '127.0.0.1'); assert.equal((await post(base)).status, 200); } finally { await app.close(); }
});
test('hosted mode refuses to start without valid secrets, and never echoes them', () => {
  assert.throws(() => createApp(readConfig({ APP_MODE: 'hosted' })), e => /SESSION_SECRET/.test(e.message) && /MONGODB_URI/.test(e.message) && /PUBLIC_ORIGIN/.test(e.message));
  for (const bad of [{ SESSION_SECRET: 'short' }, { MONGODB_URI: 'http://x' }, { PUBLIC_ORIGIN: 'http://app.callmint.si' }, { PUBLIC_ORIGIN: 'https://app.callmint.si/path' }])
    assert.throws(() => createApp(readConfig({ ...GOOD, ...bad })), e => !e.message.includes('mongodb+srv://u:p') && !e.message.includes('x'.repeat(40)), JSON.stringify(bad));
  assert.deepEqual(hostedProblems(hostedSettings(GOOD)), []);
});
test('hosted mode: listens publicly, serves health, only its own origin, AI locked with nothing reserved', async () => {
  const { app, a, base } = await up(GOOD);
  try {
    assert.equal(a.address, '0.0.0.0');
    assert.equal((await fetch(base + '/api/health')).status, 200);
    const r = await post(base); assert.equal(r.status, 401); assert.equal((await r.json()).error, 'login_required');
    assert.equal(app.budget.snapshot().clients, 0, 'nothing reserved');
    assert.equal((await fetch(base + '/api/health', { headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(base + '/api/health', { headers: { origin: 'https://app.callmint.si' } })).status, 200);
    assert.equal((await fetch(base + '/api/health', { headers: { origin: 'http://127.0.0.1:8080' } })).status, 403, 'local website origin not allowed when hosted');
  } finally { await app.close(); }
});
test('visitor address: hosted uses the proxy header, local ignores it, junk is ignored', () => {
  const req = h => ({ headers: h, socket: { remoteAddress: '10.0.0.1' } });
  assert.equal(clientIp(req({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }), 'hosted'), '203.0.113.7');
  assert.equal(clientIp(req({ 'x-forwarded-for': '203.0.113.7' }), 'local'), '10.0.0.1');
  assert.equal(clientIp(req({ 'x-forwarded-for': '<script>' }), 'hosted'), '10.0.0.1');
});
test('repeat-request protection: same key replays the answer without a new charge; a different key is counted', async () => {
  const { app, base } = await up({ AI_DAILY_PER_CLIENT: '1' });
  try {
    const r1 = await post(base, 'tap-00000001'); assert.equal(r1.status, 200); const b1 = await r1.json();
    const r2 = await post(base, 'tap-00000001'); assert.equal(r2.status, 200); assert.deepEqual(await r2.json(), b1, 'same answer replayed');
    assert.equal((await post(base, 'tap-00000002')).status, 429, 'a new request is still limited: the replay did not use the daily allowance');
    assert.equal((await post(base, 'bad key!')).status, 400);
  } finally { await app.close(); }
});
test('a second tap while the first is running is refused; after a failure the key can be retried', async () => {
  const { app, base } = await up({ PROVIDER_TIMEOUT_MS: '600' });
  try {
    const first = post(base, 'slow-0000001', { testScenario: 'slow' }); await new Promise(r => setTimeout(r, 100));
    const dup = await post(base, 'slow-0000001', { testScenario: 'slow' }); assert.equal(dup.status, 409); assert.equal((await dup.json()).error, 'duplicate_request');
    assert.equal((await first).status, 504);
    assert.notEqual((await post(base, 'slow-0000001', { testScenario: 'slow' })).status, 409, 'failed request forgotten, retry runs');
  } finally { await app.close(); }
});
test('memory stays bounded and stale entries expire', () => {
  let t = 0; const i = createIdempotency({ max: 3, ttlMs: 100, busyMs: 50, now: () => t });
  for (let k = 0; k < 10; k++) { i.begin('k' + k); i.finish('k' + k, {}); } assert.ok(i.size() <= 4);
  i.begin('busy'); t += 60; assert.equal(i.begin('busy').state, 'new', 'stuck request expires');
});
test('the env example has only empty placeholders for the hosted secrets, no key value, and the docs contain no secrets', () => {
  const ex = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
  for (const k of ['SESSION_SECRET', 'MONGODB_URI']) assert.match(ex, new RegExp(`^${k}=[ \\t]*$`, 'm'), k + ' left empty');
  assert.doesNotMatch(ex, /^SINOROUTER_API_KEY=\S/m, 'no API key value');
  for (const f of ['../../.env.example', '../../docs/DEPLOY.md', '../../docs/KEY-ROTATION.md']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /sk-[A-Za-z0-9]{16,}|mongodb(\+srv)?:\/\/[^\s<]*:[^\s<@]+@/);
});
