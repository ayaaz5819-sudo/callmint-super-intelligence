// Checks imported JSON and autosaved data before it reaches the editor.
// Field-level rules live in shared/page-schema.js ("user" profile: generous limits, unknown fields stripped).
import { validateUserPuckData } from '../shared/page-schema.js';

const MAX_BYTES = 2_000_000;

export function validateProject(raw) {
  if (typeof raw === 'string') {
    if (raw.length > MAX_BYTES) return { ok: false, errors: ['File is larger than 2 MB.'] };
    try { raw = JSON.parse(raw); } catch { return { ok: false, errors: ['File is not valid JSON.'] }; }
  }
  const data = raw && raw.format === 'callmint-builder' ? raw.data : raw;
  return validateUserPuckData(data);
}

export function wrapProject(data) {
  return { format: 'callmint-builder', version: 1, exportedAt: new Date().toISOString(), data };
}
