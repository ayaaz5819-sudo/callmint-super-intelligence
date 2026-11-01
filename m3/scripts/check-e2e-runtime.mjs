// Runs before the browser tests. If they cannot run here, prints BLOCKED with the reason and exits with code 3,
// so they are never reported as passed or silently skipped.
import { detectE2eRuntime } from '../tests/e2e/runtime.mjs';
const r = detectE2eRuntime();
if (!r.ok) {
  console.error(`\nBROWSER TESTS BLOCKED (${r.kind}): ${r.message}\nNothing was skipped: these tests did not run, so they are NOT passed.\n`);
  process.exit(3);
}
console.log('Browser test runtime found: Playwright + Chromium.');
