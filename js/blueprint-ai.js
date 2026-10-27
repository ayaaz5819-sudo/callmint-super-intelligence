/* AI blueprint provider (M3-b, local development only).
   Loaded after blueprint-demo.js and before app.js. It keeps the same BlueprintProvider shape:
   { name, isRealAI, generate(answers) }.
   - It talks ONLY to the private CallMint backend on this device (http://127.0.0.1:8787), and only when this page
     itself is opened from 127.0.0.1 or localhost. On a hosted website it does nothing and the templates are used.
   - No API key exists here. The backend holds the key and the spending limits.
   - AI is used only when the backend reports real AI is on AND the visitor ticks the consent box.
   - Any failure, timeout or rejected answer falls back to the templates, with a truthful note. */
(function () {
  var templates = window.BlueprintProvider;
  if (!templates || typeof templates.generate !== 'function') return;
  window.BlueprintTemplates = templates;

  var BACKEND = 'http://127.0.0.1:8787';
  var q = new URLSearchParams(location.search);
  var isLocalPage = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  var fakeTest = q.get('ai') === 'fake';                         // developer test mode: use the backend's FAKE provider
  var scenario = fakeTest && /^[a-z]{3,20}$/.test(q.get('aiScenario') || '') ? q.get('aiScenario') : null;
  var timeoutMs = fakeTest && Number(q.get('aiTimeout')) > 0 ? Math.min(Number(q.get('aiTimeout')), 60000) : 55000;
  var state = { mode: 'off', label: '' };                        // mode: off | real | fake
  var box = null;

  function withTimeout(url, opts, ms) {
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, ms);
    opts.signal = ctrl.signal;
    return fetch(url, opts).finally(function () { clearTimeout(t); });
  }
  function usingAI() { return state.mode !== 'off' && box && box.checked; }

  function addConsent() {
    var form = document.getElementById('idea-form'), submit = form && form.querySelector('button[type=submit]');
    if (!submit) return;
    var st = document.createElement('style');
    st.textContent = '.ai-consent{display:flex;gap:10px;align-items:flex-start;margin:18px 0 0;font-size:.92rem;line-height:1.5;grid-column:1/-1}' +
      '.ai-consent input{width:20px;height:20px;flex:0 0 auto;margin:2px 0 0}.ai-consent span{color:inherit}';
    document.head.appendChild(st);
    var wrap = document.createElement('label');
    wrap.className = 'ai-consent';
    wrap.htmlFor = 'ai-consent';
    box = document.createElement('input');
    box.type = 'checkbox'; box.id = 'ai-consent';
    var text = document.createElement('span');
    text.textContent = state.mode === 'fake'
      ? 'Test mode: your answers go to the CallMint backend on this device, which uses its fake AI provider. Nothing leaves this device and no real AI is used.'
      : 'Write my blueprint with AI. If you tick this and press create, your five answers are sent to the CallMint backend on this device, which then sends them to ' +
        state.label + ', an outside AI service, to write the blueprint. Do not include private or personal information. Leave it unticked to use the templates: then nothing is sent.';
    wrap.appendChild(box); wrap.appendChild(text);
    submit.parentNode.parentNode.insertBefore(wrap, submit.parentNode);
    var note = document.querySelector('.hero .note');
    if (note && state.mode === 'real') note.textContent = 'Early demo. Templates by default. On this device you can choose AI for your blueprint, which sends your answers to an outside AI service.';
  }

  // Ask the local backend whether real AI is switched on. Never blocks the page: 1.5 s at most.
  function check() {
    if (!isLocalPage) return;
    withTimeout(BACKEND + '/api/health', { method: 'GET', credentials: 'omit', cache: 'no-store' }, 1500)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (h) {
        if (!h || h.ok !== true || h.enabled !== true) return;
        if (h.isRealAI === true && !fakeTest) { state.mode = 'real'; state.label = h.provider === 'sinorouter' ? 'SinoRouter (model ' + String(h.model || 'unknown').slice(0, 40) + ')' : 'the configured AI provider'; }
        else if (h.isRealAI === false && fakeTest) state.mode = 'fake';
        else return;                                             // real AI on but ?ai=fake asked, or fake backend without test mode: stay on templates
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addConsent); else addConsent();
      })
      .catch(function () { /* backend not running: templates, page unchanged */ });
  }

  function fallback(answers, reason) {
    return Promise.resolve(templates.generate(answers)).then(function (bp) {
      bp.source = 'demo'; bp.aiFailed = reason; return bp;
    });
  }

  function generate(answers) {
    if (!usingAI()) return templates.generate(answers);
    var mode = state.mode, label = state.label;
    var body = { idea: answers.idea, kind: answers.kind, users: answers.users, problem: answers.problem, features: answers.features };
    if (mode === 'fake' && scenario) body.testScenario = scenario;
    return withTimeout(BACKEND + '/api/blueprint', {
      method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }, timeoutMs)
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'provider_error' }; }); })
      .then(function (d) {
        var ok = d && d.ok === true && d.blueprint && Array.isArray(d.blueprint.sections) && d.blueprint.sections.length === 7 &&
          d.isRealAI === (mode === 'real');
        if (!ok) return fallback(answers, d && typeof d.error === 'string' ? d.error : 'invalid_output');
        return { source: mode === 'real' ? 'ai' : 'fake-ai', providerLabel: label, sections: d.blueprint.sections };
      })
      .catch(function (e) { return fallback(answers, e && e.name === 'AbortError' ? 'timeout' : 'unreachable'); });
  }

  window.BlueprintProvider = {
    name: 'local-ai-or-templates',
    get isRealAI() { return state.mode === 'real' && !!box && box.checked; },
    generate: generate,
  };
  check();
})();
