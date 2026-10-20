/* Idea Core: a small code-drawn animation. Original code, no libraries.
   Loose glowing points settle into an ordered crystal as the visitor scrolls and fills in the demo.
   Public API: window.IdeaCore.set(0..1)  (0 = scattered, 1 = fully structured) */
(function () {
  var C = document.getElementById('core');
  if (!C || !C.getContext) return;
  var x = C.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var W = 0, H = 0, dpr = 1, pts = [], edges = [], dust = [], P = [];
  var structure = .55, target = .55, rx = 0, ry = 0, going = false, raf = 0;
  var glow = document.createElement('canvas');
  glow.width = glow.height = 64;
  (function () {
    var g = glow.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(150,255,225,1)'); r.addColorStop(.3, 'rgba(25,230,161,.4)'); r.addColorStop(1, 'rgba(25,230,161,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  })();
  function rnd() { return Math.random() * 2 - 1; }
  function build() {
    var n = innerWidth < 700 ? 80 : 140, i, j, a, y, r, d, k, seen = {};
    pts = []; edges = []; dust = [];
    for (i = 0; i < n; i++) {
      y = 1 - 2 * (i + .5) / n; r = Math.sqrt(1 - y * y); a = i * 2.39996;
      pts.push({ x: Math.cos(a) * r, y: y, z: Math.sin(a) * r, jx: rnd(), jy: rnd(), jz: rnd(), s: Math.random() * 6.28 });
    }
    for (i = 0; i < n; i++) {
      d = [];
      for (j = 0; j < n; j++) if (j !== i) d.push([Math.pow(pts[i].x - pts[j].x, 2) + Math.pow(pts[i].y - pts[j].y, 2) + Math.pow(pts[i].z - pts[j].z, 2), j]);
      d.sort(function (p, q) { return p[0] - q[0]; });
      for (j = 0; j < 3; j++) {
        k = Math.min(i, d[j][1]) * 1000 + Math.max(i, d[j][1]);
        if (!seen[k]) { seen[k] = 1; edges.push([i, d[j][1]]); }
      }
    }
    for (i = 0; i < 50; i++) dust.push({ x: rnd(), y: rnd(), z: Math.random(), s: Math.random() * 6.28 });
  }
  function size() {
    var w = innerWidth, h = innerHeight;
    if (w === W && Math.abs(h - H) < 140) return;
    W = w; H = h; dpr = Math.min(devicePixelRatio || 1, 2);
    C.width = W * dpr; C.height = H * dpr;
    if (!pts.length || (W < 700) !== (pts.length < 100)) build();
  }
  function draw(t) {
    var f = Math.min(1, scrollY / innerHeight), m = W < 700, d = 1 - structure;
    var cx = W * (m ? .5 : .74 - .24 * f), cy = H * (m ? .27 + .2 * f : .5);
    var R = Math.min(W, H) * (m ? .24 : .3) * (1 - .25 * f), al = 1 - .72 * f;
    var ang = t * .15 + rx, tilt = .4 + ry, ca = Math.cos(ang), sa = Math.sin(ang), ct = Math.cos(tilt), st = Math.sin(tilt);
    var i, p, q, X, Y, Z, k, s, e;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, W, H);
    x.globalCompositeOperation = 'lighter';
    x.globalAlpha = al * (.35 + .35 * structure + .08 * Math.sin(t * 1.6));
    x.drawImage(glow, cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
    for (i = 0; i < pts.length; i++) {
      p = pts[i];
      k = 1 + d * (.3 + .2 * Math.sin(t * .6 + p.s));
      X = p.x * k + d * p.jx * .4; Y = p.y * k + d * p.jy * .4; Z = p.z * k + d * p.jz * .4;
      q = X * ca + Z * sa; Z = Z * ca - X * sa; X = q;
      q = Y * ct - Z * st; Z = Y * st + Z * ct; Y = q;
      s = 2.6 / (2.6 + Math.max(-1.3, Math.min(1.3, Z)));
      P[i] = [cx + X * R * s, cy + Y * R * s, s];
    }
    if (structure > .3) {
      x.globalAlpha = al * .22 * structure; x.strokeStyle = '#3df0c0'; x.lineWidth = 1; x.beginPath();
      for (i = 0; i < edges.length; i++) { x.moveTo(P[edges[i][0]][0], P[edges[i][0]][1]); x.lineTo(P[edges[i][1]][0], P[edges[i][1]][1]); }
      x.stroke();
      x.globalAlpha = al * .3 * structure; x.strokeStyle = '#13b8c4';
      for (k = 1.35; k < 2; k += .4) { x.beginPath(); x.ellipse(cx, cy, R * k, R * k * .3, ang * .4 + tilt, 0, 6.283); x.stroke(); }
    }
    x.globalAlpha = al * .9;
    for (i = 0; i < P.length; i++) { s = 5 + 7 * P[i][2]; x.drawImage(glow, P[i][0] - s / 2, P[i][1] - s / 2, s, s); }
    x.globalAlpha = al * .45;
    for (i = 0; i < dust.length; i++) {
      e = dust[i];
      x.drawImage(glow, W * (.5 + e.x * .5), H * (.5 + e.y * .5) + Math.sin(t * .2 + e.s) * 12, 4 + 4 * e.z, 4 + 4 * e.z);
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  }
  function loop(ms) {
    structure += (target - structure) * .04;
    draw(ms / 1000);
    if (going) raf = requestAnimationFrame(loop);
  }
  function start() {
    cancelAnimationFrame(raf);
    if (still || document.hidden) { going = false; return; }
    going = true; raf = requestAnimationFrame(loop);
  }
  function once() { if (still) { structure = target; draw(0); } }
  addEventListener('resize', function () { size(); once(); });
  addEventListener('scroll', once, { passive: true });
  addEventListener('pointermove', function (ev) { rx = (ev.clientX / W - .5) * .5; ry = (ev.clientY / H - .5) * .3; }, { passive: true });
  document.addEventListener('visibilitychange', start);
  window.IdeaCore = { set: function (v) { target = Math.max(0, Math.min(1, v)); once(); } };
  size(); start(); once();
})();