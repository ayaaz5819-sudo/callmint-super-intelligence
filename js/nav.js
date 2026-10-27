/* CallMint.si menu toggle (no libraries). Runs in <head> so the page never flashes the wrong menu state. */
(function () {
  var root = document.documentElement;
  root.classList.add('sx-js');
  function ready() {
    var header = document.querySelector('.sx-header'), btn = header && header.querySelector('.sx-toggle');
    if (!btn) return;
    function set(open) { header.classList.toggle('sx-open', open); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); }
    btn.addEventListener('click', function () { set(btn.getAttribute('aria-expanded') !== 'true'); });
    header.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.sx-nav a')) set(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { set(false); btn.focus(); } });
    addEventListener('resize', function () { if (innerWidth > 1180) set(false); });
  }
  // a link to a collapsed panel (for example index.html#sample-section) opens it
  function openTarget() { var id = location.hash.slice(1), t = id && document.getElementById(id); if (t && t.tagName === 'DETAILS') t.open = true; }
  addEventListener('hashchange', openTarget);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { ready(); openTarget(); }); else { ready(); openTarget(); }
})();
