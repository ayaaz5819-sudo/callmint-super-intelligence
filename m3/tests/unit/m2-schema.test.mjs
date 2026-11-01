import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateAiPage, validateUserPuckData, aiPageToPuck, parseJsonAnswer, MAX_BLOCKS } from '../../shared/page-schema.js';
import { createFakeProvider } from '../../shared/fake-provider.js';
import { seedFromIdea, DEFAULT_INPUT } from '../../src/seed.js';

const INPUT = { idea: 'A booking page for home tutors', kind: 'booking', audience: 'Parents', features: 'Maths\nScience' };
const good = async () => JSON.parse(parseJsonAnswer((await createFakeProvider().complete({ input: INPUT })).text) ? JSON.stringify(parseJsonAnswer((await createFakeProvider().complete({ input: INPUT })).text)) : 'null');
const withHero = (page, props) => ({ ...page, blocks: [{ type: 'Hero', props: { ...page.blocks[0].props, ...props } }] });

test('valid fake answer passes and converts to editor data with unique ids', async () => {
  const p = await good();
  const v = validateAiPage(p); assert.ok(v.ok, JSON.stringify(v.errors));
  const d = aiPageToPuck(v.page);
  assert.deepEqual(d.content.map(b => b.type), ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact']);
  assert.equal(new Set(d.content.map(b => b.props.id)).size, d.content.length);
  assert.ok(validateUserPuckData(d).ok, 'AI data is also a valid editor page');
});
test('field types: wrong types rejected', async () => {
  const p = await good();
  for (const bad of [{ heading: 7 }, { heading: null }, { heading: ['x'] }, { buttonLink: {} }]) assert.equal(validateAiPage(withHero(p, bad)).ok, false, JSON.stringify(bad));
  assert.equal(validateAiPage({ ...p, blocks: [{ type: 'Features', props: { heading: 'x', items: 'no' } }] }).ok, false);
  assert.equal(validateAiPage({ ...p, theme: 'neon' }).ok, false);
});
test('text limits, line limits and list sizes', async () => {
  const p = await good();
  assert.equal(validateAiPage(withHero(p, { heading: 'x'.repeat(121) })).ok, false);
  assert.ok(validateAiPage(withHero(p, { heading: 'x'.repeat(120) })).ok);
  const items = Array.from({ length: 9 }, () => ({ title: 'a', text: 'b' }));
  assert.equal(validateAiPage({ ...p, blocks: [{ type: 'Features', props: { heading: 'x', items } }] }).ok, false);
  const plan = { name: 'a', price: 'b', note: '', includes: Array.from({ length: 9 }, (_, i) => `line ${i}`).join('\n') };
  assert.equal(validateAiPage({ ...p, blocks: [{ type: 'Pricing', props: { heading: 'x', plans: [plan] } }] }).ok, false);
});
test('block count: 0 and more than 12 rejected, 12 accepted', async () => {
  const p = await good();
  assert.equal(validateAiPage({ ...p, blocks: [] }).ok, false);
  assert.equal(validateAiPage({ ...p, blocks: Array(MAX_BLOCKS + 1).fill(p.blocks[0]) }).ok, false);
  assert.ok(validateAiPage({ ...p, blocks: Array(MAX_BLOCKS).fill(p.blocks[0]) }).ok);
});
test('unknown blocks, unknown fields and missing fields rejected', async () => {
  const p = await good();
  assert.equal(validateAiPage({ ...p, blocks: [{ type: 'Script', props: {} }] }).ok, false);
  assert.equal(validateAiPage(withHero(p, { onClick: 'x' })).ok, false);
  assert.equal(validateAiPage({ ...p, extra: 1 }).ok, false);
  assert.equal(validateAiPage({ ...p, blocks: [{ ...p.blocks[0], style: 'x' }] }).ok, false);
  const { buttonLink, ...missing } = p.blocks[0].props;
  assert.equal(validateAiPage({ ...p, blocks: [{ type: 'Hero', props: missing }] }).ok, false);
});
test('links: only empty, #section, https:// and mailto: allowed', async () => {
  const p = await good();
  for (const ok of ['', '#booking', 'https://example.com/a?b=1', 'mailto:hello@example.com']) assert.ok(validateAiPage(withHero(p, { buttonLink: ok })).ok, ok);
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'http://example.com', 'data:text/html,<b>', '//evil.com', 'https://a.com/"onmouseover=x', '#', 'vbscript:x', 'ftp://x']) assert.equal(validateAiPage(withHero(p, { buttonLink: bad })).ok, false, bad);
});
test('HTML and script injection attempts rejected in every text field', async () => {
  const p = await good();
  const attacks = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '</h1><h1>', '<!-- x -->', '< svg/onload=alert(1)>', 'Click javascript:alert(1)', 'x onmouseover= alert(1)', 'data:text/html;base64,xx', 'tab\u0000null'];
  for (const a of attacks) {
    assert.equal(validateAiPage(withHero(p, { heading: a })).ok, false, a);
    assert.equal(validateAiPage({ ...p, title: a }).ok, false, `title ${a}`);
    assert.equal(validateAiPage({ ...p, blocks: [{ type: 'FAQ', props: { heading: 'Q', items: [{ q: 'q', a }] } }] }).ok, false, `faq ${a}`);
  }
  for (const fine of ['Under 5 < 10 minutes', 'Love it <3', 'Tom & Jerry', 'Rs. 500 > Rs. 400']) assert.ok(validateAiPage(withHero(p, { heading: fine })).ok, fine);
});
test('emails and phones checked', async () => {
  const p = await good();
  const contact = props => ({ ...p, blocks: [{ type: 'Contact', props: { heading: 'h', text: 't', email: 'hello@example.com', phone: '', ...props } }] });
  assert.ok(validateAiPage(contact({ phone: '+91 98765 43210' })).ok);
  assert.equal(validateAiPage(contact({ phone: '9876<b>' })).ok, false);
  assert.equal(validateAiPage(contact({ email: 'not-an-email' })).ok, false);
  assert.equal(validateAiPage(contact({ email: 'a"@b.co' })).ok, false);
});
test('raw answers: malformed, oversized, fenced, non-object', () => {
  assert.equal(validateAiPage('Sure! {"title":').ok, false);
  assert.equal(validateAiPage('x'.repeat(70000)).ok, false);
  assert.equal(validateAiPage({ title: 'x'.repeat(70000), theme: 'midnight', blocks: [] }).ok, false);
  assert.equal(validateAiPage('[]').ok, false);
  assert.equal(validateAiPage('null').ok, false);
  assert.equal(validateAiPage('Here you go:\n```json\n{}\n```').ok, false, 'text around a fence is not accepted');
  assert.deepEqual(parseJsonAnswer('```json\n{"a":1}\n```'), { a: 1 });
});
test('user profile keeps M1 behaviour: long text and "<" allowed, unknown fields stripped, bad types rejected', () => {
  const { data } = seedFromIdea(DEFAULT_INPUT);
  assert.ok(validateUserPuckData(data).ok);
  const long = structuredClone(data); long.content[0].props.text = 'a < b '.repeat(300);
  assert.ok(validateUserPuckData(long).ok);
  const extra = structuredClone(data); extra.content[1].props.items[0]._puckKey = 'z'; extra.content[0].props.junk = 1;
  const v = validateUserPuckData(extra); assert.ok(v.ok);
  assert.equal(v.data.content[0].props.junk, undefined); assert.equal(v.data.content[1].props.items[0]._puckKey, undefined);
  const wrong = structuredClone(data); wrong.content[0].props.heading = { x: 1 };
  assert.equal(validateUserPuckData(wrong).ok, false);
  const dup = structuredClone(data); dup.content[1].props.id = dup.content[0].props.id;
  assert.equal(validateUserPuckData(dup).ok, false);
});
