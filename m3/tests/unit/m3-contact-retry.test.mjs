// Contact-details neutralizer + first-failure retry diagnostics. Local mocks only; no real request is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { neutralizeContacts, PLACEHOLDER_EMAIL, validateAiPage } from '../../shared/page-schema.js';
import { generateDraft, FAIL_KINDS } from '../../shared/draft-pipeline.js';
import { requestAiDraft } from '../../src/ai-client.js';
import { createApp, readConfig } from '../../backend/server.mjs';

const INVENTED = { title: 'HomeClean', theme: 'midnight', blocks: [
  { type: 'Hero', props: { heading: 'Trusted Cleaning', text: 'We clean.', buttonLabel: 'Email us', buttonLink: 'mailto:owner@realshop.si' } },
  { type: 'BookingForm', props: { heading: 'Book', text: 'Pick a day.', email: 'bookings@realshop.si', services: 'Deep cleaning', buttonLabel: 'Send' } },
  { type: 'Contact', props: { heading: 'Contact', text: 'Ask us.', email: 'info@realshop.si', phone: '+386 1 234 5678' } }] };
const J = JSON.stringify(INVENTED);
const PLAN = { name: 'HomeClean', audience: 'Families', problem: 'Hard to find cleaners.', features: ['Deep cleaning'], blocks: ['Hero', 'BookingForm', 'Contact'] };
const I = { idea: 'A booking page for a home cleaning business', kind: 'booking', plan: PLAN };

test('neutralizer: phones cleared, emails and mailto links set to the placeholder, everything else untouched, idempotent', () => {
  const { page, cleared } = neutralizeContacts(INVENTED);
  assert.equal(cleared, 4, 'hero mailto + booking email + contact email + contact phone');
  assert.equal(page.blocks[2].props.phone, '');
  assert.equal(page.blocks[2].props.email, PLACEHOLDER_EMAIL);
  assert.equal(page.blocks[1].props.email, PLACEHOLDER_EMAIL);
  assert.equal(page.blocks[0].props.buttonLink, `mailto:${PLACEHOLDER_EMAIL}`);
  assert.equal(page.blocks[0].props.heading, 'Trusted Cleaning'); assert.equal(page.blocks[1].props.services, 'Deep cleaning');
  assert.equal(INVENTED.blocks[2].props.phone, '+386 1 234 5678', 'input object not mutated');
  assert.ok(validateAiPage(page).ok, 'result still passes the strict schema');
  assert.equal(neutralizeContacts(page).cleared, 0, 'second pass changes nothing');
  const hash = neutralizeContacts({ ...INVENTED, blocks: [{ type: 'Hero', props: { ...INVENTED.blocks[0].props, buttonLink: '#booking' } }] });
  assert.equal(hash.page.blocks[0].props.buttonLink, '#booking', '#section links kept');
});

test('pipeline: invented contacts from the AI never survive; count reported', async () => {
  const say = text => ({ name: 's', isRealAI: true, async complete() { return { text, finishReason: 'stop' }; } });
  const r = await generateDraft(say(J), I, { maxAttempts: 1 });
  assert.equal(r.ok, true); assert.equal(r.contactsCleared, 4);
  assert.equal(r.page.blocks[2].props.phone, ''); assert.equal(JSON.stringify(r.page).includes('realshop'), false);
});

test('browser: a backend that sends invented contacts is cleaned again in the browser', async () => {
  const reply = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, provider: 'sinorouter', isRealAI: true, page: INVENTED }) });
  const r = await requestAiDraft(I, { transport: 'http', fetchImpl: reply });
  assert.equal(r.ok, true);
  const contact = r.data.content.find(b => b.type === 'Contact').props;
  assert.equal(contact.phone, ''); assert.equal(contact.email, PLACEHOLDER_EMAIL);
  assert.equal(JSON.stringify(r.data).includes('realshop'), false);
});

test('retry diagnostics: the FIRST failure is recorded when a retry succeeds (not_json / schema / plan_order)', async () => {
  const seq = answers => ({ name: 's', isRealAI: true, n: 0, async complete() { return { text: answers[this.n++], finishReason: 'stop' }; } });
  const a = await generateDraft(seq([`${J}\nNote: edit as needed.`, J]), I);
  assert.equal(a.ok, true); assert.equal(a.attempts, 2);
  assert.deepEqual([a.retryKind, a.retryShape, a.retryIssue, a.retryAt], ['not_json', 'json', 'trailing_text', 'end']);
  const b = await generateDraft(seq([JSON.stringify({ ...INVENTED, extra: 1 }), J]), I);
  assert.deepEqual([b.retryKind, b.retryShape, b.retryIssue], ['schema', 'json', undefined]);
  const wrongOrder = JSON.stringify({ ...INVENTED, blocks: [...INVENTED.blocks].reverse() });
  const c = await generateDraft(seq([wrongOrder, J]), I);
  assert.equal(c.retryKind, 'plan_order');
  const d = await generateDraft(seq([J]), I);
  assert.equal(d.retryKind, undefined, 'no retry, no retry fields');
  assert.ok(Object.isFrozen(FAIL_KINDS));
});

// ---- backend + local mock SinoRouter ----
const TEST_KEY = 'TEST-ONLY-NOT-A-REAL-KEY-0123456789';
let mock, url, answers = [], n = 0, realFetch, outgoing = [];
before(async () => {
  realFetch = globalThis.fetch; globalThis.fetch = (u, ...x) => { if (!String(u).startsWith('http://127.0.0.1')) { outgoing.push(String(u)); return Promise.reject(new Error('blocked')); } return realFetch(u, ...x); };
  mock = createServer(async (q, r) => { for await (const _ of q) {} const content = answers[Math.min(n++, answers.length - 1)]; r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 650, completion_tokens: 260 } })); });
  await new Promise(x => mock.listen(0, '127.0.0.1', x)); url = `http://127.0.0.1:${mock.address().port}/v1`;
});
after(() => { mock.closeAllConnections?.(); mock.close(); globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'no external network'); });

test('backend: rescued retry logs first-failure words + contactsCleared; response has no invented contacts; nothing secret logged', async () => {
  const logs = [];
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: url, AI_DAILY_PER_CLIENT: '50', PROVIDER_TIMEOUT_MS: '20000', AI_MIN_RETRY_MS: '1000' }), { log: e => logs.push(JSON.stringify(e)) });
  const { port } = await app.listen(0);
  try {
    answers = [`${J}\nSECRET-NOTE: edit freely`, J]; n = 0;
    const r = await fetch(`http://127.0.0.1:${port}/api/page-draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(I) });
    const body = await r.text(); const line = logs.at(-1); const e = JSON.parse(line);
    assert.equal(r.status, 200); assert.equal(e.attempts, 2);
    assert.deepEqual([e.retryKind, e.retryShape, e.retryIssue, e.retryAt, e.contactsCleared], ['not_json', 'json', 'trailing_text', 'end', 4]);
    assert.equal(body.includes('+386'), false); assert.equal(body.includes('realshop'), false);
    for (const s of ['SECRET', TEST_KEY, 'home cleaning business', 'realshop', '+386']) assert.equal(line.includes(s), false, `log has ${s}`);
  } finally { await app.close(); }
});
