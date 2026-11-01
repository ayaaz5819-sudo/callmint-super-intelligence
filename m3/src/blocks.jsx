// The six CallMint blocks. Every block renders plain HTML that works with JavaScript turned off,
// so the same components power the editor canvas and the static HTML export.
import { safeHref, safeEmail, lines } from './safe.js';

const Hero = {
  label: 'Hero',
  fields: {
    heading: { type: 'text', label: 'Heading' },
    text: { type: 'textarea', label: 'Intro text' },
    buttonLabel: { type: 'text', label: 'Button label' },
    buttonLink: { type: 'text', label: 'Button link (#section, https:// or mailto:)' },
  },
  defaultProps: {
    heading: 'Your business, explained in one line',
    text: 'Say who you help and what changes for them.',
    buttonLabel: 'Get started',
    buttonLink: '#contact',
  },
  render: ({ heading, text, buttonLabel, buttonLink }) => (
    <section className="cm-block cm-hero" id="top">
      <h1>{heading}</h1>
      {text ? <p className="cm-lead">{text}</p> : null}
      {buttonLabel ? <a className="cm-btn" href={safeHref(buttonLink)}>{buttonLabel}</a> : null}
    </section>
  ),
};

const Features = {
  label: 'Features',
  fields: {
    heading: { type: 'text', label: 'Heading' },
    items: {
      type: 'array',
      label: 'Features',
      getItemSummary: (item, i) => item.title || `Feature ${i + 1}`,
      defaultItemProps: { title: 'New feature', text: '' },
      arrayFields: { title: { type: 'text', label: 'Title' }, text: { type: 'textarea', label: 'Description' } },
    },
  },
  defaultProps: {
    heading: 'What you get',
    items: [
      { title: 'Clear service description', text: 'Visitors understand what you offer in seconds.' },
      { title: 'Easy to contact', text: 'One obvious way to get in touch.' },
      { title: 'Works on phones', text: 'Readable on any screen size.' },
    ],
  },
  render: ({ heading, items = [] }) => (
    <section className="cm-block cm-features" id="features">
      {heading ? <h2>{heading}</h2> : null}
      <ul className="cm-grid">
        {items.map((it, i) => (
          <li key={i} className="cm-feature">
            <h3>{it.title}</h3>
            {it.text ? <p>{it.text}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  ),
};

const Pricing = {
  label: 'Pricing',
  fields: {
    heading: { type: 'text', label: 'Heading' },
    plans: {
      type: 'array',
      label: 'Plans',
      getItemSummary: (p, i) => p.name || `Plan ${i + 1}`,
      defaultItemProps: { name: 'New plan', price: '', note: '', includes: '' },
      arrayFields: {
        name: { type: 'text', label: 'Plan name' },
        price: { type: 'text', label: 'Price (as you want it shown)' },
        note: { type: 'text', label: 'Short note' },
        includes: { type: 'textarea', label: 'What is included (one per line)' },
      },
    },
  },
  defaultProps: {
    heading: 'Simple pricing',
    plans: [
      { name: 'Standard', price: '₹999', note: 'per visit', includes: 'One visit\nBasic support' },
      { name: 'Monthly', price: '₹3,499', note: 'per month', includes: 'Four visits\nPriority booking' },
    ],
  },
  render: ({ heading, plans = [] }) => (
    <section className="cm-block cm-pricing" id="pricing">
      {heading ? <h2>{heading}</h2> : null}
      <ul className="cm-grid">
        {plans.map((p, i) => (
          <li key={i} className="cm-plan">
            <h3>{p.name}</h3>
            <p className="cm-price">{p.price} {p.note ? <span>{p.note}</span> : null}</p>
            <ul>{lines(p.includes).map((x, j) => <li key={j}>{x}</li>)}</ul>
          </li>
        ))}
      </ul>
    </section>
  ),
};

const BookingForm = {
  label: 'Booking form',
  fields: {
    heading: { type: 'text', label: 'Heading' },
    text: { type: 'textarea', label: 'Text above the form' },
    email: { type: 'text', label: 'Send requests to (email)' },
    services: { type: 'textarea', label: 'Services to choose from (one per line)' },
    buttonLabel: { type: 'text', label: 'Button label' },
  },
  defaultProps: {
    heading: 'Request a booking',
    text: 'Choose a service and a preferred day. We reply to confirm.',
    email: 'hello@example.com',
    services: 'Standard visit\nExtended visit',
    buttonLabel: 'Send booking request',
  },
  render: ({ heading, text, email, services, buttonLabel }) => {
    const to = safeEmail(email);
    const opts = lines(services);
    return (
      <section className="cm-block cm-booking" id="booking">
        {heading ? <h2>{heading}</h2> : null}
        {text ? <p>{text}</p> : null}
        <form className="cm-form" action={to ? `mailto:${to}` : undefined} method="post" encType="text/plain">
          <label>Your name<input name="name" type="text" autoComplete="name" required /></label>
          <label>Your email<input name="email" type="email" autoComplete="email" required /></label>
          {opts.length ? (
            <label>Service<select name="service">{opts.map((o, i) => <option key={i}>{o}</option>)}</select></label>
          ) : null}
          <label>Preferred date<input name="date" type="date" /></label>
          <button className="cm-btn" type="submit" disabled={!to}>{buttonLabel || 'Send'}</button>
          <p className="cm-small">{to ? 'Opens your email app with the details filled in.' : 'Add a valid email address in the editor to turn this form on.'}</p>
        </form>
      </section>
    );
  },
};

const FAQ = {
  label: 'FAQ',
  fields: {
    heading: { type: 'text', label: 'Heading' },
    items: {
      type: 'array',
      label: 'Questions',
      getItemSummary: (q, i) => q.q || `Question ${i + 1}`,
      defaultItemProps: { q: 'New question', a: '' },
      arrayFields: { q: { type: 'text', label: 'Question' }, a: { type: 'textarea', label: 'Answer' } },
    },
  },
  defaultProps: {
    heading: 'Questions',
    items: [
      { q: 'How do I book?', a: 'Use the booking form or contact us directly.' },
      { q: 'Which areas do you cover?', a: 'Tell visitors where you work.' },
    ],
  },
  render: ({ heading, items = [] }) => (
    <section className="cm-block cm-faq" id="faq">
      {heading ? <h2>{heading}</h2> : null}
      {items.map((it, i) => (
        <details key={i}><summary>{it.q}</summary>{it.a ? <p>{it.a}</p> : null}</details>
      ))}
    </section>
  ),
};

const Contact = {
  label: 'Contact',
  fields: {
    heading: { type: 'text', label: 'Heading' },
    text: { type: 'textarea', label: 'Text' },
    email: { type: 'text', label: 'Email' },
    phone: { type: 'text', label: 'Phone (optional)' },
  },
  defaultProps: { heading: 'Get in touch', text: 'We usually reply within a day.', email: 'hello@example.com', phone: '' },
  render: ({ heading, text, email, phone }) => {
    const to = safeEmail(email);
    const tel = String(phone || '').replace(/[^\d+]/g, '');
    return (
      <section className="cm-block cm-contact" id="contact">
        {heading ? <h2>{heading}</h2> : null}
        {text ? <p>{text}</p> : null}
        <p className="cm-contact-links">
          {to ? <a className="cm-btn" href={`mailto:${to}`}>Email {to}</a> : null}
          {tel ? <a className="cm-btn cm-btn-quiet" href={`tel:${tel}`}>Call {phone}</a> : null}
        </p>
      </section>
    );
  },
};

export { BLOCK_TYPES } from './blocks-meta.js';

// M3-g: the page styles. The CSS for each is in theme.css (.cm-site[data-theme=...]); any other value falls back to midnight.
export const THEMES = [['midnight', 'Midnight'], ['light', 'Light'], ['ocean', 'Ocean'], ['sunset', 'Sunset']];
const themeOf = t => (THEMES.some(([v]) => v === t) ? t : 'midnight');

export const config = {
  root: {
    fields: {
      title: { type: 'text', label: 'Page title (browser tab)' },
      description: { type: 'textarea', label: 'Page description (search results and link previews)' },
      theme: { type: 'select', label: 'Page style', options: THEMES.map(([value, label]) => ({ label, value })) },
    },
    defaultProps: { title: 'My starter page', theme: 'midnight', description: '' },
    render: ({ children, theme }) => (
      <div className="cm-site" data-theme={themeOf(theme)}>
        <main className="cm-main">{children}</main>
        <footer className="cm-foot">Starter page made with the CallMint.si builder prototype. Replace placeholders before launch.</footer>
      </div>
    ),
  },
  categories: {
    sections: { title: 'Sections', components: ['Hero', 'Features', 'Pricing'] },
    action: { title: 'Get customers', components: ['BookingForm', 'Contact', 'FAQ'] },
  },
  components: { Hero, Features, Pricing, BookingForm, FAQ, Contact },
};
