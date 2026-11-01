// Checks the four idea inputs (and an optional approved plan) before anything is sent to a provider.
import { validatePlan } from './plan-schema.js';
export const KIND_VALUES = ['landing', 'booking', 'directory', 'calculator'];
const LIMITS = { idea: [8, 300], audience: [0, 160], features: [0, 800] };

export function validateDraftInput(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Request must be a JSON object.'] };
  const out = {};
  for (const [k, [min, max]] of Object.entries(LIMITS)) {
    const v = raw[k] ?? '';
    if (typeof v !== 'string') { errors.push(`${k} must be text.`); continue; }
    const t = v.trim();
    if (t.length < min) errors.push(`${k} needs at least ${min} characters.`);
    if (t.length > max) errors.push(`${k} is longer than ${max} characters.`);
    out[k] = t;
  }
  out.kind = KIND_VALUES.includes(raw.kind) ? raw.kind : 'landing';
  if (raw.plan !== undefined) {
    const p = validatePlan(raw.plan);
    if (p.ok) out.plan = p.plan; else errors.push(`plan: ${p.errors[0]}`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, input: out };
}
