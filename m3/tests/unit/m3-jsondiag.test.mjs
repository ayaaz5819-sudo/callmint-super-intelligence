// Content-free JSON-issue diagnostics. DIAGNOSTICS ONLY: the parser's acceptance rules are unchanged.
// Local mock only; no real request is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { jsonIssue, JSON_ISSUES, JSON_AT, validateAiPage, parseJsonAnswer } from '../../shared/page-schema.js';
import { validatePlan } from '../../shared/plan-schema.js';
import { generateDraft } from '../../shared/draft-pipeline.js';
import { createApp, readConfig } from '../../backend/server.mjs';

const PAGE = { title: 'QuickFix', theme: 'midnight', blocks: [{ type: 'Contact', props: { heading: 'Contact', text: 'Ask us.', email: 'hello@example.com', phone: '' } }] };
const J = JSON.stringify(PAGE);

test('each failure kind gets the right category word', () => {
  const cases = [
    [`${J}\nNote: edit as needed.`, 'trailing_text'], [`${J}\n\`\`\``, 'trailing_text'], [`${J}${J}`, 'trailing_text'],
    ['{"a":[1,2,],"b":1}', 'trailing_comma'], ['{"a":1,}', 'trailing_comma'],
    ["{'title':'x'}", 'bad_quotes'], ['{title:"x"}', 'bad_quotes'], ['{"a":1, b:2}', 'bad_quotes'],
    ['{"a":"line1\nline2"}', 'bad_string'], ['{"a":"tab\there"}', 'bad_string'], ['{"a":"x\\q"}', 'bad_string'],
    ['{"a":{"b":1}', 'unexpected_end'], ['{"a":"unterminated', 'unexpected_end'], [J.slice(0, -10), 'unexpected_end'],
    ['{"a":1 // comment\n}', 'other_syntax'], ['{"a":1 /* c */}', 'other_syntax'], ['{"a":NaN}', 'other_syntax'], ['{"a":1]', 'other_syntax'], ['<think>no end', 'other_syntax'], ['', 'other_syntax'],
  ];
  for (const [t, want] of cases) assert.equal(jsonIssue(t)?.issue, want, JSON.stringify(t).slice(0, 50));
});

test('valid JSON -> null; JSON values true/false/null in arrays are not mistaken for unquoted keys', () => {
  assert.equal(jsonIssue(J), null);
  assert.equal(jsonIssue(`\`\`\`json${J}\`\`\``), null);
  assert.equal(jsonIssue('{"a":[true,false,null],"b":{"c":true}}'), null);
  assert.equal(jsonIssue('[true, false, null,').issue, 'unexpected_end');
});

test('position is only start / middle / end; output never contains any of the input text', () => {
  assert.equal(jsonIssue("{'x':1" + ' '.repeat(200) + '}').at, 'start');
  assert.equal(jsonIssue(J + 'SECRET-TRAILING-NOTE').at, 'end');
  for (const t of ['{"SECRET":"a\nb"}', "{'SECRET':1}", '{"a":"SECRET" "b"}', 'SECRET prose', '{SECRET:1}']) {
    const r = jsonIssue(t);
    assert.ok(JSON_ISSUES.includes(r.issue) && JSON_AT.includes(r.at), t);
    assert.deepEqual(Object.keys(r).sort(), ['at', 'issue']);
    assert.equal(JSON.stringify(r).includes('SECRET'), false);
  }
  assert.ok(Object.isFrozen(JSON_ISSUES) && Object.isFrozen(JSON_AT));
});

test('diagnostics do not change acceptance: the same answers are still rejected, valid ones still accepted', () => {
  for (const t of [`${J}\nNote`, '{"a":1,}', "{'a':1}", '{"a":"x\ny"}', '{"a":1']) { assert.equal(parseJsonAnswer(t), undefined); assert.equal(validateAiPage(t).ok, false); }
  assert.ok(validateAiPage(J).ok); assert.ok(validateAiPage(`<think></think>\`\`\`json${J}\`\`\``).ok);
});

test('hostile inputs stay fast (single linear pass)', () => {
  for (const n of ['{'.repeat(60000), '"'.repeat(60000), `{"a":"${'\\\\'.repeat(30000)}`, `${'[1,'.repeat(20000)}`, "'".repeat(60000)]) {
    const t0 = Date.now(); jsonIssue(n); assert.ok(Date.now() - t0 < 150, `${Date.now() - t0} ms`);
  }
});

test('pipeline: issue reported only for "not valid JSON" failures; schema failures and successes carry none', async () => {
  const say = text => ({ name: 's', isRealAI: false, async complete() { return { text, finishReason: 'stop' }; } });
  const I = { idea: 'A booking page for tutors', kind: 'booking' };
  const a = await generateDraft(say(`${J}\nHope this helps!`), I, { maxAttempts: 1 });
  assert.equal(a.jsonIssue, 'trailing_text'); assert.equal(a.jsonAt, 'end');
  const b = await generateDraft(say(JSON.stringify({ ...PAGE, extra: 1 })), I, { maxAttempts: 1 });
  assert.equal(b.ok, false); assert.equal(b.jsonIssue, undefined, 'schema failure: not a JSON-syntax problem');
  const c = await generateDraft(say(J), I, { maxAttempts: 1 });
  assert.equal(c.ok, true); assert.equal(c.jsonIssue, undefined);
  assert.equal(validatePlan('{"name":"x",}').ok, false);
});

// ---- backend + local mock SinoRouter ----
const TEST_KEY = 'TEST-ONLY-NOT-A-REAL-KEY-0123456789';
let mock, url, content = '', realFetch, outgoing = [];
before(async () => {
  realFetch = globalThis.fetch; globalThis.fetch = (u, ...a) => { if (!String(u).startsWith('http://127.0.0.1')) { outgoing.push(String(u)); return Promise.reject(new Error('blocked')); } return realFetch(u, ...a); };
  mock = createServer(async (q, r) => { for await (const _ of q) {} r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 592, completion_tokens: 205 } })); });
  await new Promise(x => mock.listen(0, '127.0.0.1', x)); url = `http://127.0.0.1:${mock.address().port}/v1`;
});
after(() => { mock.closeAllConnections?.(); mock.close(); globalThis.fetch = realFetch; assert.deepEqual(outgoing, [], 'no external network'); });

test('backend log: jsonIssue/jsonAt are fixed words; no answer text, prompt, idea or key in the log or response', async () => {
  const logs = [];
  const app = createApp(readConfig({ AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: TEST_KEY, SINOROUTER_BASE_URL: url, AI_DAILY_PER_CLIENT: '50', AI_MIN_RETRY_MS: '999999' }), { log: e => logs.push(JSON.stringify(e)) });
  const { port } = await app.listen(0);
  try {
    assert.ok(J.includes('"phone":""}') && J.includes('Ask us.'), 'test data really contains the text being broken');
    for (const [c, want] of [[`${J}\nSECRET-NOTE: edit freely`, 'trailing_text'], [J.replace('"phone":""}', '"phone":"",}'), 'trailing_comma'], [J.replace('Ask us.', 'Ask\nSECRET'), 'bad_string']]) {
      content = c;
      const r = await fetch(`http://127.0.0.1:${port}/api/page-draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idea: 'A booking page for a mobile phone repair shop', kind: 'booking' }) });
      const body = await r.text(); const line = logs.at(-1); const e = JSON.parse(line);
      assert.equal(r.status, 502); assert.equal(e.jsonIssue, want, want); assert.ok(JSON_AT.includes(e.jsonAt)); assert.equal(e.shape, 'json');
      for (const s of ['SECRET', TEST_KEY, 'mobile phone repair', 'small business web page']) { assert.equal(line.includes(s), false, `log has ${s}`); assert.equal(body.includes(s), false, `response has ${s}`); }
    }
  } finally { await app.close(); }
});
