// M3-b: /api/blueprint, its checks, and the local-only cross-origin permission. Fake provider only: no network, no cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBlueprintInput } from '../../shared/blueprint-input.js';
import { validateBlueprint, BLUEPRINT_SECTIONS } from '../../shared/blueprint-schema.js';
import { generateBlueprint } from '../../shared/draft-pipeline.js';
import { createFakeProvider, fakeBlueprintAnswer } from '../../shared/fake-provider.js';
import { createSinoRouterProvider } from '../../backend/providers/sinorouter.mjs';
import { createApp, readConfig } from '../../backend/server.mjs';

const A = { idea: 'A booking page for home tutors', kind: 'app', users: 'Independent tutors', problem: 'They lose time chasing payments', features: 'Booking page\nReminders\nPayments\nCalendar' };
const SITE = 'http://127.0.0.1:8080';

test('input: accepts the website answers; rejects short, long, wrong type, unknown kind, control characters', () => {
  const ok = validateBlueprintInput(A); assert.equal(ok.ok, true); assert.equal(ok.input.audience, A.users);
  for (const bad of [{ ...A, idea: 'ab' }, { ...A, problem: 'x'.repeat(401) }, { ...A, users: 5 }, { ...A, kind: 'casino' }, { ...A, features: 'a\u0007bcd' }, null, []])
    assert.equal(validateBlueprintInput(bad).ok, false, JSON.stringify(bad)?.slice(0, 60));
});
test('schema: valid answer -> 7 sections in the website order; rejects HTML, javascript:, extra field, missing/too many/long items, non-JSON', () => {
  const v = validateBlueprint('```json\n' + JSON.stringify(fakeBlueprintAnswer(validateBlueprintInput(A).input)) + '\n```');
  assert.equal(v.ok, true); assert.deepEqual(v.blueprint.sections.map(s => s.title), BLUEPRINT_SECTIONS.map(s => s[1]));
  const good = fakeBlueprintAnswer(validateBlueprintInput(A).input);
  for (const bad of [{ ...good, users: ['<b>x</b>'] }, { ...good, users: ['go javascript:alert(1)'] }, { ...good, extra: ['x'] }, { ...good, scope: [] },
    { ...good, roadmap: Array(7).fill('x') }, { ...good, journey: ['x'.repeat(241)] }, { ...good, problem: 'text' }])
    assert.equal(validateBlueprint(bad).ok, false);
  assert.equal(validateBlueprint('Sure! {"problem": [').ok, false);
  assert.equal(validateBlueprint('x'.repeat(20000)).ok, false);
});
test('pipeline: valid, fixable (one retry), and every bad fake scenario is rejected', async () => {
  const input = validateBlueprintInput(A).input;
  const ok = await generateBlueprint(createFakeProvider(), input); assert.equal(ok.ok, true); assert.equal(ok.attempts, 1); assert.equal(ok.blueprint.sections.length, 7);
  const fix = await generateBlueprint(createFakeProvider({ scenario: 'fixable' }), input); assert.equal(fix.ok, true); assert.equal(fix.attempts, 2);
  for (const s of ['malformed', 'oversized', 'html', 'badtype', 'badlink', 'toomany', 'unknownblock']) {
    const r = await generateBlueprint(createFakeProvider({ scenario: s }), input); assert.equal(r.ok, false, s); assert.equal(r.code, 'invalid_output', s);
  }
  const err = await generateBlueprint(createFakeProvider({ scenario: 'error' }), input); assert.equal(err.code, 'provider_error');
});
test('real-provider request: blueprint adds "problem"; plan/page requests are byte-identical to before (no network: fake fetch)', async () => {
  const bodies = [];
  const fetchImpl = async (url, o) => { bodies.push(JSON.parse(o.body)); return new Response(JSON.stringify({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }], usage: {} }), { status: 200 }); };
  const p = createSinoRouterProvider({ apiKey: 'test-key-not-real-0123456789', fetchImpl });
  await p.complete({ instructions: 'x', input: validateBlueprintInput(A).input });
  await p.complete({ instructions: 'x', input: { idea: A.idea, kind: 'landing', audience: 'people', features: 'a' } });
  assert.match(bodies[0].messages[1].content, /"problem":"They lose time chasing payments"/);
  assert.equal(bodies[1].messages[1].content, 'Idea details (JSON):\n{"idea":"A booking page for home tutors","kind":"landing","audience":"people","features":"a"}');
});

async function withServer(env, fn) {
  const app = createApp(readConfig({ ...env }));
  const a = await app.listen(0); const base = `http://127.0.0.1:${a.port}`;
  try { await fn(base); } finally { await app.close(); }
}
const post = (base, body, origin = SITE) => fetch(base + '/api/blueprint', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });

test('endpoint: POST /api/blueprint (fake) returns 7 sections, isRealAI false, and the site origin is allowed to read it', async () => withServer({}, async base => {
  const r = await post(base, A); const d = await r.json();
  assert.equal(r.status, 200); assert.equal(d.ok, true); assert.equal(d.isRealAI, false); assert.equal(d.blueprint.sections.length, 7);
  assert.equal(r.headers.get('access-control-allow-origin'), SITE);
  assert.equal(JSON.stringify(d).includes('test-key'), false);
}));
test('cross-origin: preflight allowed only for the local site on /api/health and /api/blueprint; other origins and paths refused', async () => withServer({}, async base => {
  const pre = (path, origin) => fetch(base + path, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  const ok = await pre('/api/blueprint', SITE);
  assert.equal(ok.status, 204); assert.equal(ok.headers.get('access-control-allow-origin'), SITE); assert.equal(ok.headers.get('access-control-allow-methods'), 'POST');
  assert.equal((await pre('/api/plan', SITE)).status, 403, 'the site may not call /api/plan');
  assert.equal((await pre('/api/page-draft', SITE)).status, 403);
  for (const o of ['https://callmint.si', 'http://evil.example', 'http://127.0.0.1:9999', 'null']) {
    const r = await pre('/api/blueprint', o); assert.equal(r.status, 403, o); assert.equal(r.headers.get('access-control-allow-origin'), null, o);
  }
  assert.equal((await post(base, A, 'https://callmint.si')).status, 403, 'a hosted origin cannot use the local backend');
}));
test('cross-origin setting cannot be widened to a non-local origin', () => {
  const c = readConfig({ CORS_ORIGINS: 'https://callmint.si,*,http://127.0.0.1:8080,http://192.168.1.5:8080' });
  assert.deepEqual(c.corsOrigins, ['http://127.0.0.1:8080']);
});
test('guards reused: bad input 400, daily per-client limit 429, timeout 504, switched off 503', async () => {
  await withServer({ AI_DAILY_PER_CLIENT: '1' }, async base => {
    assert.equal((await post(base, { ...A, idea: 'ab' })).status, 400);
    assert.equal((await post(base, A)).status, 200);
    const lim = await post(base, A); assert.equal(lim.status, 429); assert.equal((await lim.json()).error, 'rate_limited');
  });
  await withServer({ PROVIDER_TIMEOUT_MS: '300' }, async base => {
    const r = await post(base, { ...A, testScenario: 'slow' }); assert.equal(r.status, 504); assert.equal((await r.json()).error, 'timeout');
  });
  await withServer({ AI_ENABLED: 'false' }, async base => { assert.equal((await post(base, A)).status, 503); });
});
