// One schema for the six CallMint blocks, shared by the backend and the browser.
// Two profiles:
//   "ai"   – for AI output. Tight limits, unknown fields REJECTED, HTML/markup REJECTED, links checked.
//   "user" – for the user's own imports/autosave. Generous limits, unknown fields stripped,
//            text like "a < b" allowed (the editor always shows text escaped).
// Pure JavaScript: no DOM, no network, no dependencies.

export const BLOCK_TYPES = ['Hero', 'Features', 'Pricing', 'BookingForm', 'FAQ', 'Contact'];
export const MAX_BLOCKS = 12;          // AI pages
export const MAX_USER_BLOCKS = 200;    // user pages
export const MAX_AI_BYTES = 64 * 1024; // raw AI answer
const USER_FACTOR = 25;                // user text may be 25x longer than AI text

// Field kinds: text(max), lines(maxTotal, maxLines), link, email, phone, list(max, itemSpec), enum(values)
const text = max => ({ kind: 'text', max });
const linesF = (max, maxLines) => ({ kind: 'lines', max, maxLines });
const list = (max, item) => ({ kind: 'list', max, item });

export const SPEC = {
  // M3-g: AI answers may only use the first two; saved, imported and Versions projects (profile 'user') may use all four
  root: { title: text(80), theme: { kind: 'enum', values: ['midnight', 'light'], userValues: ['midnight', 'light', 'ocean', 'sunset'] },
    // M3-i: page description for search results and link previews. User-only: AI answers never carry it and are not checked for it.
    description: { kind: 'text', max: 160, userOnly: true } },
  Hero: { heading: text(120), text: text(400), buttonLabel: text(40), buttonLink: { kind: 'link' } },
  Features: { heading: text(120), items: list(8, { title: text(80), text: text(300) }) },
  Pricing: { heading: text(120), plans: list(4, { name: text(60), price: text(30), note: text(60), includes: linesF(600, 8) }) },
  BookingForm: { heading: text(120), text: text(400), email: { kind: 'email' }, services: linesF(400, 8), buttonLabel: text(40) },
  FAQ: { heading: text(120), items: list(10, { q: text(160), a: text(600) }) },
  Contact: { heading: text(120), text: text(400), email: { kind: 'email' }, phone: { kind: 'phone' } },
};

export const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
// Anything that looks like markup or a script hook. Plain "<" or "a < b" is fine; "<b>", "</x", "<!--", "<?" are not.
export const MARKUP = /<\s*[a-z!/?]|javascript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=/i;
const LINK = /^(|#[A-Za-z][\w-]{0,40}|https:\/\/[^\s"'<>`\\]{1,300}|mailto:[^\s"'<>`\\@]{1,64}@[^\s"'<>`\\@]{1,190})$/;
const EMAIL = /^[^\s@"'<>`\\]{1,64}@[^\s@"'<>`\\.]+(\.[^\s@"'<>`\\.]+)+$/;
const PHONE = /^[\d+()\-.\s]{0,30}$/;

function checkValue(spec, v, path, profile, errors) {
  const ai = profile === 'ai';
  const lim = n => (ai ? n : n * USER_FACTOR);
  const str = max => {
    if (typeof v !== 'string') { errors.push(`${path} must be text`); return undefined; }
    if (v.length > max) { errors.push(`${path} is longer than ${max} characters`); return undefined; }
    if (CONTROL.test(v)) { errors.push(`${path} contains control characters`); return undefined; }
    if (ai && MARKUP.test(v)) { errors.push(`${path} contains HTML or script-like text`); return undefined; }
    return v;
  };
  switch (spec.kind) {
    case 'text': return str(lim(spec.max));
    case 'lines': {
      const s = str(lim(spec.max)); if (s === undefined) return undefined;
      if (ai && s.split('\n').filter(x => x.trim()).length > spec.maxLines) { errors.push(`${path} has more than ${spec.maxLines} lines`); return undefined; }
      return s;
    }
    case 'enum':
      { const allowed = !ai && spec.userValues ? spec.userValues : spec.values;
        if (!allowed.includes(v)) { errors.push(`${path} must be one of ${allowed.join(', ')}`); return undefined; } }
      return v;
    case 'link': {
      const s = str(320); if (s === undefined) return undefined;
      if (!LINK.test(s.trim())) { errors.push(`${path} must be empty, #section, https:// or mailto:`); return undefined; }
      return s.trim();
    }
    case 'email': {
      const s = str(254); if (s === undefined) return undefined;
      if (s.trim() && !EMAIL.test(s.trim())) { errors.push(`${path} is not a valid email`); return undefined; }
      return s.trim();
    }
    case 'phone': {
      const s = str(30); if (s === undefined) return undefined;
      if (!PHONE.test(s)) { errors.push(`${path} may only contain digits, spaces and + ( ) - .`); return undefined; }
      return s;
    }
    case 'list': {
      if (!Array.isArray(v)) { errors.push(`${path} must be a list`); return undefined; }
      const max = ai ? spec.max : spec.max * 10;
      if (v.length > max) { errors.push(`${path} has more than ${max} items`); return undefined; }
      return v.map((item, i) => checkObject(spec.item, item, `${path}[${i + 1}]`, profile, errors, []));
    }
  }
  errors.push(`${path} has an unknown field kind`); return undefined;
}

function checkObject(spec, obj, path, profile, errors, allowExtra) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { errors.push(`${path} must be an object`); return undefined; }
  const out = {};
  for (const k of Object.keys(obj)) {
    if (k in spec || allowExtra.includes(k)) continue;
    if (profile === 'ai') errors.push(`${path} has unknown field "${String(k).slice(0, 30)}"`);
  }
  for (const [k, s] of Object.entries(spec)) {
    if (s.userOnly && profile === 'ai') continue;   // M3-i
    if (obj[k] === undefined) { if (profile === 'ai') errors.push(`${path}.${k} is missing`); continue; }
    const v = checkValue(s, obj[k], `${path}.${k}`, profile, errors);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** AI answer format: { title, theme, blocks: [{ type, props }] }. Returns { ok, page } or { ok:false, errors }. */
export function validateAiPage(raw) {
  const errors = [];
  if (typeof raw === 'string') {
    if (raw.length > MAX_AI_BYTES) return { ok: false, errors: [`Answer is larger than ${MAX_AI_BYTES / 1024} KB`] };
    raw = parseJsonAnswer(raw);
    if (raw === undefined) return { ok: false, errors: ['Answer is not valid JSON'] };
  } else if (JSON.stringify(raw ?? null).length > MAX_AI_BYTES) {
    return { ok: false, errors: [`Answer is larger than ${MAX_AI_BYTES / 1024} KB`] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Answer must be a JSON object'] };
  const extra = Object.keys(raw).filter(k => !['title', 'theme', 'blocks'].includes(k));
  if (extra.length) errors.push(`Answer has unknown field "${extra[0].slice(0, 30)}"`);
  const root = checkObject(SPEC.root, { title: raw.title, theme: raw.theme }, 'page', 'ai', errors, []);
  if (!Array.isArray(raw.blocks)) errors.push('page.blocks must be a list');
  else {
    if (raw.blocks.length < 1) errors.push('page.blocks is empty');
    if (raw.blocks.length > MAX_BLOCKS) errors.push(`page has more than ${MAX_BLOCKS} blocks`);
  }
  const blocks = [];
  if (Array.isArray(raw.blocks) && raw.blocks.length <= MAX_BLOCKS) {
    raw.blocks.forEach((b, i) => {
      const p = `block ${i + 1}`;
      if (!b || typeof b !== 'object' || Array.isArray(b)) return errors.push(`${p} must be an object`);
      const extraB = Object.keys(b).filter(k => k !== 'type' && k !== 'props');
      if (extraB.length) errors.push(`${p} has unknown field "${extraB[0].slice(0, 30)}"`);
      if (!BLOCK_TYPES.includes(b.type)) return errors.push(`${p} has unknown type "${String(b.type).slice(0, 30)}"`);
      const props = checkObject(SPEC[b.type], b.props, `${p} (${b.type})`, 'ai', errors, []);
      blocks.push({ type: b.type, props });
    });
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 20) };
  return { ok: true, page: { title: root.title, theme: root.theme, blocks } };
}

/**
 * Accepts exactly one JSON value, optionally:
 *   - after ONE leading <think>...</think> block (some Qwen models emit it, even empty, with thinking off), and/or
 *   - wrapped in ONE code fence that opens at the very start and closes at the very end (``` or ```json,
 *     on one line or several).
 * Nothing else: prose before/after, a second think block, unclosed tags/fences, or several JSON values stay rejected,
 * because whatever remains must pass strict JSON.parse (and then the unchanged schema checks).
 * Plain string checks only (no regular expressions), so the work is linear even for hostile input.
 */
export function parseJsonAnswer(text) {
  const s = unwrapAnswer(text);
  if (s === undefined) return undefined;
  try { return JSON.parse(s); } catch { return undefined; }
}

/** The unwrapping step of parseJsonAnswer (one leading think block, one whole-answer fence). undefined = reject. */
export function unwrapAnswer(text) {
  let s = String(text).trim();
  if (s.slice(0, 7).toLowerCase() === '<think>') {
    const end = s.toLowerCase().indexOf('</think>');
    if (end === -1) return undefined;            // unclosed think block
    s = s.slice(end + 8).trim();                 // remove exactly one leading block
    if (!s) return undefined;                    // think block with nothing after it
  }
  if (s.length >= 6 && s.startsWith('```') && s.endsWith('```')) {
    let inner = s.slice(3, -3);
    if (inner.slice(0, 4).toLowerCase() === 'json') inner = inner.slice(4);
    s = inner.trim();
  }
  return s;
}

/**
 * DIAGNOSTICS ONLY (never used to accept an answer): why an answer is not strict JSON, as one fixed word plus
 * roughly where (start / middle / end). Never returns any of the text. One linear pass, no regular-expression backtracking.
 */
export const JSON_ISSUES = Object.freeze(['trailing_text', 'trailing_comma', 'bad_quotes', 'bad_string', 'unexpected_end', 'other_syntax']);
export const JSON_AT = Object.freeze(['start', 'middle', 'end']);
const WS = c => c === ' ' || c === '\n' || c === '\r' || c === '\t';
const KEY_START = c => (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c === '_' || c === '$';
export function jsonIssue(text) {
  const s = unwrapAnswer(text);
  if (s === undefined || !s) return { issue: 'other_syntax', at: 'start' };
  try { JSON.parse(s); return null; } catch {}
  const stack = [];
  let inStr = false, esc = false, prev = '', ended = false, first = null;
  const mark = (issue, i) => { if (!first) first = { issue, i }; };
  for (let i = 0; i < s.length && !first; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) { if (!'"\\/bfnrtu'.includes(c)) mark('bad_string', i); esc = false; }
      else if (c === '\\') esc = true;
      else if (c === '"') { inStr = false; prev = '"'; }
      else if (c < ' ') mark('bad_string', i);            // raw line break / tab inside a text value
      continue;
    }
    if (WS(c)) continue;
    if (ended) { mark('trailing_text', i); break; }      // something after the complete JSON value
    if (c === '"') inStr = true;
    else if (c === "'") mark('bad_quotes', i);
    else if (c === '/' && (s[i + 1] === '/' || s[i + 1] === '*')) mark('other_syntax', i); // comment
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') {
      if (prev === ',') mark('trailing_comma', i);
      else if (!stack.length || (c === '}') !== (stack.pop() === '{')) mark('other_syntax', i);
      else if (!stack.length) ended = true;
    } else if (stack.at(-1) === '{' && (prev === '{' || prev === ',') && KEY_START(c)) mark('bad_quotes', i); // unquoted key
    prev = c;
  }
  if (!first) first = (inStr || stack.length) ? { issue: 'unexpected_end', i: s.length } : { issue: 'other_syntax', i: 0 };
  const r = first.i / Math.max(1, s.length);
  return { issue: first.issue, at: r < 1 / 3 ? 'start' : r < 2 / 3 ? 'middle' : 'end' };
}

/**
 * AI pages must never ship invented contact details. After validation, every AI-written phone number is cleared,
 * every email becomes the placeholder hello@example.com, and every mailto: link points at that placeholder.
 * The user fills in real details in the editor. Returns { page, cleared } where cleared counts the changes.
 * Limitation: numbers or addresses written inside ordinary text (e.g. a sentence in "text") are not detected.
 */
export const PLACEHOLDER_EMAIL = 'hello@example.com';
export function neutralizeContacts(page) {
  let cleared = 0;
  const blocks = page.blocks.map(b => {
    const p = { ...b.props };
    if ('phone' in p && p.phone !== '') { p.phone = ''; cleared++; }
    if ('email' in p && p.email !== PLACEHOLDER_EMAIL) { p.email = PLACEHOLDER_EMAIL; cleared++; }
    if (typeof p.buttonLink === 'string' && /^mailto:/i.test(p.buttonLink) && p.buttonLink !== `mailto:${PLACEHOLDER_EMAIL}`) { p.buttonLink = `mailto:${PLACEHOLDER_EMAIL}`; cleared++; }
    return { ...b, props: p };
  });
  return { page: { ...page, blocks }, cleared };
}

/** Content-free description of an answer that failed validation: one fixed category word. Never returns text. */
export const ANSWER_SHAPES = Object.freeze(['empty', 'json', 'fence', 'think', 'prose', 'other']);
export function answerShape(text) {
  const s = String(text ?? '').trim();
  if (!s) return 'empty';
  const c = s[0];
  if (s.slice(0, 7).toLowerCase() === '<think>') return 'think';
  if (s.startsWith('```')) return 'fence';
  if (c === '{' || c === '[') return 'json';
  if (/[A-Za-z]/.test(c)) return 'prose';
  return 'other';
}

/** Converts a validated AI page into Puck editor data with fresh, unique ids. */
export function aiPageToPuck(page) {
  return {
    root: { props: { title: page.title, theme: page.theme } },
    content: page.blocks.map((b, i) => ({ type: b.type, props: { id: `${b.type}-ai-${i + 1}`, ...b.props } })),
    zones: {},
  };
}

/** User profile: imports and autosave. Strips unknown fields, keeps M1 behaviour (generous limits). */
export function validateUserPuckData(data) {
  const errors = [];
  if (!data || typeof data !== 'object') return { ok: false, errors: ['File does not contain a page.'] };
  if (!Array.isArray(data.content)) return { ok: false, errors: ['Missing "content" list of blocks.'] };
  if (data.content.length > MAX_USER_BLOCKS) return { ok: false, errors: [`More than ${MAX_USER_BLOCKS} blocks.`] };
  if (data.root !== undefined && (typeof data.root !== 'object' || data.root === null || (data.root.props && typeof data.root.props !== 'object'))) errors.push('"root" is malformed.');
  const rootIn = (data.root && data.root.props) || {};
  const rootProps = checkObject(SPEC.root, rootIn, 'page', 'user', errors, []);
  const ids = new Set();
  const content = data.content.map((b, i) => {
    const p = `Block ${i + 1}`;
    if (!b || typeof b !== 'object') { errors.push(`${p} is not an object.`); return null; }
    if (!BLOCK_TYPES.includes(b.type)) { errors.push(`${p} has unknown type "${String(b.type).slice(0, 40)}".`); return null; }
    if (!b.props || typeof b.props !== 'object' || typeof b.props.id !== 'string' || !b.props.id || b.props.id.length > 100) { errors.push(`${p} is missing props or an id.`); return null; }
    if (ids.has(b.props.id)) { errors.push(`${p} repeats id "${b.props.id.slice(0, 40)}".`); return null; }
    ids.add(b.props.id);
    const props = checkObject(SPEC[b.type], b.props, `${p} (${b.type})`, 'user', errors, ['id']);
    return { type: b.type, props: { id: b.props.id, ...props } };
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 20) };
  return { ok: true, data: { root: { props: rootProps }, content, zones: {} } };
}

/** Plain description of the format, included in the AI instructions (M2-c). */
export function describeSchemaForPrompt() {
  const fmt = s => Object.entries(s).map(([k, f]) => f.kind === 'list'
    ? `${k}: list (max ${f.max}) of {${fmt(f.item)}}`
    : `${k}: ${f.kind}${f.max ? ` (max ${f.max} chars${f.maxLines ? `, ${f.maxLines} lines` : ''})` : ''}${f.values ? ` (${f.values.join('|')})` : ''}`).join('; ');
  return [
    'Return ONLY one JSON object: {"title": string, "theme": "midnight"|"light", "blocks": [{"type": ..., "props": {...}}]}.',
    `1 to ${MAX_BLOCKS} blocks. Every field listed is required. No other fields. Plain text only: no HTML, no markdown.`,
    'Links: "" or "#section" or "https://..." or "mailto:...".',
    ...BLOCK_TYPES.map(t => `${t}: ${fmt(SPEC[t])}`),
  ].join('\n');
}
