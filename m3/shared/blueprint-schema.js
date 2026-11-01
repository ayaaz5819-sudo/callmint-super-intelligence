// Blueprint schema: the seven sections the website already shows (same titles and order as js/blueprint-demo.js).
// AI answers are checked strictly with the same text rules as plans and pages (no HTML/script text, no control characters).
import { CONTROL, MARKUP, parseJsonAnswer } from './page-schema.js';

export const BLUEPRINT_SECTIONS = Object.freeze([
  ['problem', 'Problem'], ['users', 'Target users'], ['features', 'First features'], ['journey', 'User journey'],
  ['scope', 'MVP scope'], ['roadmap', 'Roadmap (example timeline)'], ['validation', 'Validation steps'],
]);
export const BLUEPRINT_LIMITS = { minItems: 1, maxItems: 6, item: 240, rawBytes: 16384 };
const KEYS = BLUEPRINT_SECTIONS.map(s => s[0]);

/** Returns { ok, blueprint: { source, sections:[{title, items}] } } or { ok:false, errors }. Accepts an object or the raw AI text. */
export function validateBlueprint(raw) {
  const L = BLUEPRINT_LIMITS;
  if (typeof raw === 'string') {
    if (raw.length > L.rawBytes) return { ok: false, errors: [`Blueprint is larger than ${L.rawBytes / 1024} KB`] };
    raw = parseJsonAnswer(raw);
    if (raw === undefined) return { ok: false, errors: ['Blueprint is not valid JSON'] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Blueprint must be a JSON object'] };
  const errors = [];
  const extra = Object.keys(raw).filter(k => !KEYS.includes(k));
  if (extra.length) errors.push(`Blueprint has unknown field "${extra[0].slice(0, 30)}"`);
  const sections = [];
  for (const [key, title] of BLUEPRINT_SECTIONS) {
    const list = raw[key];
    if (!Array.isArray(list)) { errors.push(`${key} must be a list`); continue; }
    if (list.length < L.minItems || list.length > L.maxItems) { errors.push(`${key} needs ${L.minItems} to ${L.maxItems} items`); continue; }
    const items = [];
    list.forEach((v, i) => {
      if (typeof v !== 'string') return errors.push(`${key} item ${i + 1} must be text`);
      const t = v.trim();
      if (!t) return errors.push(`${key} item ${i + 1} is empty`);
      if (t.length > L.item) return errors.push(`${key} item ${i + 1} is longer than ${L.item} characters`);
      if (CONTROL.test(t) || MARKUP.test(t)) return errors.push(`${key} item ${i + 1} contains HTML, script-like text or control characters`);
      items.push(t);
    });
    sections.push({ title, items });
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 12) };
  return { ok: true, blueprint: { source: 'ai', sections } };
}

export function describeBlueprintForPrompt() {
  const L = BLUEPRINT_LIMITS;
  return [
    `Return ONLY one JSON object with exactly these keys, each a list of ${L.minItems} to ${L.maxItems} short plain-text items (max ${L.item} characters each):`,
    BLUEPRINT_SECTIONS.map(([k, t]) => `"${k}" (${t})`).join(', ') + '.',
    'problem: the problem and how to test it. users: the first user group and how to narrow it. features: version 1 features first, later ones marked "Later:".',
    'journey: the steps a user takes. scope: what is in version 1 and what waits. roadmap: an example timeline in weeks. validation: concrete steps to check real demand before building more.',
    'Plain text only: no HTML, no markdown, no other fields. Return compact JSON on a single line.',
  ].join('\n');
}
