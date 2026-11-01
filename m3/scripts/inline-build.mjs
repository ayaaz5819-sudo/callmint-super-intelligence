// Turns Vite's dist/ output into ONE self-contained HTML file (for the private preview link).
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
let html = readFileSync('dist/index.html', 'utf8');
const assets = readdirSync('dist/assets');
html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/assets\/([^"]+)"[^>]*>/g, (_, f) =>
  `<style>${readFileSync('dist/assets/' + f, 'utf8').replace(/<\/style/gi, '<\\/style')}</style>`);
let js = '';
html = html.replace(/<script type="module"[^>]*src="\.\/assets\/([^"]+)"[^>]*><\/script>/g, (_, f) => {
  js = readFileSync('dist/assets/' + f, 'utf8').replaceAll('/brand/callmint-logo-header.png', 'data:image/png;base64,' + readFileSync('public/brand/callmint-logo-header.png').toString('base64')).replace(/<\/script/gi, '<\\/script')
    .replace(/\uFFFD/g, '\\uFFFD'); // write the replacement character as an escape (same meaning in JS)
  return '';
});
if (!js) throw new Error('No module script found in dist/index.html');

html = html.replace('</body>', () => `<script type="module">${js}</script>\n</body>`); // function form: JS may contain $ patterns
if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('Un-inlined asset reference left: ' + assets.join(','));
if (html.includes('\uFFFD')) throw new Error('Literal U+FFFD left in output');
const out = process.argv[2] === 'preview' ? 'dist-preview/callmint-builder-m2-preview.html' : 'dist/callmint-builder-m2.html';
mkdirSync(out.split('/')[0], { recursive: true });
writeFileSync(out, html);
console.log(`Inlined build: ${out} (${(html.length / 1024).toFixed(0)} KB)`);
