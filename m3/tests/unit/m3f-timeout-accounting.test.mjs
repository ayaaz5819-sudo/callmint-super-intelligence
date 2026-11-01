// M3-f: timeout accounting and the 55 s real-AI limit. Fake provider and fake fetch only: no network, no cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBudget, createFileStore } from '../../backend/budget.mjs';
import { createApp, readConfig } from '../../backend/server.mjs';
const P = { usdPerMInput: 1, usdPerMOutput: 1, estInputTokens: 1000, maxOutputTokens: 1000, dailyUsd: 1, monthlyUsd: 1, perClientDaily: 50 };   // worst = (2000 + 4000) / 1e6 = $0.006
test('a timed-out call is charged a cautious estimate, not $0 and not more than reserved; the record is saved', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'cm-m3f-')), 'b.json'); const b = createBudget({ ...P, store: createFileStore(f) });
  const r = b.reserve('x'); assert.equal(r.worst.toFixed(6), '0.006000');
  const charged = b.settleTimedOut(r, {}, 1);
  assert.equal(charged.toFixed(6), '0.003000', 'one unknown attempt: 1000 input + 2 x 1000 output');
  assert.equal(b.snapshot().daySpend.toFixed(6), '0.003000');
  assert.equal(createBudget({ ...P, store: createFileStore(f) }).snapshot().daySpend.toFixed(6), '0.003000', 'saved across a restart');
  const r2 = b.reserve('x'); b.settleTimedOut(r2, { inputTokens: 1000, outputTokens: 4000 }, 1);   // known first attempt + unknown second: capped at the reservation
  assert.equal(b.snapshot().daySpend.toFixed(6), '0.009000', 'never more than the reservation');
  const r3 = b.reserve('x'); b.settleTimedOut(r3, {}, 0); assert.equal(b.snapshot().daySpend.toFixed(6), '0.009000', 'timed out before any attempt: $0');
});
test('timeouts never pile up or block for good: reservations are always settled, and a new day starts clean', () => {
  let now = new Date('2026-10-28T12:00:00Z'); const b = createBudget({ ...P, dailyUsd: 0.05, now: () => now });
  for (let i = 0; i < 12; i++) { const r = b.reserve('x'); assert.equal(r.ok, true, 'request ' + i); b.settleTimedOut(r, {}, 1); }
  assert.equal(b.snapshot().daySpend.toFixed(6), '0.036000', '12 timeouts x $0.003, not 12 x $0.006 worst case');
  assert.equal(b.reserve('y').ok, true, 'room left: reservations were released down to the estimate');
  now = new Date('2026-10-29T12:00:00Z'); assert.equal(b.snapshot().daySpend, 0, 'next day resets as before');
});
test('server: real-AI limit is 55 s (below the browser 60 s), fake stays 20 s; a timed-out request is charged, not freed', async () => {
  assert.equal(readConfig({ AI_PROVIDER: 'sinorouter' }).timeoutMs, 55000); assert.equal(readConfig({ AI_PROVIDER: 'sinorouter' }).minRetryMs, 22000);
  assert.equal(readConfig({}).timeoutMs, 20000); assert.equal(readConfig({ PROVIDER_TIMEOUT_MS: '30000' }).timeoutMs, 30000, 'override still works');
  const { createServer } = await import('node:http');
  const silent = createServer(() => { /* never answers: the backend must time out */ }); await new Promise(ok => silent.listen(0, '127.0.0.1', ok));
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: 'TEST-ONLY-NOT-A-REAL-KEY-0123456789', PROVIDER_TIMEOUT_MS: '300',
    SINOROUTER_BASE_URL: `http://127.0.0.1:${silent.address().port}/v1` }));
  const a = await app.listen(0);
  try {
    const body = JSON.stringify({ idea: 'A booking page for home tutors', kind: 'app', users: 'Independent tutors', problem: 'They lose time chasing payments', features: 'Booking page\nReminders' });
    const res = await fetch(`http://127.0.0.1:${a.port}/api/blueprint`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(res.status, 504); assert.equal((await res.json()).error, 'timeout');
    const s = app.budget.snapshot();
    assert.ok(s.daySpend > 0, 'charged an estimate, not $0 (got ' + s.daySpend + ')');
  } finally { await app.close(); silent.closeAllConnections?.(); silent.close(); }
});
