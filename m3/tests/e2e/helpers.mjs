// Shared browser-test helpers. Uses a Playwright installed on the machine (a TEST-ONLY tool, deliberately not a project
// dependency). If the runtime is missing or the platform is unsupported (e.g. Android/Termux), this fails with a clear
// reason instead of a bare MODULE_NOT_FOUND. Serves dist/ from a local server.
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { detectE2eRuntime } from './runtime.mjs';

const runtime = detectE2eRuntime();
if (!runtime.ok) throw new Error(`BROWSER TESTS BLOCKED (${runtime.kind}): ${runtime.message}`);
export const pw = runtime.pw;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
// Serves one built HTML file. Requests to /api/* are forwarded to a private backend when opts.api() returns its URL;
// otherwise they fail like an unreachable backend.
export async function serve(dir = 'dist', opts = {}) {
  const file = opts.file || 'callmint-builder-m2.html';
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.startsWith('/api/')) {
      const target = opts.api && opts.api();
      if (!target) { req.socket.destroy(); return; }
      const up = request(target + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on('error', () => req.socket.destroy());
      req.pipe(up); return;
    }
    const f = join(dir, path === '/' ? file : path);
    try { res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(await readFile(f)); }
    catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); }) };
}

// Opens a page and records console errors, page errors and any request that leaves localhost.
export async function openPage(browser, url, contextOptions = {}) {
  const context = await browser.newContext({ acceptDownloads: true, ...contextOptions });
  const page = await context.newPage();
  const problems = { console: [], page: [], external: [] };
  page.on('console', m => { if (m.type() === 'error') problems.console.push(m.text()); });
  page.on('pageerror', e => problems.page.push(String(e)));
  page.on('request', r => { const u = r.url(); if (!/^(http:\/\/127\.0\.0\.1|data:|blob:|about:)/.test(u)) problems.external.push(u); });
  await page.goto(url);
  await page.locator('.cm-site').first().waitFor({ timeout: 15000 });
  return { context, page, problems };
}
export const canvas = page => page.locator('.cm-site');
