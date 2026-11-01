// Asks a provider for structured JSON (a plan or a page), checks it strictly, and retries ONCE with the errors.
// Provider interface (every provider, fake or real):
//   { name, isRealAI, complete({ task, instructions, input, previousErrors, signal }) -> Promise<{ text, usage? }> }
import { validateAiPage, describeSchemaForPrompt, answerShape, jsonIssue, neutralizeContacts } from './page-schema.js';
import { validatePlan, pageFollowsPlan, describePlanForPrompt } from './plan-schema.js';
import { validateBlueprint, describeBlueprintForPrompt } from './blueprint-schema.js';

const RULES = 'Do not invent prices, phone numbers, addresses, reviews or statistics; use neutral placeholders such as "Ask for a quote". Use hello@example.com for any email field.';
export const INSTRUCTIONS = [
  'You write the content of a small business web page for the CallMint.si builder.',
  'Use the idea details given. If an approved plan is given, follow it: use exactly its sections ("blocks") in the same order, its name as the page title, and its features.',
  RULES, describeSchemaForPrompt(),
  'Return compact JSON on a single line (no indentation, no line breaks between fields).',
].join('\n');
export const PLAN_INSTRUCTIONS = [
  'You plan a small business web page for the CallMint.si builder. The user will review and edit your plan before the page is written.',
  'Keep it short and practical. Pick only the sections the idea really needs.', RULES, describePlanForPrompt(),
].join('\n');

export const BLUEPRINT_INSTRUCTIONS = [
  'You write a short product blueprint for the CallMint.si builder from a founder\'s idea. It is a starting plan the founder will read and check.',
  'Be specific to the idea, practical and honest. Do not invent facts, prices, statistics, names, phone numbers or emails.', describeBlueprintForPrompt(),
].join('\n');

const PUBLIC_CODES = ['provider_error', 'provider_auth', 'provider_busy', 'provider_quota', 'provider_unreachable', 'timeout'];

export function validatePageFor(input) {
  return text => {
    const v = validateAiPage(text);
    if (!v.ok) return v;
    if (input.plan && !pageFollowsPlan(v.page, input.plan)) return { ok: false, errors: [`Use exactly these sections in this order: ${input.plan.blocks.join(', ')}`] };
    const n = neutralizeContacts(v.page); // never ship AI-invented phone numbers or emails
    return { ok: true, page: n.page, contactsCleared: n.cleared };
  };
}

// Retry rules (M3-a patch 1):
//  - at most maxAttempts (2) calls, as before;
//  - never retry after a confirmed output-length cut-off (finish reason "length"): the same cap would cut it again;
//  - never start a retry when less than minRetryMs remains before the deadline (the server's timeout).
// Without a deadline (fake/in-page use) behaviour is exactly as before.
const FINISH = /^[a-z_]{1,20}$/;
// Why an attempt failed, as one fixed word: not_json | plan_order | schema.
export const FAIL_KINDS = Object.freeze(['not_json', 'plan_order', 'schema']);
function failureKind(err) {
  const e = String(err || '');
  if (/not valid JSON|larger than/.test(e)) return 'not_json';
  if (/exactly these sections/.test(e)) return 'plan_order';
  return 'schema';
}
// Diagnostics about the first failed attempt (fixed words only). Present only when an attempt failed.
function retryInfo(first) {
  return first ? { retryKind: first.kind, retryShape: first.shape, retryIssue: first.issue?.issue, retryAt: first.issue?.at } : {};
}
export async function generateStructured(provider, input, { task, instructions, validate, signal, maxAttempts = 2, deadline, minRetryMs = 0, now = Date.now }) {
  let previousErrors = [], usage = { inputTokens: 0, outputTokens: 0 }, attempts = 0, finishReason, stopReason, shape, len, issue, first;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) return { ok: false, code: 'timeout', errors: ['The provider took too long.'], attempts: attempt - 1, usage, finishReason };
    attempts = attempt;
    let answer;
    try {
      answer = await provider.complete({ task, instructions, input, previousErrors, signal });
    } catch (e) {
      if (signal?.aborted) return { ok: false, code: 'timeout', errors: ['The provider took too long.'], attempts: attempt, usage, finishReason };
      const code = PUBLIC_CODES.includes(e?.publicCode) ? e.publicCode : 'provider_error';
      const net = FINISH.test(e?.net || '') ? e.net : undefined; // network category word only (e.g. "dns"), never error text
      if (code === 'timeout') return { ok: false, code, errors: ['The provider took too long.'], attempts: attempt, usage, finishReason };
      return { ok: false, code, errors: ['The provider failed to answer.'], attempts: attempt, usage, finishReason, net };
    }
    usage.inputTokens += answer?.usage?.inputTokens || 0;
    usage.outputTokens += answer?.usage?.outputTokens || 0;
    finishReason = FINISH.test(answer?.finishReason || '') ? answer.finishReason : undefined; // short code word only
    const text = typeof answer?.text === 'string' ? answer.text : '';
    const v = validate(text);
    if (v.ok) return { ok: true, value: v.page || v.plan || v.blueprint, page: v.page, plan: v.plan, blueprint: v.blueprint, attempts, usage, finishReason, contactsCleared: v.contactsCleared, ...retryInfo(first) };
    previousErrors = v.errors;
    shape = answerShape(text); len = text.length; // diagnostics: a fixed category word and a number, never the text
    issue = /not valid JSON/.test(String(v.errors?.[0])) ? jsonIssue(text) : null; // why it is not JSON: fixed words only
    if (!first) first = { kind: failureKind(v.errors?.[0]), shape, issue }; // the FIRST failed attempt, for retry diagnostics
    if (attempt < maxAttempts) {
      if (finishReason === 'length') { stopReason = 'length'; break; }
      if (deadline !== undefined && deadline - now() < minRetryMs) { stopReason = 'no_time'; break; }
    }
  }
  return { ok: false, code: 'invalid_output', errors: previousErrors, attempts, usage, finishReason, stopReason, shape, len, jsonIssue: issue?.issue, jsonAt: issue?.at, ...retryInfo(first) };
}

/** Page (unchanged behaviour from M2-a; follows input.plan when present). */
export function generateDraft(provider, input, opts = {}) {
  return generateStructured(provider, input, { task: 'page', instructions: INSTRUCTIONS, validate: validatePageFor(input), ...opts });
}
/** Plan (M3-a). */
export function generatePlan(provider, input, opts = {}) {
  return generateStructured(provider, input, { task: 'plan', instructions: PLAN_INSTRUCTIONS, validate: validatePlan, ...opts });
}
/** Blueprint (M3-b): the seven-section blueprint shown on the website. */
export function generateBlueprint(provider, input, opts = {}) {
  return generateStructured(provider, input, { task: 'blueprint', instructions: BLUEPRINT_INSTRUCTIONS, validate: validateBlueprint, ...opts });
}
