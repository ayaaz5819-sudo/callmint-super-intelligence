/* Connects the website's Log in / Sign up to the CallMint app, only when js/app-config.js says accounts are open.
   Runs in <head> so the right state shows without a flash. When closed (the default), the site behaves exactly as before. */
(function () {
  var c = window.CALLMINT_APP || {};
  var base = typeof c.url === 'string' ? c.url.replace(/\/+$/, '') : '';
  if (c.accountsOpen !== true || !/^https:\/\/[a-z0-9.-]+(:\d{2,5})?$/i.test(base)) return;
  document.documentElement.classList.add('auth-open');
  var account = base + '/account?next=dashboard', workspace = base + '/dashboard';
  function wire() {
    Array.prototype.forEach.call(document.querySelectorAll('a[href="login.html"],a[href="signup.html"]'), function (a) {
      a.href = account;
      var s = a.querySelector('.sx-soon'); if (s) s.remove();
      var n = a.nextElementSibling; if (n && n.classList && n.classList.contains('sx-soon')) n.remove();
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-app-link]'), function (a) { a.href = a.getAttribute('data-app-link') === 'workspace' ? workspace : account; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
