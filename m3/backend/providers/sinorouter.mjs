// SinoRouter adapter (OpenAI-compatible Chat Completions). Uses Node's built-in fetch: no SDK, no packages.
// Safety rules:
//  - The key comes ONLY from the backend's environment (SINOROUTER_API_KEY). It is never logged, returned or stored.
//  - The address is locked to https://api.sinorouter.ai/v1. The only exception is http://127.0.0.1:<port>,
//    which the automated tests use for a fake local SinoRouter. No other address is accepted.
//  - Errors carry only a status code and a fixed message, never the key or the provider's response text.

export const SINOROUTER_BASE_URL = 'https://api.sinorouter.ai/v1';
export const SINOROUTER_DEFAULT_MODEL = 'qwen3.8-flash';
const LOCAL_TEST_URL = /^http:\/\/127\.0\.0\.1:\d{2,5}\/v1$/;

export function checkBaseUrl(url) {
  if (url === SINOROUTER_BASE_URL || LOCAL_TEST_URL.test(url)) return url;
  throw new Error('SINOROUTER_BASE_URL must be https://api.sinorouter.ai/v1 (or a 127.0.0.1 test address).');
}
export function checkKey(key) {
  if (typeof key !== 'string' || !/^[\x21-\x7e]{16,256}$/.test(key)) throw new Error('SINOROUTER_API_KEY is missing or not a valid key (16–256 visible characters, no spaces).');
  return key;
}
export function checkModel(model) {
  if (!/^[a-z0-9][a-z0-9._\/-]{1,80}$/i.test(model)) throw new Error('SINOROUTER_MODEL is not a valid model id.');
  return model;
}

function providerError(publicCode, status, net) {
  return Object.assign(new Error(`SinoRouter request failed (${publicCode}${status ? `, HTTP ${status}` : ''})`), { publicCode, status, net });
}

// Network-failure categories (content-free). Node's fetch hides the real reason in error.cause (or cause.errors[]).
export const NET_CODES = Object.freeze(['dns', 'connect_timeout', 'refused', 'reset', 'tls', 'redirect', 'network']);
export function classifyNetworkError(e) {
  const c = e && e.cause;
  const code = String((c && (c.code || (Array.isArray(c.errors) && c.errors[0] && c.errors[0].code))) || (e && e.code) || '');
  const msg = String((c && c.message) || '');
  if (/^(ENOTFOUND|EAI_AGAIN|EAI_FAIL|EAI_NODATA|EAI_NONAME)$/.test(code)) return 'dns';
  if (/^(UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH)$/.test(code)) return 'connect_timeout';
  if (code === 'ECONNREFUSED') return 'refused';
  if (/^(ECONNRESET|UND_ERR_SOCKET|EPIPE)$/.test(code)) return 'reset';
  if (/^(CERT_|ERR_TLS_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_SSL)/.test(code)) return 'tls';
  if (/redirect/i.test(msg)) return 'redirect';
  return 'network';
}

function userMessage(input, previousErrors) {
  const lines = [
    'Idea details (JSON):',
    JSON.stringify({ idea: input.idea, kind: input.kind, audience: input.audience, features: input.features, ...(input.problem ? { problem: input.problem } : {}) }), // problem: blueprint requests only
  ];
  if (input.plan) lines.push('Approved plan (JSON) - follow it exactly:', JSON.stringify(input.plan));
  if (previousErrors && previousErrors.length) {
    lines.push('Your previous answer was rejected for these reasons. Return a corrected JSON object only:');
    previousErrors.slice(0, 10).forEach(e => lines.push(`- ${String(e).slice(0, 200)}`));
  }
  return lines.join('\n');
}

// EXPERIMENTAL (patch 4): disableThinking adds "enable_thinking": false to the request body.
// This is Qwen's own-cloud form of the switch; SinoRouter does NOT document it. It is OFF by default.
// If SinoRouter rejects it, the call fails fast and the app falls back to the template; if it ignores it, token use is unchanged.
export function createSinoRouterProvider({ apiKey, baseUrl = SINOROUTER_BASE_URL, model = SINOROUTER_DEFAULT_MODEL, maxOutputTokens = 2000, temperature = 0.2, disableThinking = false, fetchImpl = globalThis.fetch } = {}) {
  const key = checkKey(apiKey);
  const url = `${checkBaseUrl(baseUrl)}/chat/completions`;
  checkModel(model);
  return {
    name: 'sinorouter',
    isRealAI: true,
    model,
    async complete({ instructions, input, previousErrors, signal }) {
      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          signal,
          redirect: 'error', // never follow a redirect with the key attached
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            model,
            messages: [{ role: 'system', content: instructions }, { role: 'user', content: userMessage(input, previousErrors) }],
            max_tokens: maxOutputTokens,
            temperature,
            stream: false,
            ...(disableThinking === true ? { enable_thinking: false } : {}),
          }),
        });
      } catch (e) {
        if (signal?.aborted) throw providerError('timeout');
        throw providerError('provider_unreachable', 0, classifyNetworkError(e)); // category word only; error text is not kept
      }
      if (res.status === 401 || res.status === 403) throw providerError('provider_auth', res.status);
      if (res.status === 402) throw providerError('provider_quota', res.status);
      if (res.status === 429) throw providerError('provider_busy', res.status);
      if (!res.ok) throw providerError('provider_error', res.status);
      let body;
      try { body = await res.json(); } catch { throw providerError('provider_error', res.status); }
      const text = body?.choices?.[0]?.message?.content;
      const u = body?.usage || {};
      const usage = { inputTokens: Number(u.prompt_tokens) || 0, outputTokens: Number(u.completion_tokens) || 0 };
      if (typeof text !== 'string' || !text.trim()) return { text: '', usage, finishReason: body?.choices?.[0]?.finish_reason };
      return { text, usage, finishReason: body?.choices?.[0]?.finish_reason };
    },
  };
}
