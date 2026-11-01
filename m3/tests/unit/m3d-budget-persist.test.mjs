// M3-d: the spending record survives a restart. Fake provider only: no network, no cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, statSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { createBudget, createFileStore } from '../../backend/budget.mjs';
import { createApp, readConfig } from '../../backend/server.mjs';
const tmp = () => join(mkdtempSync(join(tmpdir(), 'cm-budget-')), 'budget.json');
const PRICE = { usdPerMInput: 1, usdPerMOutput: 1, estInputTokens: 1000, maxOutputTokens: 1000 };   // worst case = (2000 + 4000) / 1e6 = $0.006
const day = d => () => new Date(d + 'T12:00:00Z');

test('spend and per-address counts survive a restart; real cost replaces the reservation on disk', () => {
  const f = tmp();
  const a = createBudget({ ...PRICE, dailyUsd: 1, monthlyUsd: 1, perClientDaily: 2, now: day('2026-10-28'), store: createFileStore(f) });
  const r = a.reserve('1.2.3.4'); assert.equal(r.ok, true); a.settle(r, { inputTokens: 500, outputTokens: 500 });
  assert.equal(a.snapshot().daySpend.toFixed(6), '0.001000');
  const b = createBudget({ ...PRICE, dailyUsd: 1, monthlyUsd: 1, perClientDaily: 2, now: day('2026-10-28'), store: createFileStore(f) });
  assert.equal(b.snapshot().daySpend.toFixed(6), '0.001000', 'restart keeps the day total');
  assert.equal(b.snapshot().monthSpend.toFixed(6), '0.001000', 'restart keeps the month total');
  assert.equal(b.reserve('1.2.3.4').ok, true); assert.equal(b.reserve('1.2.3.4').code, 'rate_limited', 'per-address count kept across restart');
});
test('caps still bite after a restart: a nearly spent day stays nearly spent', () => {
  const f = tmp(), opt = { ...PRICE, dailyUsd: 0.01, monthlyUsd: 1, now: day('2026-10-28') };
  const a = createBudget({ ...opt, store: createFileStore(f) }); const r = a.reserve('x'); a.settle(r, { inputTokens: 3000, outputTokens: 3000 });   // $0.006 real
  const b = createBudget({ ...opt, store: createFileStore(f) });
  assert.equal(b.reserve('y').code, 'budget_exhausted', '0.006 spent + 0.006 worst case > 0.01 daily cap');
});
test('a new day and a new month still reset as before', () => {
  const f = tmp(); let now = day('2026-10-31');
  const a = createBudget({ ...PRICE, perClientDaily: 1, now: () => now(), store: createFileStore(f) }); a.settle(a.reserve('x'), { inputTokens: 1000, outputTokens: 1000 });
  now = day('2026-11-01');
  const b = createBudget({ ...PRICE, perClientDaily: 1, now: () => now(), store: createFileStore(f) });
  assert.deepEqual([b.snapshot().daySpend, b.snapshot().monthSpend, b.reserve('x').ok], [0, 0, true]);
});
test('a damaged or unreadable record stops start-up (AI never runs with a lost record); a missing file is a fresh start', () => {
  for (const bad of ['{not json', '[]', JSON.stringify({ v: 1, dayKey: 'x', monthKey: '', daySpend: 0, monthSpend: 0, perClient: {} }), JSON.stringify({ v: 1, dayKey: '', monthKey: '', daySpend: -1, monthSpend: 0, perClient: {} }), JSON.stringify({ v: 1, dayKey: '', monthKey: '', daySpend: 0, monthSpend: 0, perClient: { a: 1.5 } })]) {
    const f = tmp(); writeFileSync(f, bad);
    assert.throws(() => createBudget({ store: createFileStore(f) }), /damaged/, bad);
    assert.throws(() => createApp(readConfig({ AI_BUDGET_FILE: f })), /damaged/, 'server refuses to start: ' + bad);
  }
  assert.equal(createBudget({ store: createFileStore(tmp()) }).snapshot().daySpend, 0);
});
test('if the record cannot be saved, the call is refused and nothing is counted', () => {
  let fail = false; const store = { load: () => null, save: () => { if (fail) throw new Error('disk full'); } };
  const b = createBudget({ ...PRICE, dailyUsd: 1, store });
  fail = true; const r = b.reserve('x');
  assert.deepEqual([r.ok, r.code], [false, 'budget_exhausted']); assert.equal(b.snapshot().daySpend, 0); assert.equal(b.snapshot().clients, 0);
  fail = false; assert.equal(b.reserve('x').ok, true);
});
test('file is private (0600), written atomically (no temp files left), and real AI saves outside the project by default', () => {
  const f = tmp(); const b = createBudget({ store: createFileStore(f) }); b.reserve('x');
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(join(f, '..')).filter(n => n.endsWith('.tmp')), []);
  assert.equal(JSON.parse(readFileSync(f, 'utf8')).v, 1);
  const saved = process.env.AI_PROVIDER; process.env.AI_PROVIDER = 'sinorouter';
  try { assert.equal(readConfig().budgetFile, join(homedir(), '.callmint-m3', 'budget.json'), 'real start-up: on by default, outside the project'); }
  finally { if (saved === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = saved; }
  assert.equal(readConfig({ AI_PROVIDER: 'sinorouter' }).budgetFile, '', 'tests passing their own settings never touch the real record');
  assert.equal(readConfig({}).budgetFile, '', 'fake mode: off unless asked (existing tests unaffected)');
  assert.equal(readConfig({ AI_BUDGET_FILE: '/tmp/x.json' }).budgetFile, '/tmp/x.json');
});
test('server end to end (fake): the daily per-address limit still applies after the backend restarts', async () => {
  const f = tmp(), env = { AI_BUDGET_FILE: f, AI_DAILY_PER_CLIENT: '1' };
  const body = JSON.stringify({ idea: 'A booking page for home tutors', kind: 'app', users: 'Independent tutors', problem: 'They lose time chasing payments', features: 'Booking page\nReminders' });
  const call = async () => { const app = createApp(readConfig(env)); const a = await app.listen(0);
    try { return (await fetch(`http://127.0.0.1:${a.port}/api/blueprint`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status; } finally { await app.close(); } };
  assert.equal(await call(), 200, 'first request allowed');
  assert.equal(await call(), 429, 'after a restart, the same address is still at its daily limit');
  assert.equal(existsSync(f), true);
});
