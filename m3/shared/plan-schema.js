// Plan schema: the reviewable step between "idea" and "page".
// A plan is checked strictly (same text rules as AI page content: no HTML/script text, no control characters).
import { BLOCK_TYPES, CONTROL, MARKUP, parseJsonAnswer } from './page-schema.js';

export const PLAN_LIMITS = { name: 60, audience: 160, problem: 300, feature: 80, maxFeatures: 6, minBlocks: 1, maxBlocks: 6 };
const KEYS = ['name', 'audience', 'problem', 'features', 'blocks'];

function text(v, max, path, errors, { required = true } = {}) {
  if (typeof v !== 'string') return errors.push(`${path} must be text`), undefined;
  const t = v.trim();
  if (required && !t) return errors.push(`${path} is empty`), undefined;
  if (t.length > max) return errors.push(`${path} is longer than ${max} characters`), undefined;
  if (CONTROL.test(t) || MARKUP.test(t)) return errors.push(`${path} contains HTML, script-like text or control characters`), undefined;
  return t;
}

/** Returns { ok, plan } or { ok:false, errors }. Accepts an object or the raw AI text. */
export function validatePlan(raw) {
  if (typeof raw === 'string') {
    if (raw.length > 16384) return { ok: false, errors: ['Plan is larger than 16 KB'] };
    raw = parseJsonAnswer(raw);
    if (raw === undefined) return { ok: false, errors: ['Plan is not valid JSON'] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Plan must be a JSON object'] };
  const errors = [];
  const extra = Object.keys(raw).filter(k => !KEYS.includes(k));
  if (extra.length) errors.push(`Plan has unknown field "${extra[0].slice(0, 30)}"`);
  const L = PLAN_LIMITS;
  const name = text(raw.name, L.name, 'Name', errors);
  const audience = text(raw.audience, L.audience, 'Audience', errors);
  const problem = text(raw.problem, L.problem, 'Problem', errors);
  let features = [];
  if (!Array.isArray(raw.features)) errors.push('Features must be a list');
  else if (raw.features.length > L.maxFeatures) errors.push(`More than ${L.maxFeatures} features`);
  else features = raw.features.map((f, i) => text(f, L.feature, `Feature ${i + 1}`, errors));
  let blocks = [];
  if (!Array.isArray(raw.blocks)) errors.push('Sections must be a list');
  else if (raw.blocks.length < L.minBlocks || raw.blocks.length > L.maxBlocks) errors.push(`Choose ${L.minBlocks} to ${L.maxBlocks} sections`);
  else {
    raw.blocks.forEach((b, i) => { if (!BLOCK_TYPES.includes(b)) errors.push(`Section ${i + 1} "${String(b).slice(0, 30)}" is not a known section`); });
    if (new Set(raw.blocks).size !== raw.blocks.length) errors.push('Each section can appear only once');
    blocks = raw.blocks;
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 12) };
  return { ok: true, plan: { name, audience, problem, features, blocks: [...blocks] } };
}

/** True when an AI page uses exactly the plan's sections, in the plan's order. */
export function pageFollowsPlan(page, plan) {
  const types = page.blocks.map(b => b.type);
  return types.length === plan.blocks.length && types.every((t, i) => t === plan.blocks[i]);
}

export function describePlanForPrompt() {
  const L = PLAN_LIMITS;
  return [
    'Return ONLY one JSON object: {"name": string, "audience": string, "problem": string, "features": [string], "blocks": [string]}.',
    `name max ${L.name} chars; audience max ${L.audience}; problem max ${L.problem}; 0 to ${L.maxFeatures} features, each max ${L.feature} chars.`,
    `blocks: ${L.minBlocks} to ${L.maxBlocks} page sections in display order, each used once, chosen from: ${BLOCK_TYPES.join(', ')}.`,
    'Plain text only: no HTML, no markdown, no other fields.',
  ].join('\n');
}
