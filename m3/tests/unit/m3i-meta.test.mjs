// M3-i: page description and link-preview tags in the exported file. Pure Node: html-doc.js and the shared schema only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDocument } from '../../src/html-doc.js';
import { validateUserPuckData, validateAiPage } from '../../shared/page-schema.js';
import { seedFromIdea, DEFAULT_INPUT } from '../../src/seed.js';
test('description becomes escaped search and preview tags; no description means no empty tags', () => {
  const h = buildDocument({ title: 'Tutor "Pro" <b>', description: '  Book a home tutor\n in two taps. <script>x</script> & more  ', bodyHtml: '<p>x</p>', css: '' });
  assert.match(h, /<meta name="description" content="Book a home tutor in two taps\. &lt;script&gt;x&lt;\/script&gt; &amp; more">/);
  assert.match(h, /<meta property="og:description" content="Book a home tutor/);
  assert.match(h, /<meta property="og:title" content="Tutor &quot;Pro&quot; &lt;b&gt;">/); assert.match(h, /<title>Tutor &quot;Pro&quot; &lt;b&gt;<\/title>/);
  assert.doesNotMatch(h, /<script>x/);
  const none = buildDocument({ title: 'T', bodyHtml: '', css: '' }); assert.doesNotMatch(none, /name="description"/); assert.match(none, /og:title/);
  assert.equal((buildDocument({ title: 'T', description: 'x'.repeat(900), bodyHtml: '', css: '' }).match(/name="description" content="(x+)"/) || [])[1].length, 300);
});
test('saved and imported projects keep the description; AI answers are unaffected', () => {
  const d = seedFromIdea(DEFAULT_INPUT).data; d.root.props.description = 'Trusted home cleaning in Hyderabad.';
  const r = validateUserPuckData(d); assert.equal(r.ok, true); assert.equal(r.data.root.props.description, 'Trusted home cleaning in Hyderabad.');
  const old = seedFromIdea(DEFAULT_INPUT).data; delete old.root.props.description; assert.equal(validateUserPuckData(old).ok, true, 'projects saved before M3-i still load');
  const ai = { title: 'A page', theme: 'light', blocks: [{ type: 'Hero', props: { heading: 'Hello', text: 'World', buttonLabel: 'Go', buttonLink: '#contact' } }] };
  assert.equal(validateAiPage(ai).ok, true, 'AI page without a description is still valid');
  assert.equal(validateAiPage({ ...ai, description: 'x' }).ok, false, 'AI still may not add unknown fields');
});
