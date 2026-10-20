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
    Promise.resolve(provider.generate(a)).then(function (bp) {
      render(result, bp, 'Demo output. Built from simple templates in your browser. No AI was used, and nothing was sent or saved.');
      result.hidden = false; done = true; sync();
      result.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      result.focus({ preventScroll: true });
    });
  });
  form.addEventListener('reset', function () {
    result.hidden = true; result.textContent = ''; err.textContent = ''; done = false;
    setTimeout(sync, 0);
  });
  form.addEventListener('input', sync);
  addEventListener('scroll', sync, { passive: true });

  if (sample) {
    Promise.resolve(provider.generate({
      kind: 'tool',
      idea: 'A booking tool for home tutors',
      users: 'Independent tutors who teach students at home',
      problem: 'They lose time and income chasing payments and rescheduling by message',
      features: 'Shareable booking page\nAutomatic reminders\nSimple payment tracking\nCalendar sync\nParent progress reports'
    })).then(function (bp) { render(sample, bp, 'Sample. An example idea run through the demo templates. No AI was used.'); });
  }
  sync();
})();