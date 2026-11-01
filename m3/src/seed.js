// Turns the existing App Builder inputs (idea, kind, audience, features) into Puck page data.
// Plain templates. NO AI is used here.
import { lines, clip } from './safe.js';

export const KINDS = {
  landing: 'Business landing page',
  booking: 'Booking request page',
  directory: 'Service directory',
  calculator: 'Simple calculator tool',
};

function titleFrom(idea) {
  const s = clip(String(idea || '').replace(/[.!?]+$/, ''), 64);
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'My starter page';
}

export function seedFromIdea(input = {}) {
  const idea = clip(input.idea, 300);
  const kind = KINDS[input.kind] ? input.kind : 'landing';
  const audience = clip(input.audience, 160) || 'your customers';
  const feats = lines(input.features).slice(0, 8).map(f => clip(f, 120));
  const title = titleFrom(idea);
  let n = 0;
  const block = (type, props) => ({ type, props: { id: `${type}-seed-${++n}`, ...props } });

  const content = [
    block('Hero', {
      heading: title,
      text: `Made for ${audience}. ${idea}`.trim(),
      buttonLabel: kind === 'booking' ? 'Request a booking' : 'Get in touch',
      buttonLink: kind === 'booking' ? '#booking' : '#contact',
    }),
    block('Features', {
      heading: kind === 'directory' ? 'Services' : 'What you get',
      items: (feats.length ? feats : ['Clear description', 'Easy contact', 'Works on phones'])
        .map(t => ({ title: t, text: '' })),
    }),
  ];
  if (kind === 'booking') {
    content.push(block('BookingForm', {
      heading: 'Request a booking',
      text: 'Choose a service and a preferred day. We reply to confirm.',
      email: 'hello@example.com',
      services: feats.slice(0, 4).join('\n') || 'Standard visit',
      buttonLabel: 'Send booking request',
    }));
  }
  content.push(block('FAQ', {
    heading: 'Questions',
    items: [
      { q: `Who is this for?`, a: `It is made for ${audience}.` },
      { q: 'How do I get started?', a: 'Use the contact details below and we will reply.' },
    ],
  }));
  content.push(block('Contact', { heading: 'Get in touch', text: 'We usually reply within a day.', email: 'hello@example.com', phone: '' }));

  const notes = [];
  if (kind === 'calculator') notes.push('Calculators need interactive code. That is planned for a later milestone, so this draft is an information page about the tool.');
  return { data: { root: { props: { title, theme: 'midnight' } }, content, zones: {} }, notes };
}

export const DEFAULT_INPUT = {
  idea: 'A booking page for a home cleaning business',
  kind: 'booking',
  audience: 'People looking for a trusted cleaner',
  features: 'Deep cleaning\nRegular weekly cleaning\nMove-out cleaning',
};

// ---- M3-a: template plan and page-from-plan (used when AI is off or fails). NO AI. ----
const BOOKING_BLOCKS = ['Hero', 'Features', 'BookingForm', 'FAQ', 'Contact'];
const BASIC_BLOCKS = ['Hero', 'Features', 'FAQ', 'Contact'];

export function planFromIdea(input = {}) {
  const kind = KINDS[input.kind] ? input.kind : 'landing';
  const strip = s => String(s || '').replace(/[<>]/g, ' '); // plans reject markup-like text; templates never produce it
  return {
    name: clip(titleFrom(strip(input.idea)), 60),
    audience: clip(strip(input.audience), 160) || 'Local customers',
    problem: clip(strip(input.idea), 300) || 'Describe the problem this page solves.',
    features: lines(strip(input.features)).slice(0, 6).map(f => clip(f, 80)),
    blocks: kind === 'booking' ? BOOKING_BLOCKS.slice() : BASIC_BLOCKS.slice(),
  };
}

export function seedFromPlan(plan, kind = 'landing') {
  let n = 0;
  const block = (type, props) => ({ type, props: { id: `${type}-plan-${++n}`, ...props } });
  const feats = plan.features.length ? plan.features : ['Clear description', 'Easy contact', 'Works on phones'];
  const make = {
    Hero: () => block('Hero', { heading: plan.name, text: `Made for ${plan.audience}. ${plan.problem}`.trim(), buttonLabel: plan.blocks.includes('BookingForm') ? 'Request a booking' : 'Get in touch', buttonLink: plan.blocks.includes('BookingForm') ? '#booking' : (plan.blocks.includes('Contact') ? '#contact' : '') }),
    Features: () => block('Features', { heading: 'What you get', items: feats.map(t => ({ title: t, text: '' })) }),
    Pricing: () => block('Pricing', { heading: 'Pricing', plans: [{ name: 'Standard', price: 'Ask for a quote', note: '', includes: 'Add what is included' }] }),
    BookingForm: () => block('BookingForm', { heading: 'Request a booking', text: 'Choose a service and a preferred day. We reply to confirm.', email: 'hello@example.com', services: feats.slice(0, 4).join('\n'), buttonLabel: 'Send booking request' }),
    FAQ: () => block('FAQ', { heading: 'Questions', items: [{ q: 'Who is this for?', a: `It is made for ${plan.audience}.` }, { q: 'How do I get started?', a: 'Use the contact details on this page.' }] }),
    Contact: () => block('Contact', { heading: 'Get in touch', text: 'We usually reply within a day.', email: 'hello@example.com', phone: '' }),
  };
  return { root: { props: { title: plan.name, theme: 'midnight' } }, content: plan.blocks.map(t => make[t]()), zones: {} };
}
