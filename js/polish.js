/* CallMint.si polish layer (no libraries): header state, reveal on scroll, card spotlight + tilt, ambient dust behind the 3D core.
   Everything is optional: if this file fails or is blocked, the site works exactly as before. Honors reduced motion, data saver and ?force2d. */
(function () {
  'use strict';
  var d = document, root = d.documentElement;
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var saver = !!(navigator.connection && navigator.connection.saveData);
  var fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  var q = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };

  function header() {
    var h = d.querySelector('.sx-header'); if (!h) return;
    var on = false, tick = false;
    function check() { tick = false; var s = scrollY > 24; if (s !== on) { on = s; h.classList.toggle('pl-scrolled', s); } }
    addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(check); } }, { passive: true });
    check();
  }

  function reveal() {
    if (reduce || !('IntersectionObserver' in window)) return;
    var items = q('.pipeline li, .lane, .hm-card, .story-intro, .sample .wrap > *, .work, .page-hero > *, main .card, main .glass, .cx-flow li, .cx-tile, .cx-kicker, .cx-marquee, .cx-final .actions');
    var seen = [];
    items = items.filter(function (el) { if (seen.indexOf(el) >= 0 || el.closest('.hero')) return false; seen.push(el); return true; });
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('pl-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (el, i) {
      var sibs = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      el.style.setProperty('--rv-d', Math.min(sibs, 6) * 0.07 + 's');
      el.classList.add('pl-rv'); io.observe(el);
    });
    // safety net: never leave content hidden
    setTimeout(function () { items.forEach(function (el) { if (!el.classList.contains('pl-in') && el.getBoundingClientRect().top < innerHeight) el.classList.add('pl-in'); }); }, 1800);
  }

  function cards() {
    if (reduce || !fine) return;
    q('.lane, .pipeline li, .hm-card').forEach(function (el) {
      var raf = 0, ev = null;
      function apply() {
        raf = 0; var r = el.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
        el.style.setProperty('--mx', x + 'px'); el.style.setProperty('--my', y + 'px');
        var rx = ((y / r.height) - 0.5) * -5, ry = ((x / r.width) - 0.5) * 6;
        el.style.transform = 'perspective(900px) translateY(-5px) rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg)';
      }
      el.addEventListener('pointermove', function (e) { ev = e; el.classList.add('pl-tilting'); if (!raf) raf = requestAnimationFrame(apply); });
      el.addEventListener('pointerleave', function () { el.classList.remove('pl-tilting'); el.style.transform = ''; });
    });
  }

  // Ambient dust: a few slow, glowing particles that drift and parallax with the pointer. Only on pages that have the 3D world.
  function dust() {
    if (reduce || saver || /[?&]force2d\b/.test(location.search) || !d.getElementById('world')) return;
    var world = d.getElementById('world'), c = d.createElement('canvas'); c.id = 'pl-dust'; c.setAttribute('aria-hidden', 'true');
    world.parentNode.insertBefore(c, world);
    var ctx = c.getContext('2d'); if (!ctx) return;
    var small = Math.min(innerWidth, innerHeight) < 700, N = small ? 28 : 64, W = 0, H = 0, P = [], px = 0, py = 0, tx = 0, ty = 0, run = true;
    var cols = ['46,242,181', '34,211,238', '59,123,255', '216,244,255'];
    function size() { W = c.width = Math.ceil(innerWidth * 0.75); H = c.height = Math.ceil(innerHeight * 0.75); }   // 0.75 scale: cheap, soft particles
    function make() { return { x: Math.random(), y: Math.random(), z: 0.25 + Math.random() * 0.75, r: 0.6 + Math.random() * 1.8, s: 0.004 + Math.random() * 0.012, c: cols[(Math.random() * cols.length) | 0], t: Math.random() * 6.28 }; }
    size(); for (var i = 0; i < N; i++) P.push(make());
    addEventListener('resize', size);
    addEventListener('pointermove', function (e) { tx = e.clientX / innerWidth - 0.5; ty = e.clientY / innerHeight - 0.5; }, { passive: true });
    d.addEventListener('visibilitychange', function () { run = !d.hidden; if (run) requestAnimationFrame(frame); });
    var last = performance.now();
    function frame(now) {
      if (!run) return;
      var dt = Math.min(0.05, (now - last) / 1000); last = now;
      px += (tx - px) * 0.04; py += (ty - py) * 0.04;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      var sy = scrollY / Math.max(1, innerHeight);
      for (var i = 0; i < P.length; i++) {
        var p = P[i]; p.t += dt * (0.4 + p.z); p.y -= p.s * dt * (0.6 + p.z); if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
        var x = (p.x + Math.sin(p.t) * 0.012 - px * 0.05 * p.z) * W, y = (((p.y - sy * 0.06 * p.z) % 1.1 + 1.1) % 1.1 - 0.03) * H;
        var a = (0.18 + 0.32 * p.z) * (0.6 + 0.4 * Math.sin(p.t * 1.7)), rad = p.r * (0.6 + p.z) * 3;
        var g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, 'rgba(' + p.c + ',' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(' + p.c + ',0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.2832); ctx.fill();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // Homepage cinematics: the hero eases away as you scroll (--hx on the hero), and section headings settle into place (--sv per heading).
  function cinema() {
    var hero = d.querySelector('.cx-hero'); if (!hero || reduce) return;
    var heads = q('.cx-h'), tick = false;
    function upd() {
      tick = false; var vh = innerHeight || 1;
      hero.style.setProperty('--hx', Math.min(1, Math.max(0, scrollY / (vh * 0.8))).toFixed(3));
      heads.forEach(function (h) { var r = h.getBoundingClientRect(), v = 1 - Math.min(1, Math.max(0, (r.top - vh * 0.35) / (vh * 0.65))); h.style.setProperty('--sv', v.toFixed(3)); });
    }
    addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(upd); } }, { passive: true });
    addEventListener('resize', upd); upd();
  }

  // Blueprint form: a progress meter of answered questions (display only; the form itself is untouched).
  function meter() {
    var m = d.querySelector('.cx-meter'), f = d.getElementById('idea-form'); if (!m || !f) return;
    var ids = ['idea', 'kind', 'users', 'problem', 'features'], bar = m.querySelector('.cx-meter-bar'), n = m.querySelector('b');
    function upd() {
      var c = ids.filter(function (id) { var el = d.getElementById(id); return el && String(el.value).trim() !== ''; }).length;
      n.textContent = c; bar.style.setProperty('--fill', (c / ids.length).toFixed(2));
    }
    f.addEventListener('input', upd); f.addEventListener('change', upd); f.addEventListener('reset', function () { setTimeout(upd, 0); }); upd();
  }

  // Holographic panels drift with the pointer (desktop pointers only).
  function holo() {
    var h = d.querySelector('.cx-holo'); if (!h || reduce || !fine) return;
    var raf = 0, x = 0, y = 0;
    addEventListener('pointermove', function (e) { x = (e.clientX / innerWidth - 0.5) * 2; y = (e.clientY / innerHeight - 0.5) * 2;
      if (!raf) raf = requestAnimationFrame(function () { raf = 0; h.style.setProperty('--px', x.toFixed(3)); h.style.setProperty('--py', y.toFixed(3)); }); }, { passive: true });
  }

  function go() { try { header(); reveal(); cards(); dust(); cinema(); meter(); holo(); } catch (e) { /* the site works without the polish layer */ } }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', go); else go();
})();
