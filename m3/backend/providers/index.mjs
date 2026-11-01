// Provider registry. "fake" is the default and makes no network calls.
// "sinorouter" is real AI and costs credits. It starts ONLY when all three are true:
//   AI_PROVIDER=sinorouter, SINOROUTER_LIVE=on, and a valid SINOROUTER_API_KEY in the environment.
import { createFakeProvider, FAKE_SCENARIOS } from '../../shared/fake-provider.js';
import { createSinoRouterProvider, checkKey, checkBaseUrl, checkModel, SINOROUTER_BASE_URL, SINOROUTER_DEFAULT_MODEL } from './sinorouter.mjs';

export function getProviderFactory(name, env = {}, { maxOutputTokens = 2000 } = {}) {
  if (name === 'fake') return { isRealAI: false, scenarios: FAKE_SCENARIOS, info: {}, create: opts => createFakeProvider(opts) };
  if (name === 'sinorouter') {
    if (env.SINOROUTER_LIVE !== 'on') throw new Error('Real SinoRouter calls are switched off. Set SINOROUTER_LIVE=on only after the founder approves a live test.');
    const apiKey = checkKey(env.SINOROUTER_API_KEY);
    const baseUrl = checkBaseUrl(env.SINOROUTER_BASE_URL || SINOROUTER_BASE_URL);
    const model = checkModel(env.SINOROUTER_MODEL || SINOROUTER_DEFAULT_MODEL);
    const disableThinking = env.SINOROUTER_DISABLE_THINKING === 'on'; // EXPERIMENTAL, off by default: only the exact value "on" enables it
    return {
      isRealAI: true, scenarios: [], info: { model },
      create: () => createSinoRouterProvider({ apiKey, baseUrl, model, maxOutputTokens, disableThinking, fetchImpl: env.__fetch || globalThis.fetch }),
    };
  }
  throw new Error(`Provider "${name}" is not available. Use "fake" (default) or "sinorouter".`);
}
