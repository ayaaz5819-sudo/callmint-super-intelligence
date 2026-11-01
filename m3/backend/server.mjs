// CallMint M3-a backend (plan + page), plus M3-b: /api/blueprint for the website. PRIVATE: binds to 127.0.0.1 only.
// Default provider: fake (no AI, no network). Optional: sinorouter (real AI, costs credits) behind a live gate.
// The SinoRouter key is read from the environment only. It is never logged, returned or written to disk.
// Do not expose this publicly: there is no login yet. Public use needs auth and a separate security review.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { getProviderFactory } from './providers/index.mjs';
import { createBudget, createFileStore } from './budget.mjs';
import { hostedSettings, hostedProblems, clientIp, createIdempotency, IDEM_KEY } from './hosted.mjs';
import { join as joinPath } from 'node:path';
import { homedir } from 'node:os';
import { generateDraft, generatePlan, generateBlueprint, FAIL_KINDS } from '../shared/draft-pipeline.js';
import { ANSWER_SHAPES, JSON_ISSUES, JSON_AT } from '../shared/page-schema.js';
import { NET_CODES } from './providers/sinorouter.mjs';
import { validateDraftInput } from '../shared/draft-input.js';
import { validateBlueprintInput } from '../shared/blueprint-input.js';

const MAX_BODY = 8 * 1024;
const HOST = '127.0.0.1'; // local mode: fixed. C1: only APP_MODE=hosted with every required secret listens publicly

export function readConfig(env = process.env) {
  const num = (k, d) => { const v = Number(env[k] ?? d); if (!Number.isFinite(v) || v < 0) throw new Error(`${k} must be a positive number`); return v; };
  const provider = env.AI_PROVIDER || 'fake';
  const real = provider !== 'fake';
  return {
    provider,
    env, // passed to the provider registry; never logged or returned
    enabled: (env.AI_ENABLED ?? 'true') !== 'false',
    port: num('PORT', 8787),
    ...hostedSettings(env),   // C1
    // M3-f: 55 s for real AI (was 45 s), still under the browser's 60 s limit so the backend always answers first
    timeoutMs: num('PROVIDER_TIMEOUT_MS', real ? 55000 : 20000),
    minRetryMs: num('AI_MIN_RETRY_MS', Math.round(num('PROVIDER_TIMEOUT_MS', real ? 55000 : 20000) * 0.4)), // retry only if >= 40% of the time budget is left
    allowFakeScenarios: (env.ALLOW_FAKE_SCENARIOS ?? 'true') !== 'false',
    allowedOrigins: (env.ALLOWED_ORIGINS || 'http://127.0.0.1:8787,http://localhost:8787,http://localhost:5173,http://127.0.0.1:5173').split(',').map(s => s.trim()).filter(Boolean),
    // M3-b: browser cross-origin permission for the LOCAL website only, and only on CORS_PATHS. This is not a security
    // boundary (any local program can call 127.0.0.1); the real protections are the 127.0.0.1 binding and the budget guards.
    corsOrigins: (env.CORS_ORIGINS || 'http://127.0.0.1:8080').split(',').map(s => s.trim()).filter(o => /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(o)),
    editorFile: env.EDITOR_FILE || fileURLToPath(new URL('../dist/callmint-builder-m2.html', import.meta.url)),
    // M3-d: real AI keeps its spending record on disk (outside the project, so it is never committed); fake mode only if asked
    // (the default applies only to the real start-up settings, so tests that pass their own settings never touch it)
    budgetFile: env.AI_BUDGET_FILE || (real && env === process.env ? joinPath(homedir(), '.callmint-m3', 'budget.json') : ''),
    budget: {
      // Conservative defaults for real AI: prices assumed HIGHER than expected, small daily cap.
      perClientDaily: num('AI_DAILY_PER_CLIENT', 5),
      dailyUsd: num('AI_DAILY_USD', real ? 0.25 : 5), monthlyUsd: num('AI_MONTHLY_USD', real ? 1 : 20),
      usdPerMInput: num('AI_USD_PER_M_INPUT', real ? 1 : 0), usdPerMOutput: num('AI_USD_PER_M_OUTPUT', real ? 4 : 0),
      maxOutputTokens: num('AI_MAX_OUTPUT_TOKENS', 2000),
    },
  };
}

const CORS_PATHS = ['/api/health', '/api/blueprint'];
const STATUS = { login_required: 401, duplicate_request: 409, provider_auth: 502, provider_quota: 502, provider_busy: 503, provider_unreachable: 502, invalid_input: 400, forbidden_origin: 403, not_found: 404, method_not_allowed: 405, too_large: 413, unsupported_type: 415, rate_limited: 429, budget_exhausted: 429, disabled: 503, timeout: 504, invalid_output: 502, provider_error: 502 };

export function createApp(config = readConfig(), { log = () => {} } = {}) {
  // C1: hosted mode refuses to start with missing or unsafe settings, and only its own https origin may call it
  const problems = hostedProblems(config);
  if (problems.length) throw new Error('Hosted mode refused to start: ' + problems.join('; '));
  if (config.mode === 'hosted') config = { ...config, allowedOrigins: [config.publicOrigin], corsOrigins: [] };
  const idem = createIdempotency();
  if (config.budget.maxOutputTokens < 1 || config.budget.maxOutputTokens > 4000) throw new Error('AI_MAX_OUTPUT_TOKENS must be between 1 and 4000.');
  const factory = getProviderFactory(config.provider, config.env, { maxOutputTokens: config.budget.maxOutputTokens }); // throws unless fake, or sinorouter with live gate + key
  const budget = createBudget({ ...config.budget, store: config.budgetFile ? createFileStore(config.budgetFile) : null });

  function send(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(body));
  }
  // Serves the one built editor page. Only "/" is served: no other files, so no path tricks.
  async function sendEditor(res) {
    let html;
    try { html = await readFile(config.editorFile); } catch { return fail(res, 'not_found', 'Editor page not built. Run npm run build.'); }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; form-action mailto:; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(html);
  }
  const fail = (res, code, message, extra = {}) => send(res, STATUS[code] || 500, { ok: false, error: code, message, ...extra });

  // Reads at most MAX_BODY bytes. Oversized bodies are drained (up to 1 MB) so the client gets a clear 413.
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0, tooLarge = false; const chunks = [];
      req.on('data', c => {
        size += c.length;
        if (size > MAX_BODY) { tooLarge = true; if (size > 1024 * 1024) req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => (tooLarge ? reject(Object.assign(new Error('too large'), { code: 'too_large' })) : resolve(Buffer.concat(chunks).toString('utf8'))));
      req.on('error', reject);
    });
  }

  async function handle(req, res) {
    const t0 = Date.now();
    const url = new URL(req.url, 'http://local');
    const origin = req.headers.origin;
    const self = server.address() ? [`http://127.0.0.1:${server.address().port}`, `http://localhost:${server.address().port}`] : [];
    const cors = !!origin && CORS_PATHS.includes(url.pathname) && config.corsOrigins.includes(origin);
    if (origin && !cors && !config.allowedOrigins.includes(origin) && !self.includes(origin)) return fail(res, 'forbidden_origin', 'This origin may not use the backend.');
    if (cors) { res.setHeader('access-control-allow-origin', origin); res.setHeader('vary', 'Origin'); }
    if (req.method === 'OPTIONS') {
      if (!cors) return fail(res, 'method_not_allowed', 'Use GET or POST.');
      res.writeHead(204, { 'access-control-allow-methods': url.pathname === '/api/health' ? 'GET' : 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600', 'cache-control': 'no-store' });
      return res.end();
    }
    if (url.pathname === '/' && req.method === 'GET') return sendEditor(res);
    if (url.pathname === '/api/health') return req.method === 'GET' ? send(res, 200, { ok: true, provider: config.provider, isRealAI: factory.isRealAI, enabled: config.enabled, ...factory.info }) : fail(res, 'method_not_allowed', 'Use GET.');
    const task = url.pathname === '/api/page-draft' ? 'page' : url.pathname === '/api/plan' ? 'plan' : url.pathname === '/api/blueprint' ? 'blueprint' : null;
    if (!task) return fail(res, 'not_found', 'Not found.');
    if (req.method !== 'POST') return fail(res, 'method_not_allowed', 'Use POST.');
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return fail(res, 'unsupported_type', 'Send JSON.');
    if (Number(req.headers['content-length'] || 0) > MAX_BODY) { res.setHeader('connection', 'close'); return fail(res, 'too_large', 'Request is too large.'); }
    if (!config.enabled) return fail(res, 'disabled', 'AI drafts are switched off.');
    // C1: no AI on a hosted server until accounts and credits exist (C2-C4): nothing is reserved or charged
    if (config.mode === 'hosted') return fail(res, 'login_required', 'Please log in to use AI. Accounts are not available on this server yet.');

    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { return e.code === 'too_large' ? fail(res, 'too_large', 'Request is too large.') : fail(res, 'invalid_input', 'Request is not valid JSON.'); }
    const v = task === 'blueprint' ? validateBlueprintInput(body) : validateDraftInput(body);
    if (!v.ok) return fail(res, 'invalid_input', v.errors.join(' '));
    let scenario = 'valid';
    if (body.testScenario !== undefined) {
      if (config.provider !== 'fake' || !config.allowFakeScenarios || !factory.scenarios.includes(body.testScenario)) return fail(res, 'invalid_input', 'Unknown test scenario.');
      scenario = body.testScenario;
    }

    const client = clientIp(req, config.mode);
    // C1: optional Idempotency-Key header: a repeated tap replays the first answer instead of running and charging twice
    let idemKey = null;
    if (req.headers['idempotency-key'] !== undefined) {
      if (!IDEM_KEY.test(String(req.headers['idempotency-key']))) return fail(res, 'invalid_input', 'Idempotency-Key must be 8-100 letters, digits, - or _.');
      idemKey = `${client}|${task}|${req.headers['idempotency-key']}`;
      const st = idem.begin(idemKey);
      if (st.state === 'busy') return fail(res, 'duplicate_request', 'The same request is already running.');
      if (st.state === 'replay') return send(res, 200, st.body);
    }
    const r = budget.reserve(client);
    if (!r.ok) { if (idemKey) idem.drop(idemKey); return fail(res, r.code, r.message); }

    const ctrl = new AbortController();
    const deadline = Date.now() + config.timeoutMs;
    const timer = setTimeout(() => ctrl.abort(), config.timeoutMs);
    let result;
    try { result = await (task === 'plan' ? generatePlan : task === 'blueprint' ? generateBlueprint : generateDraft)(factory.create({ scenario }), v.input, { signal: ctrl.signal, deadline, minRetryMs: config.minRetryMs }); }
    finally { clearTimeout(timer); }
    // M3-f: a timed-out call reports no usage but may be billed: charge a cautious estimate instead of $0
    if (result.code === 'timeout') budget.settleTimedOut(r, result.usage, result.attempts > 0 ? 1 : 0); else budget.settle(r, result.usage);
    log({ task, status: result.ok ? 200 : STATUS[result.code], ms: Date.now() - t0, code: result.ok ? 'ok' : result.code, attempts: result.attempts, inTok: result.usage.inputTokens, outTok: result.usage.outputTokens, finish: result.finishReason || null, stop: result.stopReason || null, shape: ANSWER_SHAPES.includes(result.shape) ? result.shape : null, len: Number.isInteger(result.len) ? result.len : null, net: NET_CODES.includes(result.net) ? result.net : null, jsonIssue: JSON_ISSUES.includes(result.jsonIssue) ? result.jsonIssue : null, jsonAt: JSON_AT.includes(result.jsonAt) ? result.jsonAt : null, retryKind: FAIL_KINDS.includes(result.retryKind) ? result.retryKind : null, retryShape: ANSWER_SHAPES.includes(result.retryShape) ? result.retryShape : null, retryIssue: JSON_ISSUES.includes(result.retryIssue) ? result.retryIssue : null, retryAt: JSON_AT.includes(result.retryAt) ? result.retryAt : null, contactsCleared: Number.isInteger(result.contactsCleared) ? result.contactsCleared : null }); // numbers and short code words only: never text, prompts or keys
    if (!result.ok && idemKey) idem.drop(idemKey);
    if (!result.ok) return fail(res, result.code, result.code === 'invalid_output' ? 'The AI answer did not pass our checks.' : result.errors[0], { details: result.code === 'invalid_output' ? result.errors.slice(0, 5) : [] });
    const out = { ok: true, provider: config.provider, isRealAI: factory.isRealAI, ...factory.info, attempts: result.attempts, usage: result.usage, ...(task === 'plan' ? { plan: result.plan } : task === 'blueprint' ? { blueprint: result.blueprint } : { page: result.page }) };
    if (idemKey) idem.finish(idemKey, out);
    send(res, 200, out);
  }

  const server = createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) fail(res, 'provider_error', 'Unexpected server error.'); }); });
  return {
    server, budget,
    listen: (port = config.port) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, config.mode === 'hosted' ? '0.0.0.0' : HOST, () => resolve(server.address())); }),
    close: () => new Promise(r => server.close(r)),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const app = createApp(readConfig(), { log: e => console.log(JSON.stringify(e)) });
    delete process.env.SINOROUTER_API_KEY; // the provider already holds it in memory; nothing launched later can inherit it
    const a = await app.listen();
    const cfg = readConfig();
    const label = cfg.provider === 'fake' ? 'fake provider (no AI, no network)' : `${cfg.provider} provider, model ${cfg.env.SINOROUTER_MODEL || 'qwen3.8-flash'} (REAL AI: costs credits)`;
    console.log(`CallMint M2-c backend: ${label}`);
    console.log(`Open http://${a.address}:${a.port} in Chrome on this phone. Press Ctrl+C to stop.`);
  } catch (e) { console.error(`Backend did not start: ${e.message}`); process.exit(1); }
}
