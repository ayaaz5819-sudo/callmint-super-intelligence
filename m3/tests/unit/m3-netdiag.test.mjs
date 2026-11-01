// Network diagnostics: content-free "net" category for provider_unreachable, and the key-free phone network check.
// Local sockets and fakes only. No real request to SinoRouter or any other site is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { classifyNetworkError, NET_CODES } from '../../backend/providers/sinorouter.mjs';
import { createApp, readConfig } from '../../backend/server.mjs';
import { runNetCheck, verdict } from '../../scripts/netcheck-lib.mjs';

const TEST_KEY = 'TEST-ONLY-NOT-A-REAL-KEY-0123456789';
const IDEA = { idea: 'A booking page for a mobile phone repair shop', kind: 'booking' };
const fetchErr = code => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(`connect ${code} 1.2.3.4:443 SECRET-DETAIL`), { code }) });

test('classifier: Node fetch error causes map to one fixed category word', () => {
  const cases = { ENOTFOUND: 'dns', EAI_AGAIN: 'dns', UND_ERR_CONNECT_TIMEOUT: 'connect_timeout', ETIMEDOUT: 'connect_timeout', ENETUNREACH: 'connect_timeout', EHOSTUNREACH: 'connect_timeout', ECONNREFUSED: 'refused', ECONNRESET: 'reset', UND_ERR_SOCKET: 'reset', CERT_HAS_EXPIRED: 'tls', ERR_TLS_CERT_ALTNAME_INVALID: 'tls', UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'tls', WEIRD: 'network' };
  for (const [code, want] of Object.entries(cases)) assert.equal(classifyNetworkError(fetchErr(code)), want, code);
  const happyEyeballs = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new AggregateError([Object.assign(new Error('x'), { code: 'ETIMEDOUT' })]), {}) });
  assert.equal(classifyNetworkError(happyEyeballs), 'connect_timeout', 'IPv4+IPv6 both timing out (AggregateError)');
  assert.equal(classifyNetworkError(Object.assign(new TypeError('fetch failed'), { cause: new Error('unexpected redirect') })), 'redirect');
  for (const e of [undefined, null, {}, new Error('x'), 'str']) assert.ok(NET_CODES.includes(classifyNetworkError(e)));
  assert.ok(Object.isFrozen(NET_CODES));
});

let resetSrv, resetPort, outgoing = [], realFetch;
before(async () => {
  realFetch = globalThis.fetch; globalThis.fetch = (u, ...a) => { if (!String(u).startsWith('http://127.0.0.1')) { outgoing.push(String(u)); return Promise.reject(new Error('blocked')); } return realFetch(u, ...a); };
  resetSrv = createServer(sock => sock.resetAndDestroy ? sock.resetAndDestroy() : sock.destroy());
  await new Promise(r => resetSrv.listen(0, '127.0.0.1', r)); resetPort = resetSrv.address().port;
});
after(() => { resetSrv.close(); globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'no external network'); });

async function liveAt(baseUrl, fn) {
  const logs = [];
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: baseUrl, AI_DAILY_PER_CLIENT: '50', PROVIDER_TIMEOUT_MS: '5000' }), { log: e => logs.push(JSON.stringify(e)) });
  const { port } = await app.listen(0);
  try { await fn(`http://127.0.0.1:${port}`, logs); } finally { await app.close(); }
}
const post = base => fetch(base + '/api/page-draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(IDEA) });

test('backend: unreachable provider (connection refused) -> 502 provider_unreachable, log net="refused", 1 attempt, no secrets', async () => {
  const probe = createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); const closed = probe.address().port; await new Promise(r => probe.close(r));
  await liveAt(`http://127.0.0.1:${closed}/v1`, async (base, logs) => {
    const r = await post(base); const body = await r.text();
    assert.equal(r.status, 502); assert.equal(JSON.parse(body).error, 'provider_unreachable');
    const line = logs.at(-1), e = JSON.parse(line);
    assert.equal(e.net, 'refused'); assert.equal(e.attempts, 1); assert.equal(e.code, 'provider_unreachable');
    for (const s of [TEST_KEY, 'mobile phone repair', 'connect ', 'ECONNREFUSED', '127.0.0.1']) { assert.equal(line.includes(s), false, `log has "${s}"`); assert.equal(body.includes(s), false, `response has "${s}"`); }
  });
});

test('backend: provider drops the connection -> net="reset"', () => liveAt(`http://127.0.0.1:${resetPort}/v1`, async (base, logs) => {
  const r = await post(base); assert.equal(r.status, 502);
  assert.equal(JSON.parse(logs.at(-1)).net, 'reset');
}));

test('backend: normal answers and fake mode carry net=null', async () => {
  const logs = [];
  const app = createApp(readConfig({ AI_DAILY_PER_CLIENT: '50' }), { log: e => logs.push(JSON.stringify(e)) });
  const { port } = await app.listen(0);
  try { assert.equal((await post(`http://127.0.0.1:${port}`)).status, 200); assert.equal(JSON.parse(logs.at(-1)).net, null); } finally { await app.close(); }
});

// ---- phone network check, with fake network answers ----
function fakeNet(table) {
  const look = fam => async h => { const v = table[h][`dns_${fam}`]; if (v === 'ok') return [fam === 'v4' ? '1.1.1.1' : '::1']; const e = new Error(v); e.code = v; throw e; };
  const tlsProbe = async (ip, host) => table[host][ip === '::1' ? 'tls_v6' : 'tls_v4'];
  return { resolve4: look('v4'), resolve6: look('v6'), tlsProbe };
}
const row = (dns4, tls4, dns6, tls6) => ({ dns_v4: dns4, tls_v4: tls4, dns_v6: dns6, tls_v6: tls6 });

test('network check: your phone\'s symptoms (SinoRouter + Google time out, example.com works) -> "filtered"', async () => {
  const r = await runNetCheck(fakeNet({ 'api.sinorouter.ai': row('ok', 'timeout', 'ok', 'timeout'), 'example.com': row('ok', 'ok', 'ok', 'ok'), 'google.com': row('ok', 'timeout', 'ok', 'timeout') }));
  assert.equal(r.verdict.code, 'filtered'); assert.match(r.verdict.text, /Wi-Fi vs mobile data/);
  assert.equal(r.target.tls_v4, 'timeout');
});
test('network check: every verdict', async () => {
  const ok = row('ok', 'ok', 'ok', 'ok');
  const cases = [
    [{ 'api.sinorouter.ai': ok, 'example.com': ok, 'google.com': ok }, 'reachable'],
    [{ 'api.sinorouter.ai': row('ok', 'ok', 'ok', 'timeout'), 'example.com': ok, 'google.com': ok }, 'reachable'],
    [{ 'api.sinorouter.ai': row('ENOTFOUND', 'skipped', 'ENOTFOUND', 'skipped'), 'example.com': ok, 'google.com': ok }, 'dns'],
    [{ 'api.sinorouter.ai': row('ok', 'timeout', 'ok', 'timeout'), 'example.com': row('ok', 'timeout', 'ok', 'timeout'), 'google.com': row('ok', 'timeout', 'ok', 'timeout') }, 'no_internet'],
    [{ 'api.sinorouter.ai': row('ok', 'ECONNRESET', 'ENODATA', 'skipped'), 'example.com': ok, 'google.com': ok }, 'sinorouter_unreachable'],
  ];
  for (const [t, want] of cases) assert.equal((await runNetCheck(fakeNet(t))).verdict.code, want, want);
  const v6 = await runNetCheck(fakeNet(cases[1][0])); assert.match(v6.verdict.text, /IPv6 fails but IPv4 works/);
});
test('network check script never reads the key, never sends HTTP requests', () => {
  for (const f of ['scripts/check-network.mjs', 'scripts/netcheck-lib.mjs']) {
    const src = readFileSync(f, 'utf8');
    for (const bad of ['SINOROUTER_API_KEY', 'process.env', 'fetch(', 'node:http', 'node:https', 'request(', 'authorization']) assert.equal(src.includes(bad), false, `${f} contains ${bad}`);
  }
});
