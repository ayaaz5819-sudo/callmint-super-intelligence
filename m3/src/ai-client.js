// Browser side of AI drafts. Never holds keys. Talks only to OUR backend (same origin, /api/page-draft),
// or, in the private preview build, to the fake provider running inside the page (no backend exists there).
// Every answer is checked AGAIN here with the same strict schema before it reaches the editor.
import { validateAiPage, aiPageToPuck, neutralizeContacts } from '../shared/page-schema.js';
import { validateDraftInput } from '../shared/draft-input.js';
import { validatePlan, pageFollowsPlan } from '../shared/plan-schema.js';

export const TRANSPORT = (import.meta.env && import.meta.env.VITE_AI_TRANSPORT) || 'http';
const REASONS = {
  timeout: 'the AI service took too long',
  network: 'the AI service could not be reached',
  invalid_output: 'the AI answer did not pass our safety checks',
  provider_error: 'the AI service failed',
  rate_limited: 'the daily AI limit was reached',
  budget_exhausted: 'the AI budget was reached',
  disabled: 'AI drafts are switched off',
  invalid_input: 'the idea details were not accepted',
  provider_auth: 'the AI provider rejected the API key (expired, disabled or wrong)',
  provider_quota: 'the AI provider says the key quota or balance is used up',
  provider_busy: 'the AI provider is busy or rate-limiting; try again later',
  provider_unreachable: 'the AI provider could not be reached',
};
export const reasonText = code => REASONS[code] || 'something went wrong';

async function viaInlineFake(input, scenario, signal, task = 'page') {
  const [{ createFakeProvider }, pipe] = await Promise.all([import('../shared/fake-provider.js'), import('../shared/draft-pipeline.js')]);
  const r = await (task === 'plan' ? pipe.generatePlan : pipe.generateDraft)(createFakeProvider({ scenario }), input, { signal });
  return r.ok ? { ok: true, page: r.page, plan: r.plan, provider: 'fake (in this page)', isRealAI: false } : { ok: false, error: r.code };
}

async function viaHttp(input, scenario, signal, fetchImpl, path = '/api/page-draft') {
  let res;
  try {
    res = await fetchImpl(path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal,
      body: JSON.stringify(scenario ? { ...input, testScenario: scenario } : input),
    });
  } catch { return { ok: false, error: signal.aborted ? 'timeout' : 'network' }; }
  let body;
  try { body = await res.json(); } catch { return { ok: false, error: 'invalid_output' }; }
  if (!res.ok || !body || body.ok !== true) return { ok: false, error: (body && body.error) || 'provider_error' };
  return { ok: true, page: body.page, plan: body.plan, provider: body.provider, isRealAI: body.isRealAI === true };
}

/** Asks our backend which provider it uses. Never throws. */
export async function getProviderInfo({ transport = TRANSPORT, fetchImpl = globalThis.fetch } = {}) {
  if (transport === 'inline-demo') return { ok: true, provider: 'fake', isRealAI: false };
  try {
    const r = await fetchImpl('/api/health');
    const b = await r.json();
    return b && b.ok ? { ok: true, provider: String(b.provider), isRealAI: b.isRealAI === true, model: b.model ? String(b.model) : '' } : { ok: false };
  } catch { return { ok: false }; }
}

/** Returns { ok:true, data, provider, isRealAI } or { ok:false, error } — never throws. */
export async function requestAiDraft(rawInput, { scenario, timeoutMs = 60000, transport = TRANSPORT, fetchImpl = globalThis.fetch } = {}) {
  const v = validateDraftInput(rawInput);
  if (!v.ok) return { ok: false, error: 'invalid_input' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await Promise.race([
      transport === 'inline-demo' ? viaInlineFake(v.input, scenario || 'valid', ctrl.signal) : viaHttp(v.input, scenario, ctrl.signal, fetchImpl),
      new Promise(resolve => ctrl.signal.addEventListener('abort', () => resolve({ ok: false, error: 'timeout' }), { once: true })),
    ]);
    if (!r.ok) return r;
    const check = validateAiPage(r.page); // second, independent check in the browser
    if (!check.ok) return { ok: false, error: 'invalid_output' };
    if (v.input.plan && !pageFollowsPlan(check.page, v.input.plan)) return { ok: false, error: 'invalid_output' };
    return { ok: true, data: aiPageToPuck(neutralizeContacts(check.page).page), provider: r.provider, isRealAI: r.isRealAI }; // browser also clears invented contacts
  } catch { return { ok: false, error: 'provider_error' }; }
  finally { clearTimeout(timer); }
}

/** M3-a: asks for a plan. Returns { ok:true, plan, provider, isRealAI } or { ok:false, error } — never throws. */
export async function requestAiPlan(rawInput, { scenario, timeoutMs = 60000, transport = TRANSPORT, fetchImpl = globalThis.fetch } = {}) {
  const v = validateDraftInput({ ...rawInput, plan: undefined });
  if (!v.ok) return { ok: false, error: 'invalid_input' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await Promise.race([
      transport === 'inline-demo' ? viaInlineFake(v.input, scenario || 'valid', ctrl.signal, 'plan') : viaHttp(v.input, scenario, ctrl.signal, fetchImpl, '/api/plan'),
      new Promise(resolve => ctrl.signal.addEventListener('abort', () => resolve({ ok: false, error: 'timeout' }), { once: true })),
    ]);
    if (!r.ok) return r;
    const check = validatePlan(r.plan); // second, independent check in the browser
    return check.ok ? { ok: true, plan: check.plan, provider: r.provider, isRealAI: r.isRealAI } : { ok: false, error: 'invalid_output' };
  } catch { return { ok: false, error: 'provider_error' }; }
  finally { clearTimeout(timer); }
}
