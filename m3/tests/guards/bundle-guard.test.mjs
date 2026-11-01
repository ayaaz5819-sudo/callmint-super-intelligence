// GUARD 1: happy-dom must never be part of a browser bundle.
// Method: run the real Vite build (both builds) in memory and record every module that ends up in the output.
// Limits (read before relying on this):
//  - It checks the builds as configured in this project today. A different bundler, config or build target is not covered.
//  - It proves happy-dom is NOT IN THE BUNDLE. It does not remove happy-dom from node_modules or fix the advisory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { readFileSync } from 'node:fs';

const FORBIDDEN = [/[\\/]node_modules[\\/]happy-dom[\\/]/, /[\\/]@tiptap[\\/]html[\\/]dist[\\/]server[\\/]/];

async function bundledModules(transport) {
  const prev = process.env.VITE_AI_TRANSPORT;
  if (transport) process.env.VITE_AI_TRANSPORT = transport; else delete process.env.VITE_AI_TRANSPORT;
  const ids = new Set(); let code = '';
  try {
    await build({
      configFile: 'vite.config.js', logLevel: 'silent',
      build: { write: false, emptyOutDir: false },
      plugins: [{ name: 'record-modules', generateBundle(_, bundle) {
        for (const c of Object.values(bundle)) if (c.type === 'chunk') { (c.moduleIds || Object.keys(c.modules || {})).forEach(id => ids.add(id)); code += c.code; }
      } }],
    });
  } finally { if (prev === undefined) delete process.env.VITE_AI_TRANSPORT; else process.env.VITE_AI_TRANSPORT = prev; }
  return { ids: [...ids], code };
}

for (const [label, transport] of [['backend build', undefined], ['preview build', 'inline-demo']]) {
  test(`${label}: no happy-dom or tiptap server code in the bundle`, async () => {
    const { ids, code } = await bundledModules(transport);
    assert.ok(ids.length > 100, `module list looks complete (${ids.length} modules)`);
    // Positive control: the check really sees third-party modules, including tiptap's BROWSER build.
    assert.ok(ids.some(id => /[\\/]@puckeditor[\\/]core[\\/]/.test(id)), 'Puck modules are visible to the check');
    assert.ok(ids.some(id => /[\\/]@tiptap[\\/]html[\\/]dist[\\/]index\.js$/.test(id)), 'tiptap browser build is visible to the check');
    const bad = ids.filter(id => FORBIDDEN.some(r => r.test(id)));
    assert.deepEqual(bad, [], 'forbidden modules found in bundle');
    // Second, independent layer: text markers taken from happy-dom's own source must not appear in the output.
    for (const marker of ['ECMAScriptModuleCompiler', 'disableJavaScriptEvaluation', 'happy-dom']) assert.equal(code.includes(marker), false, `marker "${marker}" in bundle`);
  });
}

test('marker self-check: the text markers really occur in happy-dom and tiptap server code', () => {
  const hd = readFileSync('node_modules/happy-dom/lib/module/ECMAScriptModuleCompiler.js', 'utf8');
  assert.ok(hd.includes('ECMAScriptModuleCompiler'));
  const tip = readFileSync('node_modules/@tiptap/html/dist/server/index.js', 'utf8');
  assert.ok(tip.includes('disableJavaScriptEvaluation') && tip.includes('happy-dom'));
});

test('negative control: the same detector DOES flag a bundle that pulls in happy-dom', async () => {
  const ids = new Set();
  await build({
    configFile: false, logLevel: 'silent', root: process.cwd(),
    build: { write: false, emptyOutDir: false, rolldownOptions: { input: 'virtual:guard-negative', external: id => id.startsWith('node:') } },
    plugins: [
      { name: 'virtual-entry', resolveId: id => (id === 'virtual:guard-negative' ? '\0guard-negative' : null), load: id => (id === '\0guard-negative' ? "import { generateHTML } from '@tiptap/html/server'; console.log(generateHTML);" : null) },
      { name: 'record-modules', generateBundle(_, bundle) { for (const c of Object.values(bundle)) if (c.type === 'chunk') (c.moduleIds || Object.keys(c.modules || {})).forEach(id => ids.add(id)); } },
    ],
  });
  const bad = [...ids].filter(id => FORBIDDEN.some(r => r.test(id)));
  assert.ok(bad.some(id => /happy-dom/.test(id)), `detector caught happy-dom (${bad.length} forbidden modules)`);
});
