// M3-a parser fix: one leading <think> block + same-line code fences. Mock-only; no real request is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { parseJsonAnswer, validateAiPage, answerShape, ANSWER_SHAPES } from '../../shared/page-schema.js';
import { validatePlan } from '../../shared/plan-schema.js';
import { generateDraft } from '../../shared/draft-pipeline.js';
import { createApp, readConfig } from '../../backend/server.mjs';

const PAGE = { title: 'QuickFix Phone Repair', theme: 'midnight', blocks: [
  { type: 'Hero', props: { heading: 'QuickFix Phone Repair', text: 'Fast repairs.', buttonLabel: 'Get in touch', buttonLink: '#contact' } },
  { type: 'Contact', props: { heading: 'Contact', text: 'Ask us.', email: 'hello@example.com', phone: '' } }] };
const J = JSON.stringify(PAGE);
const F = '```';
const PLAN = { name: 'QuickFix', audience: 'Local phone owners', problem: 'Fast repairs.', features: ['Screens'], blocks: ['Hero', 'Contact'] };

test('ACCEPTED: plain, fenced (multi-line and same-line), one leading think block — all then pass the strict schema', () => {
  const accepted = {
    'plain compact JSON': J,
    'surrounding whitespace': `\n  ${J}  \n`,
    'multi-line ```json fence': `${F}json\n${J}\n${F}`,
    'same-line ```json fence': `${F}json${J}${F}`,
    'same-line fence with spaces': `${F}json ${J} ${F}`,
    'same-line fence, no language': `${F}${J}${F}`,
    'upper-case JSON label': `${F}JSON\n${J}\n${F}`,
    'empty think block + JSON': `<think>\n\n</think>\n\n${J}`,
    'think block with text + JSON': `<think>plan the sections</think>${J}`,
    'think block + same-line fence': `<think></think>\n${F}json${J}${F}`,
    'upper-case THINK tags': `<THINK></THINK>${J}`,
  };
  for (const [name, text] of Object.entries(accepted)) {
    const v = validateAiPage(text);
    assert.ok(v.ok, `${name}: ${v.errors}`);
    assert.deepEqual(v.page.blocks.map(b => b.type), ['Hero', 'Contact'], name);
  }
});

test('REJECTED: prose, multiple values, broken/unclosed JSON or fences, empty or extra think blocks', () => {
  const rejected = {
    'prose before JSON': `Here is the page: ${J}`,
    'prose after JSON': `${J}\nLet me know if you need changes.`,
    'prose before a fence': `Here you go:\n${F}json\n${J}\n${F}`,
    'text after a closed fence': `${F}json\n${J}\n${F}\nThanks!`,
    'two JSON objects': `${J}${J}`,
    'two JSON objects on two lines': `${J}\n${J}`,
    'two fences': `${F}json\n${J}\n${F}\n${F}json\n${J}\n${F}`,
    'broken JSON in a fence': `${F}json{"title": "x",${F}`,
    'truncated JSON': J.slice(0, -5),
    'unclosed fence': `${F}json\n${J}`,
    'fence closed only': `${J}${F}`,
    'other language fence': `${F}javascript\n${J}\n${F}`,
    'empty think block only': '<think>\n\n</think>',
    'think block with only text': '<think>thinking...</think>   ',
    'unclosed think block': `<think>${J}`,
    'two think blocks': `<think></think><think></think>${J}`,
    'think block in the middle': `Here:<think></think>${J}`,
    'think block after JSON': `${J}<think></think>`,
    'empty string': '',
    'only a fence': `${F}${F}`,
    'only json label fence': `${F}json${F}`,
  };
  for (const [name, text] of Object.entries(rejected)) {
    const v = validateAiPage(text);
    assert.equal(v.ok, false, name);
    assert.deepEqual(v.errors, ['Answer is not valid JSON'], `${name}: rejected at the JSON step`);
  }
});

test('unwrapping never bypasses the schema: HTML, unknown fields, bad types still rejected after a think block or fence', () => {
  const bad = [
    { ...PAGE, title: '<script>alert(1)</script>' },
    { ...PAGE, extra: 1 },
    { ...PAGE, blocks: [{ type: 'Script', props: {} }] },
    { ...PAGE, blocks: [{ type: 'Hero', props: { ...PAGE.blocks[0].props, buttonLink: 'javascript:alert(1)' } }] },
  ];
  for (const b of bad) for (const wrap of [x => `<think></think>${x}`, x => `${F}json${x}${F}`, x => `<think>x</think>${F}json\n${x}\n${F}`]) {
    const v = validateAiPage(wrap(JSON.stringify(b)));
    assert.equal(v.ok, false); assert.notDeepEqual(v.errors, ['Answer is not valid JSON'], 'reached the schema and failed there');
  }
  // non-object JSON after unwrapping is still refused
  assert.equal(validateAiPage(`${F}json"just a string"${F}`).ok, false);
  assert.equal(validateAiPage('<think></think>[]').ok, false);
});

test('size limits still apply to the whole raw answer, including any think block', () => {
  assert.equal(validateAiPage(`<think>${'x'.repeat(70000)}</think>${J}`).ok, false);
  assert.equal(validatePlan(`<think>${'x'.repeat(17000)}</think>${JSON.stringify(PLAN)}`).ok, false);
});

test('plans use the same parser: same-line fence and think block accepted, prose still rejected', () => {
  const P = JSON.stringify(PLAN);
  assert.ok(validatePlan(`${F}json${P}${F}`).ok);
  assert.ok(validatePlan(`<think>\n</think>\n${P}`).ok);
  assert.equal(validatePlan(`Plan: ${P}`).ok, false);
});

test('hostile inputs are processed quickly (linear string checks, no regular-expression backtracking)', () => {
  const nasty = [`${F}json\n${' \n'.repeat(30000)}`, `<think>${'<think>'.repeat(9000)}`, `${F}${'`'.repeat(60000)}`, `<think>${' '.repeat(60000)}</think>${' '.repeat(3000)}`];
  for (const n of nasty) { const t = Date.now(); parseJsonAnswer(n); assert.ok(Date.now() - t < 100, `took ${Date.now() - t} ms`); }
});

test('shape classifier returns only the six approved words', () => {
  const cases = { '': 'empty', '   ': 'empty', [J]: 'json', '[1]': 'json', [`${F}json${J}${F}`]: 'fence', '<think></think>{}': 'think', 'Here is it': 'prose', '"str"': 'other', '7': 'other', '<b>': 'other' };
  for (const [t, want] of Object.entries(cases)) assert.equal(answerShape(t), want, JSON.stringify(t));
  for (const t of [null, undefined, 42, {}, '\u0000x', 'é', '😀']) assert.ok(ANSWER_SHAPES.includes(answerShape(t)), String(t));
  assert.ok(Object.isFrozen(ANSWER_SHAPES));
});

test('pipeline: a failed answer reports shape + length (no text); a good answer reports none', async () => {
  const say = text => ({ name: 's', isRealAI: false, async complete() { return { text, finishReason: 'stop' }; } });
  const r = await generateDraft(say('Here is your page: {}'), { idea: 'A booking page for tutors', kind: 'booking' }, { maxAttempts: 1 });
  assert.equal(r.ok, false); assert.equal(r.shape, 'prose'); assert.equal(r.len, 21);
  assert.equal(JSON.stringify(r).includes('Here is your page'), false, 'result carries no answer text');
  const ok = await generateDraft(say(`${F}json${J}${F}`), { idea: 'A booking page for tutors', kind: 'booking' }, { maxAttempts: 1 });
  assert.equal(ok.ok, true); assert.equal(ok.shape, undefined);
});

// ---- backend + local mock SinoRouter ----
const TEST_KEY = 'TEST-ONLY-NOT-A-REAL-KEY-0123456789';
const IDEA = { idea: 'A booking page for a mobile phone repair shop', kind: 'booking', audience: 'Local phone owners', features: 'Screen repair' };
let mock, mockUrl, content = '', realFetch, outgoing = [];
before(async () => {
  realFetch = globalThis.fetch; globalThis.fetch = (u, ...a) => { if (!String(u).startsWith('http://127.0.0.1')) { outgoing.push(String(u)); return Promise.reject(new Error('blocked')); } return realFetch(u, ...a); };
  mock = createServer(async (q, r) => { for await (const _ of q) {} r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 592, completion_tokens: 207 } })); });
  await new Promise(x => mock.listen(0, '127.0.0.1', x)); mockUrl = `http://127.0.0.1:${mock.address().port}/v1`;
});
after(() => { mock.closeAllConnections?.(); mock.close(); globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'no external network'); });
async function live(fn) {
  const logs = [];
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: mockUrl, AI_DAILY_PER_CLIENT: '50', AI_MIN_RETRY_MS: '999999' }), { log: e => logs.push(JSON.stringify(e)) });
  const { port } = await app.listen(0);
  try { await fn(`http://127.0.0.1:${port}`, logs); } finally { await app.close(); }
}
const post = base => fetch(base + '/api/page-draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(IDEA) });

test('backend: the likely live answer shapes (same-line fence, empty think block) now succeed', () => live(async (base, logs) => {
  for (const c of [`${F}json${J}${F}`, `<think>\n\n</think>\n\n${J}`]) {
    content = c; const r = await post(base);
    assert.equal(r.status, 200, c.slice(0, 20)); assert.equal((await r.json()).page.title, 'QuickFix Phone Repair');
    const e = JSON.parse(logs.at(-1)); assert.equal(e.shape, null); assert.equal(e.len, null);
  }
}));

test('backend: a rejected answer logs only shape + length — never answer text, prompt, idea or key', () => live(async (base, logs) => {
  content = 'SECRETPROSE: here is your page {"title":"x"} and some private notes';
  const r = await post(base); const body = await r.text();
  assert.equal(r.status, 502); assert.equal(JSON.parse(body).error, 'invalid_output');
  const line = logs.at(-1), e = JSON.parse(line);
  assert.equal(e.shape, 'prose'); assert.equal(e.len, content.length); assert.equal(e.stop, 'no_time'); assert.equal(e.attempts, 1);
  assert.deepEqual(Object.keys(e).sort(), ['attempts', 'code', 'contactsCleared', 'finish', 'inTok', 'jsonAt', 'jsonIssue', 'len', 'ms', 'net', 'outTok', 'retryAt', 'retryIssue', 'retryKind', 'retryShape', 'shape', 'status', 'stop', 'task'], 'only the approved log fields');
  for (const s of ['SECRETPROSE', 'private notes', TEST_KEY, 'mobile phone repair', 'Local phone owners', 'small business web page', 'compact JSON']) {
    assert.equal(line.includes(s), false, `log must not contain "${s}"`);
    assert.equal(body.includes(s), false, `client response must not contain "${s}"`);
  }
}));
