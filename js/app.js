/* Page behaviour: form handling, blueprint display, and the link to the Idea Core animation. */
(function () {
  var provider = window.BlueprintProvider;
  var form = document.getElementById('idea-form'), result = document.getElementById('result');
  var err = document.getElementById('err'), sample = document.getElementById('sample');
  var ids = ['idea', 'users', 'problem', 'features'], done = false;
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!provider || !form) return;

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function render(box, bp, label) {
    box.textContent = '';
    box.appendChild(h('p', 'badge', label));
    bp.sections.forEach(function (s) {
      var d = h('section', 'bp'), ul = h('ul');
      d.appendChild(h('h3', '', s.title));
      s.items.forEach(function (t) { ul.appendChild(h('li', '', t)); });
      d.appendChild(ul); box.appendChild(d);
    });
  }
  // M3-b: a truthful label for each kind of result (AI, test-mode fake AI, templates, or templates after AI failed).
  var REASONS = { timeout: 'it took too long', unreachable: 'the AI backend could not be reached', rate_limited: 'the daily AI limit was reached',
    budget_exhausted: 'the AI budget was reached', invalid_output: 'its answer did not pass our checks', disabled: 'AI is switched off' };
  var DEMO_LABEL = 'Demo output. Built from simple templates in your browser. No AI was used, and nothing was sent or saved.';
  function labelFor(bp) {
    if (bp.source === 'ai') return 'Written by AI (' + bp.providerLabel + '). Your answers were sent to that AI provider to write it. CallMint did not save them. Check it before you rely on it.';
    if (bp.source === 'fake-ai') return 'Test mode. Made by the fake AI provider on this device. No real AI was used and nothing left this device.';
    if (bp.aiFailed) return 'AI did not finish (' + (REASONS[bp.aiFailed] || 'the AI provider had a problem') + '), so this was built from templates in your browser. Your answers may already have reached the AI provider. CallMint did not save them.';
    return DEMO_LABEL;
  }
  function sync() {
    if (!window.IdeaCore) return;
    var filled = ids.filter(function (i) { return form.elements[i].value.trim().length > 3; }).length / ids.length;
    var sc = Math.min(1, scrollY / Math.max(1, document.body.scrollHeight - innerHeight));
    window.IdeaCore.set(done ? 1 : .55 + .25 * sc + .2 * filled);
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var a = { kind: form.elements.kind.value };
    var missing = ids.filter(function (i) { a[i] = form.elements[i].value.trim(); return a[i].length < 4; });
    if (missing.length) {
      err.textContent = 'Please fill in every box with a few words so the demo has something to work with.';
      form.elements[missing[0]].focus();
      return;
    }
    err.textContent = '';
    var btn = form.querySelector('button[type=submit]'), btnText = btn.textContent;
    btn.disabled = true; btn.textContent = 'Creating…';
    var current = window.BlueprintProvider || provider, templates = window.BlueprintTemplates || provider;
    Promise.resolve().then(function () { return current.generate(a); })
      .catch(function () { return Promise.resolve(templates.generate(a)).then(function (bp) { bp.aiFailed = bp.aiFailed || 'error'; return bp; }); })
      .then(function (bp) {
        render(result, bp, labelFor(bp));
        result.hidden = false; done = true; sync();
        result.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
        result.focus({ preventScroll: true });
      })
      .catch(function () { err.textContent = 'Something went wrong while building the blueprint. Please try again.'; })
      .then(function () { btn.disabled = false; btn.textContent = btnText; });
  });
  form.addEventListener('reset', function () {
    result.hidden = true; result.textContent = ''; err.textContent = ''; done = false;
    setTimeout(sync, 0);
  });
  form.addEventListener('input', sync);
  addEventListener('scroll', sync, { passive: true });

  if (sample) {
    Promise.resolve((window.BlueprintTemplates || provider).generate({
      kind: 'tool',
      idea: 'A booking tool for home tutors',
      users: 'Independent tutors who teach students at home',
      problem: 'They lose time and income chasing payments and rescheduling by message',
      features: 'Shareable booking page\nAutomatic reminders\nSimple payment tracking\nCalendar sync\nParent progress reports'
    })).then(function (bp) { render(sample, bp, 'Sample. An example idea run through the demo templates. No AI was used.'); });
  }
  sync();
})();