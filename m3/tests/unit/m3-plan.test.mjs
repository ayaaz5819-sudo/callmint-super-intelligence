import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { validatePlan, pageFollowsPlan } from '../../shared/plan-schema.js';
import { generatePlan, generateDraft } from '../../shared/draft-pipeline.js';
import { createFakeProvider, fakePlanAnswer } from '../../shared/fake-provider.js';
import { planFromIdea, seedFromPlan } from '../../src/seed.js';
import { validateUserPuckData } from '../../shared/page-schema.js';
import { requestAiPlan, requestAiDraft } from '../../src/ai-client.js';
import { createApp, readConfig } from '../../backend/server.mjs';

const INPUT = { idea: 'A booking page for home tutors', kind: 'booking', audience: 'Parents', features: 'Maths\nScience' };
const GOOD = { name: 'Tutor Hub', audience: 'Parents', problem: 'Booking a tutor is slow.', features: ['Maths', 'Science'], blocks: ['Hero', 'Features', 'Contact'] };
let realFetch, outgoing = [];
before(() => { realFetch = globalThis.fetch; globalThis.fetch = (u, ...a) => { if (!String(u).startsWith('http://127.0.0.1')) { outgoing.push(String(u)); return Promise.reject(new Error('blocked')); } return realFetch(u, ...a); }; });
after(() => { globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'no external network'); });

test('plan schema: valid plan passes; every field type, limit and section rule enforced', () => {
  assert.ok(validatePlan(GOOD).ok);
  const bad = o => validatePlan({ ...GOOD, ...o }).ok;
  for (const o of [{ name: 5 }, { name: '' }, { name: 'x'.repeat(61) }, { audience: 'x'.repeat(161) }, { problem: 'x'.repeat(301) },
    { features: 'x' }, { features: Array(7).fill('a') }, { features: ['x'.repeat(81)] }, { blocks: [] }, { blocks: ['Hero', 'Hero'] },
    { blocks: ['Hero', 'Script'] }, { blocks: Array(7).fill('Hero') }, { blocks: 'Hero' }, { extra: 1 }]) assert.equal(bad(o), false, JSON.stringify(o).slice(0, 60));
  for (const a of ['<script>x</script>', '<img src=x onerror=alert(1)>', 'go javascript:alert(1)', 'x onclick= y', 'nul\u0000']) {
    assert.equal(bad({ name: a }), false, a); assert.equal(bad({ features: [a] }), false, a); assert.equal(bad({ problem: a }), false, a);
  }
  assert.ok(bad({ name: 'Tom & Jerry <3' }), 'harmless symbols allowed');
  assert.equal(validatePlan('not json').ok, false); assert.equal(validatePlan('x'.repeat(17000)).ok, false);
  assert.ok(validatePlan('```json\n' + JSON.stringify(GOOD) + '\n```').ok);
});

test('template plan (fallback) is always valid for every idea type and strips markup-like text', () => {
  for (const kind of ['landing', 'booking', 'directory', 'calculator', 'other']) assert.ok(validatePlan(planFromIdea({ ...INPUT, kind })).ok, kind);
  const p = planFromIdea({ idea: 'My <b>bold</b> idea here', audience: '<i>x</i>', features: '<script>a</script>', kind: 'landing' });
  assert.ok(validatePlan(p).ok);
});

test('page from plan (template fallback) follows plan order and is a valid editor page', () => {
  const d = seedFromPlan({ ...GOOD, blocks: ['Contact', 'Pricing', 'Hero'] });
  assert.deepEqual(d.content.map(b => b.type), ['Contact', 'Pricing', 'Hero']);
  assert.equal(d.root.props.title, 'Tutor Hub');
  assert.ok(validateUserPuckData(d).ok);
});

test('pipeline: fake plan scenarios — valid and fixable pass, every bad one rejected after one retry', async () => {
  assert.ok((await generatePlan(createFakeProvider(), INPUT)).ok);
  const fix = createFakeProvider({ scenario: 'fixable' }); const r = await generatePlan(fix, INPUT);
  assert.equal(r.ok, true); assert.equal(r.attempts, 2);
  for (const s of ['malformed', 'oversized', 'html', 'badtype', 'badlink', 'toomany', 'unknownblock']) {
    const p = createFakeProvider({ scenario: s }); const x = await generatePlan(p, INPUT);
    assert.equal(x.ok, false, s); assert.equal(x.code, 'invalid_output', s); assert.equal(p.calls, 2, s);
  }
});

test('pipeline: page must follow the approved plan exactly (sections and order), else rejected', async () => {
  const plan = { ...GOOD, blocks: ['Hero', 'Contact', 'Pricing'] };
  const ok = await generateDraft(createFakeProvider(), { ...INPUT, plan });
  assert.ok(ok.ok); assert.deepEqual(ok.page.blocks.map(b => b.type), plan.blocks); assert.equal(ok.page.title, 'Tutor Hub');
  const wrongOrder = { title: 'x', theme: 'midnight', blocks: ok.page.blocks.slice().reverse() };
  const liar = { name: 'liar', isRealAI: false, calls: 0, async complete() { this.calls++; return { text: JSON.stringify(wrongOrder) }; } };
  const r = await generateDraft(liar, { ...INPUT, plan });
  assert.equal(r.ok, false); assert.equal(r.code, 'invalid_output'); assert.match(r.errors[0], /exactly these sections/); assert.equal(liar.calls, 2);
  assert.equal(pageFollowsPlan(ok.page, plan), true);
});

async function withApp(env, fn) {
  const app = createApp(readConfig({ PROVIDER_TIMEOUT_MS: '500', AI_DAILY_PER_CLIENT: '100', ...env }));
  const { port } = await app.listen(0);
  try { await fn(`http://127.0.0.1:${port}`); } finally { await app.close(); }
}
const post = (base, path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('backend /api/plan: valid plan; bad plans 502; error 502; slow 504; same input checks as page-draft', () => withApp({}, async base => {
  const r = await post(base, '/api/plan', INPUT); const b = await r.json();
  assert.equal(r.status, 200); assert.deepEqual(b.plan, fakePlanAnswer(INPUT)); assert.equal(b.page, undefined); assert.equal(b.isRealAI, false);
  for (const s of ['malformed', 'html', 'toomany', 'unknownblock']) assert.equal((await post(base, '/api/plan', { ...INPUT, testScenario: s })).status, 502, s);
  assert.equal((await post(base, '/api/plan', { ...INPUT, testScenario: 'error' })).status, 502);
  assert.equal((await post(base, '/api/plan', { ...INPUT, testScenario: 'slow' })).status, 504);
  assert.equal((await post(base, '/api/plan', { ...INPUT, idea: 'short' })).status, 400);
  assert.equal((await fetch(base + '/api/plan')).status, 405);
}));

test('backend /api/page-draft with plan: follows plan; an invalid plan is refused before any provider call', () => withApp({}, async base => {
  const plan = { ...GOOD, blocks: ['Hero', 'Pricing', 'Contact'] };
  const b = await (await post(base, '/api/page-draft', { ...INPUT, plan })).json();
  assert.deepEqual(b.page.blocks.map(x => x.type), plan.blocks);
  const bad = await post(base, '/api/page-draft', { ...INPUT, plan: { ...plan, name: '<script>x</script>' } });
  assert.equal(bad.status, 400); assert.match((await bad.json()).message, /plan:/);
}));

test('plan + page both count toward the same daily limit (5 by default)', () => withApp({ AI_DAILY_PER_CLIENT: '2' }, async base => {
  assert.equal((await post(base, '/api/plan', INPUT)).status, 200);
  assert.equal((await post(base, '/api/page-draft', { ...INPUT, plan: GOOD })).status, 200);
  assert.equal((await post(base, '/api/plan', INPUT)).status, 429);
}));

test('browser client: plan re-checked in the browser; page that ignores the plan is rejected', async () => {
  const reply = body => async () => ({ ok: true, status: 200, json: async () => body });
  assert.ok((await requestAiPlan(INPUT, { transport: 'http', fetchImpl: reply({ ok: true, plan: GOOD }) })).ok);
  assert.equal((await requestAiPlan(INPUT, { transport: 'http', fetchImpl: reply({ ok: true, plan: { ...GOOD, name: '<b>x</b>' } }) })).error, 'invalid_output');
  const page = (await generateDraft(createFakeProvider(), { ...INPUT, plan: GOOD })).page;
  const other = { ...GOOD, blocks: ['Contact', 'Hero', 'Features'] };
  assert.equal((await requestAiDraft({ ...INPUT, plan: other }, { transport: 'http', fetchImpl: reply({ ok: true, page }) })).error, 'invalid_output');
  assert.ok((await requestAiDraft({ ...INPUT, plan: GOOD }, { transport: 'http', fetchImpl: reply({ ok: true, page }) })).ok);
  assert.equal((await requestAiPlan(INPUT, { transport: 'inline-demo', scenario: 'html' })).error, 'invalid_output');
});

test('SinoRouter adapter sends the approved plan to the model (fake local server)', async () => {
  let seen;
  const srv = createServer(async (q, r) => { let raw = ''; for await (const c of q) raw += c; seen = JSON.parse(raw); r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(GOOD) } }], usage: {} })); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    await withApp({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: 'TEST-ONLY-NOT-A-REAL-KEY-0123456789', SINOROUTER_BASE_URL: `http://127.0.0.1:${srv.address().port}/v1` }, async base => {
      const r = await post(base, '/api/plan', INPUT); assert.equal(r.status, 200);
      assert.match(seen.messages[0].content, /plan a small business web page/);
      await post(base, '/api/page-draft', { ...INPUT, plan: GOOD });
      assert.match(seen.messages[1].content, /Approved plan \(JSON\)/); assert.match(seen.messages[1].content, /Tutor Hub/);
    });
  } finally { srv.close(); }
});
