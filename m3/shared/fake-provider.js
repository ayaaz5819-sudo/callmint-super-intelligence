// FAKE provider: returns fixed, template-built answers. NO AI, NO network, NO key.
// Scenarios exist so every failure path can be tested on purpose.
import { lines, clip } from '../src/safe.js';

export const FAKE_SCENARIOS = ['valid', 'fixable', 'malformed', 'oversized', 'html', 'badtype', 'badlink', 'toomany', 'unknownblock', 'slow', 'error'];

function blocksFor(input, ctx) {
  const { feats, audience, title } = ctx;
  return {
    Hero: { type: 'Hero', props: { heading: clip(title.charAt(0).toUpperCase() + title.slice(1), 120), text: clip(`For ${audience}: a simple, trustworthy way to get started.`, 400), buttonLabel: input.kind === 'booking' ? 'Book a visit' : 'Get in touch', buttonLink: input.kind === 'booking' ? '#booking' : '#contact' } },
    Features: { type: 'Features', props: { heading: 'Why people choose us', items: (feats.length ? feats : ['Clear service', 'Quick replies', 'Fair pricing']).map(t => ({ title: t, text: `Explained clearly for ${clip(audience, 60)}.` })) } },
    Pricing: { type: 'Pricing', props: { heading: 'Pricing', plans: [{ name: 'Standard', price: 'Ask for a quote', note: '', includes: 'Friendly service\nClear quote first' }, { name: 'Regular', price: 'Ask for a quote', note: 'repeat customers', includes: 'Priority booking\nSame team each time' }] } },
    BookingForm: { type: 'BookingForm', props: { heading: 'Book a visit', text: 'Pick a service and a day. We confirm by email.', email: 'hello@example.com', services: (feats.slice(0, 4).join('\n') || 'Standard visit'), buttonLabel: 'Send request' } },
    FAQ: { type: 'FAQ', props: { heading: 'Common questions', items: [{ q: 'How quickly do you reply?', a: 'Usually within one working day.' }, { q: 'Who is this for?', a: clip(`It is made for ${audience}.`, 600) }] } },
    Contact: { type: 'Contact', props: { heading: 'Contact us', text: 'Tell us what you need.', email: 'hello@example.com', phone: '' } },
  };
}

function validAnswer(input) {
  const plan = input.plan;
  const feats = (plan ? plan.features : lines(input.features).slice(0, 6)).map(f => clip(f, 80));
  const title = clip((plan ? plan.name : input.idea).replace(/[.!?]+$/, ''), 80);
  const audience = clip((plan ? plan.audience : input.audience) || 'your customers', 120);
  const all = blocksFor(input, { feats, audience, title });
  const order = plan ? plan.blocks : ['Hero', 'Features', 'Pricing', ...(input.kind === 'booking' ? ['BookingForm'] : []), 'FAQ', 'Contact'];
  return { title, theme: 'midnight', blocks: order.map(t => all[t]) };
}

/** A plan the fake provider "suggests". Includes Pricing, which the template plan does not, so tests can tell them apart. */
export function fakePlanAnswer(input) {
  return {
    name: clip(input.idea.replace(/[.!?]+$/, ''), 60),
    audience: clip(input.audience || 'Local customers', 160),
    problem: clip(`People need a quick, trustworthy way to ${input.kind === 'booking' ? 'book' : 'contact'} this business.`, 300),
    features: lines(input.features).slice(0, 6).map(f => clip(f, 80)),
    blocks: ['Hero', 'Features', 'Pricing', ...(input.kind === 'booking' ? ['BookingForm'] : []), 'FAQ', 'Contact'],
  };
}

/** A blueprint the fake provider "writes" (M3-b). Plain text only, so it passes the real checks. */
export function fakeBlueprintAnswer(input) {
  const f = lines(input.features).slice(0, 6).map(v => clip(v, 120));
  return {
    problem: [clip(`Starting belief: ${input.problem}`, 240), 'Test it: ask 10 people how often this happens and what they do about it today.'],
    users: [clip(`First group: ${input.users}`, 240), 'Narrow it to one specific kind of person for version 1.'],
    features: f.length ? f.map((v, i) => (i < 3 ? v : `Later: ${v}`)) : ['One core feature that solves the problem'],
    journey: ['They find it and understand it in one screen.', 'They complete the first useful action.', 'They see a clear result and come back.'],
    scope: [clip(`Version 1: ${f.slice(0, 3).join('; ') || 'the core feature'}`, 240), 'Not yet: accounts, payments and extra platforms.'],
    roadmap: ['Weeks 1-2: sketch screens and show five people.', 'Weeks 3-4: build the smallest working version.', 'Weeks 5-8: test with 10 real people and fix what confuses them.'],
    validation: ['Talk to 10 people from the first group.', 'Ask whether they would pay or pre-order, and write down the honest answer.'],
  };
}
function blueprintScenario(scenario, input, calls, usage) {
  const good = fakeBlueprintAnswer(input);
  const json = o => ({ text: JSON.stringify(o), usage });
  switch (scenario) {
    case 'valid': return { text: '```json\n' + JSON.stringify(good, null, 2) + '\n```', usage };
    case 'fixable': return calls === 1 ? json({ ...good, journey: 'not a list' }) : json(good);
    case 'malformed': return { text: 'Here is your blueprint: {"problem": [', usage };
    case 'oversized': return json({ ...good, problem: ['x'.repeat(20000)] });
    case 'html': return json({ ...good, users: ['<img src=x onerror=alert(1)>'] });
    case 'badtype': return json({ ...good, features: [7] });
    case 'badlink': return json({ ...good, validation: ['Visit javascript:alert(1)'] });
    case 'toomany': return json({ ...good, roadmap: Array.from({ length: 9 }, (_, i) => `Week ${i}`) });
    case 'unknownblock': return json({ ...good, script: ['x'] });
  }
  return null; // 'error' and 'slow' use the shared cases below
}

function planScenario(scenario, input, calls, usage) {
  const good = fakePlanAnswer(input);
  const json = o => ({ text: JSON.stringify(o), usage });
  switch (scenario) {
    case 'valid': return { text: '```json\n' + JSON.stringify(good, null, 2) + '\n```', usage };
    case 'fixable': return calls === 1 ? json({ ...good, blocks: 'Hero' }) : json(good);
    case 'malformed': return { text: 'Here is a plan: {"name": ', usage };
    case 'oversized': return json({ ...good, problem: 'x'.repeat(20000) });
    case 'html': return json({ ...good, name: '<img src=x onerror=alert(1)>' });
    case 'badtype': return json({ ...good, features: 'not a list' });
    case 'badlink': return json({ ...good, problem: 'Visit javascript:alert(1)' });
    case 'toomany': return json({ ...good, features: Array.from({ length: 9 }, (_, i) => `Feature ${i}`) });
    case 'unknownblock': return json({ ...good, blocks: ['Hero', 'Script'] });
  }
  return null;
}

export function createFakeProvider({ scenario = 'valid' } = {}) {
  if (!FAKE_SCENARIOS.includes(scenario)) throw new Error(`Unknown fake scenario "${scenario}"`);
  let calls = 0;
  return {
    name: 'fake',
    isRealAI: false,
    get calls() { return calls; },
    async complete({ task, input, signal }) {
      calls++;
      const usage = { inputTokens: 0, outputTokens: 0 };
      if (task === 'plan') { const r = planScenario(scenario, input, calls, usage); if (r) return r; }
      if (task === 'blueprint') { const r = blueprintScenario(scenario, input, calls, usage); if (r) return r; }
      const good = validAnswer(input);
      const json = o => ({ text: JSON.stringify(o), usage });
      switch (scenario) {
        case 'valid': return { text: '```json\n' + JSON.stringify(good, null, 2) + '\n```', usage };
        case 'fixable': return calls === 1 ? json({ ...good, blocks: [{ type: 'Hero', props: { heading: 7 } }] }) : json(good);
        case 'malformed': return { text: 'Sure! Here is your page: {"title": "oops", "blocks": [', usage };
        case 'oversized': return json({ ...good, title: 'x'.repeat(70000) });
        case 'html': return json({ ...good, blocks: [{ ...good.blocks[0], props: { ...good.blocks[0].props, heading: '<img src=x onerror=alert(1)>' } }, ...good.blocks.slice(1)] });
        case 'badtype': return json({ ...good, blocks: [{ type: 'Features', props: { heading: 'x', items: 'not a list' } }] });
        case 'badlink': return json({ ...good, blocks: [{ ...good.blocks[0], props: { ...good.blocks[0].props, buttonLink: 'javascript:alert(1)' } }] });
        case 'toomany': return json({ ...good, blocks: Array.from({ length: 13 }, () => good.blocks[0]) });
        case 'unknownblock': return json({ ...good, blocks: [{ type: 'Script', props: {} }] });
        case 'error': throw new Error('fake provider failure');
        case 'slow': return new Promise((_, reject) => {
          const t = setTimeout(() => reject(new Error('fake slow provider gave up')), 120000);
          signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); }, { once: true });
        });
      }
    },
  };
}
