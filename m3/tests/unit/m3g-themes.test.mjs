// M3-g: the four page styles are all defined, and their text, link and button colours are readable. Pure Node: reads theme.css only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../../src/theme.css', import.meta.url), 'utf8');
const VARS = ['--cm-bg', '--cm-surface', '--cm-ink', '--cm-dim', '--cm-line', '--cm-accent', '--cm-accent-2', '--cm-on-accent'];
function block(sel) { const i = css.indexOf(sel + ' {'); assert.ok(i >= 0, sel + ' is missing'); const j = css.indexOf('}', i); const o = {}; for (const m of css.slice(i, j).matchAll(/(--cm-[a-z0-9-]+):\s*([^;]+);/g)) o[m[1]] = m[2].trim(); return o; }
const theme = { midnight: block('.cm-site'), light: block('.cm-site[data-theme="light"]'), ocean: block('.cm-site[data-theme="ocean"]'), sunset: block('.cm-site[data-theme="sunset"]') };
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
test('all four themes define every colour variable', () => { for (const [n, t] of Object.entries(theme)) for (const v of VARS) assert.ok(t[v], `${n} is missing ${v}`); });
test('Ocean and Sunset: text, links and button labels reach at least 4.5:1 (WCAG AA)', () => {
  for (const n of ['ocean', 'sunset']) { const t = theme[n];
    const pairs = { 'text on page': [t['--cm-ink'], t['--cm-bg']], 'text on surface': [t['--cm-ink'], t['--cm-surface']], 'soft text on page': [t['--cm-dim'], t['--cm-bg']], 'soft text on surface': [t['--cm-dim'], t['--cm-surface']],
      'link on page': [t['--cm-accent-2'], t['--cm-bg']], 'link on surface': [t['--cm-accent-2'], t['--cm-surface']], 'button label on accent': [t['--cm-on-accent'], t['--cm-accent']], 'button label on accent 2': [t['--cm-on-accent'], t['--cm-accent-2']] };
    for (const [what, [a, b]] of Object.entries(pairs)) assert.ok(ratio(a, b) >= 4.5, `${n}: ${what} is ${ratio(a, b).toFixed(2)}:1`); }
});
test('Ocean and Sunset form fields get a visible border (dim text colour, at least 3:1 on the field)', () => {
  assert.match(css, /\[data-theme="ocean"\] \.cm-form input[\s\S]*?border-color: var\(--cm-dim\)/);
  for (const n of ['ocean', 'sunset']) assert.ok(ratio(theme[n]['--cm-dim'], theme[n]['--cm-surface']) >= 3, n);
});
test('Midnight and Light keep their original colours', () => {
  assert.deepEqual([theme.midnight['--cm-bg'], theme.midnight['--cm-accent'], theme.light['--cm-bg'], theme.light['--cm-accent-2']], ['#070f24', '#3be8b0', '#f5f8fc', '#1c64d8']);
});

// ---- the shared page schema: saved/imported projects keep all four themes; AI answers stay limited to Midnight and Light ----
import { validateAiPage, validateUserPuckData, describeSchemaForPrompt } from '../../shared/page-schema.js';
import { seedFromIdea, DEFAULT_INPUT } from '../../src/seed.js';
const proj = theme => { const d = seedFromIdea(DEFAULT_INPUT).data; d.root.props.theme = theme; return d; };
test('saved, imported and Versions projects keep all four themes; other values are not accepted', () => {
  for (const t of ['midnight', 'light', 'ocean', 'sunset']) { const r = validateUserPuckData(proj(t)); assert.equal(r.ok, true, t); assert.equal(r.data.root.props.theme, t, t); }
  for (const t of ['LIGHT', 'ocean ', '<b>x</b>', 'neon', 5]) { const r = validateUserPuckData(proj(t)); assert.ok(!r.ok || r.data.root.props.theme === 'midnight', JSON.stringify(t) + ' must not be kept as a theme'); }
});
test('AI answers are unchanged: still only midnight or light, and the AI prompt still says so', () => {
  const page = theme => ({ title: 'A page', theme, blocks: [{ type: 'Hero', props: { heading: 'Hello', text: 'World', buttonLabel: 'Go', buttonLink: '#contact' } }] });
  assert.equal(validateAiPage(page('light')).ok, true);
  for (const t of ['ocean', 'sunset']) assert.equal(validateAiPage(page(t)).ok, false, 'AI may not choose ' + t);
  assert.match(describeSchemaForPrompt(), /"midnight"\|"light"/);
  assert.doesNotMatch(describeSchemaForPrompt(), /ocean|sunset/);
});
