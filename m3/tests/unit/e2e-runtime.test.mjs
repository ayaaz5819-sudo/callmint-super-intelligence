// The browser-test runtime check must BLOCK (never pass or skip) when browser tests cannot run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { detectE2eRuntime } from '../../tests/e2e/runtime.mjs';

const fakePw = exe => ({ chromium: { executablePath: () => exe } });

test('Android/Termux: blocked as a platform limit, before even looking for Playwright', () => {
  let looked = false;
  const r = detectE2eRuntime({ platform: 'android', load: () => { looked = true; return fakePw('/x'); }, exists: () => true });
  assert.equal(r.ok, false); assert.equal(r.kind, 'platform'); assert.match(r.message, /not an app failure/); assert.equal(looked, false);
});
test('supported OS without Playwright: blocked as a missing TEST-ONLY dependency', () => {
  const r = detectE2eRuntime({ platform: 'linux', load: () => null });
  assert.equal(r.kind, 'dependency'); assert.match(r.message, /npm i -g playwright/);
});
test('Playwright present but Chromium missing: blocked as a missing browser', () => {
  assert.equal(detectE2eRuntime({ platform: 'darwin', load: () => fakePw('/nope'), exists: () => false }).kind, 'browser');
  assert.equal(detectE2eRuntime({ platform: 'win32', load: () => ({ chromium: { executablePath() { throw new Error('x'); } } }), exists: () => true }).kind, 'browser');
});
test('Playwright + Chromium present on a supported OS: ok', () => {
  const pw = fakePw('/chrome');
  const r = detectE2eRuntime({ platform: 'linux', load: () => pw, exists: p => p === '/chrome' });
  assert.equal(r.ok, true); assert.equal(r.pw, pw);
});
test('the real check script, run as if on Android, prints BLOCKED and exits 3 (so npm test fails, never "passes")', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "Object.defineProperty(process, 'platform', { value: 'android' }); await import('./scripts/check-e2e-runtime.mjs');"], { encoding: 'utf8' });
  assert.equal(r.status, 3); assert.match(r.stderr, /BROWSER TESTS BLOCKED \(platform\)/); assert.match(r.stderr, /NOT passed/);
});
test('importing the browser-test helpers on Android fails with the clear reason, not MODULE_NOT_FOUND', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "Object.defineProperty(process, 'platform', { value: 'android' }); await import('./tests/e2e/helpers.mjs');"], { encoding: 'utf8' });
  assert.notEqual(r.status, 0); assert.match(r.stderr, /BROWSER TESTS BLOCKED \(platform\)/); assert.doesNotMatch(r.stderr, /MODULE_NOT_FOUND/);
});
