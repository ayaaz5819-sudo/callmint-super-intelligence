// Decides whether browser (E2E) tests CAN run on this machine, and says exactly why not.
// Browser tests need the Playwright library AND a Playwright-managed Chromium.
// Playwright supports macOS, Linux (glibc) and Windows hosts only. Termux on Android reports
// process.platform === "android", which Playwright does not support: no browser build exists for it.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const SUPPORTED = ['linux', 'darwin', 'win32'];

export function defaultLoader() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch {}
  let root = '';
  try { root = execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
  if (!root) return null;
  try { return require(join(root, 'playwright')); } catch { return null; }
}

/** Returns { ok: true, pw } or { ok: false, kind, message }. Pure apart from the injected loader/exists. */
export function detectE2eRuntime({ platform = process.platform, load = defaultLoader, exists = existsSync } = {}) {
  if (!SUPPORTED.includes(platform)) {
    return { ok: false, kind: 'platform', message: `Browser tests cannot run on "${platform}". Playwright supports macOS, Linux and Windows only, and has no browser for Android/Termux. This is a platform limit, not an app failure. Run them on a computer, or rely on the phone checks (npm run test:supported).` };
  }
  const pw = load();
  if (!pw || !pw.chromium) {
    return { ok: false, kind: 'dependency', message: 'Playwright is not installed. It is a TEST-ONLY tool and is deliberately not a project dependency. On a computer run: npm i -g playwright  then  npx playwright install chromium' };
  }
  let exe = '';
  try { exe = pw.chromium.executablePath(); } catch {}
  if (!exe || !exists(exe)) {
    return { ok: false, kind: 'browser', message: 'Playwright is installed but its Chromium browser is missing. On a computer run: npx playwright install chromium' };
  }
  return { ok: true, pw };
}
