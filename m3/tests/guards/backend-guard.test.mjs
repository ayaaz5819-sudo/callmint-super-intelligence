// GUARD 2: the backend must not load Puck, tiptap, happy-dom — or any npm package at all.
// Layer A (static): follow every import from backend/server.mjs through our own files.
// Layer B (runtime): start the real backend with a Node module hook, serve real requests, record every module loaded.
// Limits (read before relying on this):
//  - Layer A only understands literal import/export statements. It therefore FAILS on anything it cannot read
//    (require, createRequire, import(variable)), instead of silently passing.
//  - Layer B only sees code paths that actually ran: health check, a valid draft, and error/timeout paths.
//  - Neither layer covers servers or scripts outside backend/ that might be added later.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { builtinModules } from 'node:module';

const ROOT = process.cwd();
const BUILTINS = new Set(builtinModules.flatMap(m => [m, `node:${m}`]));
const IMPORT_RE = /\b(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const UNREADABLE_RE = /\brequire\s*\(|\bcreateRequire\b|\bimport\s*\(\s*[^'"\s)]/;

function walk(entry) {
  const seen = new Set(), external = new Set(), unreadable = [];
  (function visit(file) {
    if (seen.has(file)) return; seen.add(file);
    const src = readFileSync(file, 'utf8');
    if (UNREADABLE_RE.test(src)) unreadable.push(file);
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] || m[2];
      if (spec.startsWith('.') || spec.startsWith('/')) { const f = resolve(dirname(file), spec); assert.ok(existsSync(f), `import not found: ${spec} in ${file}`); visit(f); }
      else external.add(spec);
    }
  })(resolve(ROOT, entry));
  return { files: [...seen].map(f => f.replace(ROOT + '/', '')), external: [...external], unreadable: unreadable.map(f => f.replace(ROOT + '/', '')) };
}

test('static: backend import graph uses only our files and Node built-ins', () => {
  const g = walk('backend/server.mjs');
  assert.ok(g.files.includes('shared/page-schema.js') && g.files.includes('shared/fake-provider.js'), `walk reached shared files: ${g.files.join(', ')}`);
  assert.deepEqual(g.external.filter(s => !BUILTINS.has(s)), [], 'npm packages imported by the backend');
  assert.deepEqual(g.unreadable, [], 'files the static check cannot fully read');
});

test('static negative controls: the same walker flags a package import and unreadable require() code', () => {
  const a = walk('tests/guards/fixtures/bad-imports-puck.mjs');
  assert.ok(a.external.includes('@puckeditor/core'), 'package import detected');
  const b = walk('tests/guards/fixtures/bad-uses-require.mjs');
  assert.deepEqual(b.unreadable, ['tests/guards/fixtures/bad-uses-require.mjs'], 'unreadable code detected');
});

function traceRun(args, env = {}, onReady) {
  const dir = mkdtempSync(join(tmpdir(), 'guard-')), trace = join(dir, 'trace.txt');
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, ['--import', resolve(ROOT, 'tests/guards/trace-hooks.mjs'), ...args], { cwd: ROOT, env: { ...process.env, ...env, GUARD_TRACE_FILE: trace } });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (m && onReady && !p._ready) { p._ready = true; onReady(`http://127.0.0.1:${m[1]}`).then(() => p.kill(), e => { p.kill(); fail(e); }); } });
    p.stderr.on('data', d => { err += d; });
    p.on('exit', () => { try { done({ loaded: existsSync(trace) ? readFileSync(trace, 'utf8').split('\n').filter(Boolean) : [], out, err }); } catch (e) { fail(e); } });
    if (!onReady) p.stdin.end();
  });
}

test('runtime: the running backend loads nothing from node_modules (health, valid draft, error and timeout paths)', async () => {
  const body = JSON.stringify({ idea: 'A booking page for home tutors', kind: 'booking' });
  const post = (base, extra = {}) => fetch(base + '/api/page-draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(body), ...extra }) });
  const { loaded, err } = await traceRun(['backend/server.mjs'], { PORT: '0', PROVIDER_TIMEOUT_MS: '300', AI_DAILY_PER_CLIENT: '50' }, async base => {
    assert.equal((await fetch(base + '/api/health')).status, 200);
    assert.equal((await post(base)).status, 200);
    for (const s of ['html', 'malformed', 'error', 'slow', 'fixable']) await post(base, { testScenario: s });
  });
  assert.ok(loaded.some(u => u.endsWith('/backend/server.mjs')) && loaded.some(u => u.endsWith('/shared/page-schema.js')), `trace captured our modules (${loaded.length} entries) ${err}`);
  const pkgs = loaded.filter(u => u.includes('/node_modules/'));
  assert.deepEqual(pkgs, [], 'npm modules loaded at runtime');
  assert.deepEqual(loaded.filter(u => !u.startsWith('file:') && !u.startsWith('node:')), [], 'only local files and built-ins');
});

test('runtime negative control: the same trace DOES see happy-dom when tiptap server code is loaded', async () => {
  const { loaded } = await traceRun(['--input-type=module', '-e', "await import('@tiptap/html/server')"]);
  assert.ok(loaded.some(u => /\/node_modules\/happy-dom\//.test(u)), 'trace caught happy-dom');
});

// ---- M2-c additions ----
import { readdirSync } from 'node:fs';
function codeFiles(dir) { return readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? codeFiles(join(dir, d.name)) : /\.(m?js)$/.test(d.name) ? [join(dir, d.name)] : []); }

test('static (M2-c): the only internet address in backend/shared code is https://api.sinorouter.ai/v1', () => {
  const found = [];
  for (const f of [...codeFiles('backend'), ...codeFiles('shared')]) {
    for (const m of readFileSync(f, 'utf8').matchAll(/https?:\/\/[^\s'"`)\\]+/g)) found.push(`${f}: ${m[0].replace(/[.,;]+$/, '')}`);
  }
  // Allowed: the SinoRouter address; local addresses; the printed local listen address (http://${a.address}...);
  // and the literal placeholder "https://..." used in the AI instructions to describe allowed links.
  const notAllowed = found.filter(x => !/: https:\/\/api\.sinorouter\.ai\/v1$/.test(x) && !/: http:\/\/(127\.0\.0\.1|localhost|local)\b/.test(x)
    && !/server\.mjs: http:\/\/\$\{a\.address\}/.test(x) && !/page-schema\.js: https:\/\/(\.\.\.)?$/.test(x));
  assert.deepEqual(notAllowed, [], 'unexpected internet addresses');
  assert.ok(found.some(x => x.endsWith('https://api.sinorouter.ai/v1')), 'check really sees the SinoRouter address');
});

test('runtime (M2-c): in SinoRouter mode the backend still loads nothing from node_modules', async () => {
  const { loaded, err } = await traceRun(['backend/server.mjs'], {
    PORT: '0', AI_PROVIDER: 'sinorouter', SINOROUTER_LIVE: 'on', SINOROUTER_API_KEY: 'TEST-ONLY-NOT-A-REAL-KEY-0123456789', SINOROUTER_BASE_URL: 'http://127.0.0.1:9/v1',
  }, async base => { assert.equal((await (await fetch(base + '/api/health')).json()).provider, 'sinorouter'); });
  assert.ok(loaded.some(u => u.endsWith('/backend/providers/sinorouter.mjs')), `adapter was loaded ${err}`);
  assert.deepEqual(loaded.filter(u => u.includes('/node_modules/')), []);
});
