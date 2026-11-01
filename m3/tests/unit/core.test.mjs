import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedFromIdea, DEFAULT_INPUT } from '../../src/seed.js';
import { validateProject, wrapProject } from '../../src/schema.js';
import { loadSaved, save, clearSaved, KEY } from '../../src/storage.js';
import { buildDocument, slug, escapeText } from '../../src/html-doc.js';
import { safeHref, safeEmail, lines } from '../../src/safe.js';

const memStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

test('seed: booking idea produces Hero, Features, BookingForm, FAQ, Contact', () => {
  const { data } = seedFromIdea(DEFAULT_INPUT);
  assert.deepEqual(data.content.map(b => b.type), ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact']);
  assert.equal(data.root.props.title, 'A booking page for a home cleaning business');
  assert.equal(data.content[1].props.items.length, 3);
  assert.ok(validateProject(data).ok);
});
test('seed: every kind is valid and ids are unique', () => {
  for (const kind of ['landing', 'booking', 'directory', 'calculator', 'nonsense']) {
    const { data, notes } = seedFromIdea({ ...DEFAULT_INPUT, kind });
    assert.ok(validateProject(data).ok, kind);
    const ids = data.content.map(b => b.props.id);
    assert.equal(new Set(ids).size, ids.length);
    if (kind === 'calculator') assert.equal(notes.length, 1);
  }
});
test('seed: hostile text stays plain data (escaping happens at render)', () => {
  const { data } = seedFromIdea({ idea: '<script>alert(1)</script> idea', kind: 'landing', audience: 'x', features: '' });
  assert.match(data.root.props.title, /^<script>/);
  assert.ok(validateProject(data).ok);
});
test('validate: rejects bad JSON, unknown blocks, missing ids, oversize', () => {
  assert.equal(validateProject('{nope').ok, false);
  assert.equal(validateProject({ content: [{ type: 'Evil', props: { id: 'a' } }] }).ok, false);
  assert.equal(validateProject({ content: [{ type: 'Hero', props: {} }] }).ok, false);
  assert.equal(validateProject({ root: {} }).ok, false);
  assert.equal(validateProject('x'.repeat(2_000_001)).ok, false);
});
test('validate: accepts wrapped export and raw Puck data (round trip)', () => {
  const { data } = seedFromIdea(DEFAULT_INPUT);
  const wrapped = JSON.stringify(wrapProject(data));
  const v = validateProject(wrapped);
  assert.ok(v.ok);
  assert.deepEqual(v.data.content, data.content);
  assert.deepEqual(v.data.root, data.root);
});
test('storage: save/load/clear, corrupt data ignored, blocked storage does not throw', () => {
  const s = memStore();
  const { data } = seedFromIdea(DEFAULT_INPUT);
  assert.equal(loadSaved(s), null);
  assert.equal(save(data, s), true);
  assert.deepEqual(loadSaved(s).content, data.content);
  s.setItem(KEY, '{broken'); assert.equal(loadSaved(s), null);
  assert.equal(clearSaved(s), true);
  const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('x'); } };
  assert.equal(loadSaved(blocked), null); assert.equal(save(data, blocked), false); assert.equal(clearSaved(blocked), false);
});
test('html doc: no scripts, CSP present, title escaped, style breakout blocked', () => {
  const doc = buildDocument({ title: '<b>"x"</b>', bodyHtml: '<p>hi</p><script>bad()</script>', css: 'a{}</style><script>x</script>' });
  assert.doesNotMatch(doc, /<script/i);
  assert.match(doc, /Content-Security-Policy/);
  assert.match(doc, /<title>&lt;b&gt;&quot;x&quot;&lt;\/b&gt;<\/title>/);
  assert.equal((doc.match(/<\/style>/g) || []).length, 1);
});
test('safe helpers', () => {
  assert.equal(safeHref('javascript:alert(1)'), '#');
  assert.equal(safeHref('#booking'), '#booking');
  assert.equal(safeHref('https://example.com/a'), 'https://example.com/a');
  assert.equal(safeHref('http://insecure.example'), '#');
  assert.equal(safeEmail('a@b.co'), 'a@b.co');
  assert.equal(safeEmail('a@b'), '');
  assert.equal(safeEmail('x"@y.z'), '');
  assert.deepEqual(lines('- one\n\n• two\n  three '), ['one', 'two', 'three']);
  assert.equal(slug('My Page!!'), 'my-page');
  assert.equal(escapeText('<&>'), '&lt;&amp;&gt;');
});
