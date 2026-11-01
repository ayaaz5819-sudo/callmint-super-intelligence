// Scans every package in node_modules (all levels) and fails on copyleft or unknown licences.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

// Weak-copyleft licences: allowed ONLY in build-time tools (never shipped), always printed for review.
const REVIEW = new Set(['MPL-2.0']);

const ALLOWED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'BlueOak-1.0.0', 'CC0-1.0', 'Unlicense', 'Python-2.0', 'CC-BY-4.0']);
const BLOCKED = /\b(A?GPL|LGPL|SSPL|EUPL|CPAL|OSL|FSL|BUSL|Commons-Clause)\b/i;
const seen = new Map();

function licenceOf(pkg) {
  let l = pkg.license ?? pkg.licenses;
  if (Array.isArray(l)) l = l.map(x => (typeof x === 'string' ? x : x.type)).join(' OR ');
  else if (l && typeof l === 'object') l = l.type;
  return l ? String(l).trim() : '';
}
function ok(expr) {
  if (!expr || BLOCKED.test(expr)) return false;
  const parts = expr.replace(/[()]/g, '').split(/\s+(?:OR|AND)\s+/);
  const isOr = /\sOR\s/.test(expr) && !/\sAND\s/.test(expr);
  return isOr ? parts.some(p => ALLOWED.has(p)) : parts.every(p => ALLOWED.has(p));
}
function walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    if (!statSync(p).isDirectory()) continue;
    if (name.startsWith('@')) { walk(p); continue; }
    const pj = join(p, 'package.json');
    if (existsSync(pj)) {
      const pkg = JSON.parse(readFileSync(pj, 'utf8'));
      if (pkg.name && pkg.version) seen.set(`${pkg.name}@${pkg.version}`, licenceOf(pkg));
    }
    walk(join(p, 'node_modules'));
  }
}
walk('node_modules');

// Packages that end up in the app users run (production tree, no build tools).
const prod = new Set();
(function collect(node) {
  for (const [name, d] of Object.entries(node.dependencies || {})) { if (d.version) prod.add(`${name}@${d.version}`); collect(d); }
})(JSON.parse(execSync('npm ls --omit=dev --all --json', { encoding: 'utf8' })));

const counts = {}, bad = [], review = [];
for (const [id, lic] of [...seen].sort()) {
  counts[lic || 'UNKNOWN'] = (counts[lic || 'UNKNOWN'] || 0) + 1;
  if (ok(lic)) continue;
  if (REVIEW.has(lic) && !prod.has(id)) review.push(`${id}: ${lic} (build tool only, not shipped)`);
  else bad.push(`${id}: ${lic || 'UNKNOWN'}${prod.has(id) ? ' (SHIPPED)' : ''}`);
}
console.log(`Production (shipped) packages: ${prod.size}`);
console.log(`Scanned ${seen.size} packages.`);
for (const [l, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`  ${l}: ${n}`);
if (review.length) { console.log('\nFLAGGED FOR FOUNDER REVIEW:'); review.forEach(r => console.log('  ' + r)); }
if (bad.length) { console.log('\nNOT ALLOWED:'); bad.forEach(b => console.log('  ' + b)); process.exit(1); }
console.log(`\nLicence check PASSED for shipped code. ${review.length} build-only item(s) flagged above.`);
