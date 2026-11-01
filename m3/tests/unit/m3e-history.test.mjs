// M3-e: project versions in browser storage (in-memory store; no browser, no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushHistory, loadHistory, takeFromHistory, loadSaved, save, MAX_HISTORY, HISTORY_KEY } from '../../src/storage.js';
import { seedFromIdea, DEFAULT_INPUT } from '../../src/seed.js';
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const page = idea => seedFromIdea({ ...DEFAULT_INPUT, idea }).data;
test('replaced pages are kept newest first, duplicates collapse, at most MAX_HISTORY', () => {
  const s = mem(); pushHistory(page('Phone repair booking page'), s); pushHistory(page('Phone repair booking page'), s); pushHistory(page('Home cleaning booking page'), s);
  const h = loadHistory(s); assert.equal(h.length, 2); assert.match(JSON.stringify(h[0].data), /cleaning/i); assert.match(JSON.stringify(h[1].data), /Phone repair/);
  for (let i = 0; i < 12; i++) pushHistory(page('Idea number ' + i + ' for a page'), s);
  assert.equal(loadHistory(s).length, MAX_HISTORY);
});
test('taking a version removes it and returns a checked page; damaged entries are skipped, never loaded', () => {
  const s = mem(); pushHistory(page('First idea for a page'), s); pushHistory(page('Second idea for a page'), s);
  const raw = JSON.parse(s.getItem(HISTORY_KEY)); raw.splice(1, 0, { format: 'callmint-builder', version: 1, data: { content: '<script>' } }); s.setItem(HISTORY_KEY, JSON.stringify(raw));
  const h = loadHistory(s); assert.equal(h.length, 2, 'damaged entry skipped');
  const d = takeFromHistory(h[1].index, s); assert.match(JSON.stringify(d), /First idea/); assert.equal(loadHistory(s).length, 1);
  assert.equal(takeFromHistory(99, s), null);
});
test('autosave is unaffected, and broken or blocked storage never throws', () => {
  const s = mem(); save(page('Autosaved idea for a page'), s); pushHistory(page('Other idea for a page'), s);
  assert.match(JSON.stringify(loadSaved(s)), /Autosaved idea/);
  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
  assert.deepEqual(loadHistory(broken), []); assert.equal(pushHistory(page('x idea for a page'), broken), false); assert.equal(takeFromHistory(0, broken), null);
  s.setItem(HISTORY_KEY, '{not json'); assert.deepEqual(loadHistory(s), []);
});
