// Checks the website's five blueprint answers before anything is sent to a provider.
// Same limits as the website form (index.html maxlength; js/app.js asks for at least 4 characters).
export const BLUEPRINT_KINDS = ['app', 'tool', 'game', 'unsure'];
const LIMITS = { idea: [4, 160], users: [4, 160], problem: [4, 400], features: [4, 600] };
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function validateBlueprintInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Request must be a JSON object.'] };
  const errors = [], out = {};
  for (const [k, [min, max]] of Object.entries(LIMITS)) {
    const v = raw[k];
    if (typeof v !== 'string') { errors.push(`${k} must be text.`); continue; }
    const t = v.trim();
    if (t.length < min) errors.push(`${k} needs at least ${min} characters.`);
    if (t.length > max) errors.push(`${k} is longer than ${max} characters.`);
    if (CONTROL.test(t)) errors.push(`${k} contains control characters.`);
    out[k] = t;
  }
  if (raw.kind !== undefined && !BLUEPRINT_KINDS.includes(raw.kind)) errors.push('kind is not a known value.');
  out.kind = BLUEPRINT_KINDS.includes(raw.kind) ? raw.kind : 'unsure';
  // the provider prompt uses "audience"; keep both names so the existing userMessage() needs only one new field
  out.audience = out.users;
  return errors.length ? { ok: false, errors } : { ok: true, input: out };
}
