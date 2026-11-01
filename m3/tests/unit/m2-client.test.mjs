import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestAiDraft } from '../../src/ai-client.js';
import { createFakeProvider } from '../../shared/fake-provider.js';

const INPUT = { idea: 'A booking page for home tutors', kind: 'booking', audience: 'Parents', features: 'Maths' };
const goodPage = async () => JSON.parse((await createFakeProvider().complete({ input: INPUT })).text.replace(/^```json\n|\n```$/g, ''));
const reply = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

test('good backend answer -> editor data', async () => {
  const r = await requestAiDraft(INPUT, { transport: 'http', fetchImpl: reply(200, { ok: true, provider: 'fake', isRealAI: false, page: await goodPage() }) });
  assert.equal(r.ok, true); assert.equal(r.data.content[0].props.id, 'Hero-ai-1'); assert.equal(r.isRealAI, false);
});
test('browser re-checks: a bad page from the backend is still rejected', async () => {
  const page = await goodPage(); page.blocks[0].props.heading = '<script>x</script>';
  const r = await requestAiDraft(INPUT, { transport: 'http', fetchImpl: reply(200, { ok: true, page }) });
  assert.deepEqual(r, { ok: false, error: 'invalid_output' });
});
test('backend errors, network failure and non-JSON replies map to fallback reasons', async () => {
  assert.equal((await requestAiDraft(INPUT, { transport: 'http', fetchImpl: reply(504, { ok: false, error: 'timeout' }) })).error, 'timeout');
  assert.equal((await requestAiDraft(INPUT, { transport: 'http', fetchImpl: reply(429, { ok: false, error: 'rate_limited' }) })).error, 'rate_limited');
  assert.equal((await requestAiDraft(INPUT, { transport: 'http', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } })).error, 'network');
  assert.equal((await requestAiDraft(INPUT, { transport: 'http', fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError(); } }) })).error, 'invalid_output');
});
test('client timeout: a backend that never answers is abandoned', async () => {
  const t0 = Date.now();
  const r = await requestAiDraft(INPUT, { transport: 'http', timeoutMs: 150, fetchImpl: () => new Promise(() => {}) });
  assert.equal(r.error, 'timeout'); assert.ok(Date.now() - t0 < 1000);
});
test('invalid input is never sent', async () => {
  let called = false;
  const r = await requestAiDraft({ idea: 'short' }, { transport: 'http', fetchImpl: async () => { called = true; } });
  assert.equal(r.error, 'invalid_input'); assert.equal(called, false);
});
test('inline demo transport (preview build): valid and failing scenarios', async () => {
  assert.equal((await requestAiDraft(INPUT, { transport: 'inline-demo' })).ok, true);
  assert.equal((await requestAiDraft(INPUT, { transport: 'inline-demo', scenario: 'html' })).error, 'invalid_output');
  assert.equal((await requestAiDraft(INPUT, { transport: 'inline-demo', scenario: 'slow', timeoutMs: 150 })).error, 'timeout');
});
