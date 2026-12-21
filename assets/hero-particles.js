/* Hero background: a slow 3D cloud of data points.
   The dots drift and turn, lean gently toward the cursor, and as the page
   scrolls they gather into a bar chart with a trend line across its tops.
   Plain canvas 2D, no library. It stops drawing when the hero is off screen or
   the tab is hidden, and draws one still frame for people who ask for less
   motion or who have data saver on. */
(function () {
  var hero = document.querySelector('.hero');
  var canvas = hero && hero.querySelector('.hero__field');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  var darkMq = window.matchMedia('(prefers-color-scheme: dark)');
  var fineMq = window.matchMedia('(hover: hover) and (pointer: fine)');
  var saveData = !!(navigator.connection && navigator.connection.saveData);

  var W = 0, H = 0, dpr = 1, N = 0;
  // per dot: home in the cloud, place in the chart, drift phase, size, colour group
  var cx, cy, cz, tx, ty, ph, sz, grp, ox, oy;
  var inkColor = '#111513', accentColor = '#1B6E42';
  var mouse = { x: -1e4, y: -1e4, on: false };
  var running = false, visible = true, raf = 0, last = 0, clock = 0;
  var morph = 0, morphShown = 0;

  function readColors() {
    var s = getComputedStyle(document.documentElement);
    inkColor = (s.getPropertyValue('--ink') || '').trim() || inkColor;
    accentColor = (s.getPropertyValue('--accent') || '').trim() || accentColor;
  }

  // a small seeded random, so the cloud and the chart look the same on every visit
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function gauss() { return (rnd() + rnd() + rnd() - 1.5) / 1.5; }

  function build() {
    var rect = hero.getBoundingClientRect();
    W = Math.max(1, Math.round(rect.width));
    H = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    var area = W * H;
    N = Math.round(Math.min(1100, Math.max(260, area / 900)));
    seed = 7;
    cx = new Float32Array(N); cy = new Float32Array(N); cz = new Float32Array(N);
    tx = new Float32Array(N); ty = new Float32Array(N);
    ph = new Float32Array(N); sz = new Float32Array(N); grp = new Uint8Array(N);
    ox = new Float32Array(N); oy = new Float32Array(N);

    // The cloud: a loose, flattened ball centred a little right of the text
    var rx = W * 0.85, ry = H * 0.75, rz = W * 0.6;
    for (var i = 0; i < N; i++) {
      cx[i] = gauss() * rx; cy[i] = gauss() * ry; cz[i] = gauss() * rz;
      ph[i] = rnd() * Math.PI * 2;
      sz[i] = 1 + rnd() * 1.4;
    }

    // The chart: bars that trend upward, standing on the line above the facts row
    var facts = hero.querySelector('.facts');
    var base = facts ? facts.offsetTop - Math.max(18, H * 0.04) : H * 0.82;
    var left = W * 0.06, right = W * 0.94;
    var bars = W < 700 ? 9 : 14;
    var slot = (right - left) / bars, bw = slot * 0.56;
    // tall enough to read, short enough to sit in view below the menu once
    // the page has scrolled far enough for the chart to finish forming
    var maxH = Math.max(60, Math.min(base * 0.6, base - H * 0.3 - 130));
    var heights = [], total = 0, b;
    for (b = 0; b < bars; b++) {
      // a steady climb with a couple of dips, like a revenue line that is going well
      var trend = 0.22 + 0.7 * (b / (bars - 1));
      var wobble = 0.08 * Math.sin(b * 1.9) + (b === Math.round(bars * 0.45) ? -0.1 : 0);
      heights.push(Math.max(0.12, Math.min(1, trend + wobble)) * maxH);
      total += heights[b];
    }
    var lineShare = Math.round(N * 0.16);
    var barDots = N - lineShare;
    // bars are drawn as a dot matrix, spaced so the dots we have just fill them
    var gap = Math.sqrt(bw * total / barDots);
    var spots = [];
    for (b = 0; b < bars; b++) {
      var cols = Math.max(1, Math.round(bw / gap)), rows = Math.max(1, Math.round(heights[b] / gap));
      var x0 = left + b * slot + (slot - (cols - 1) * gap) / 2;
      for (var r0 = 0; r0 < rows; r0++) for (var c0 = 0; c0 < cols; c0++) spots.push(x0 + c0 * gap, base - r0 * gap);
    }
    // if the grid came out a few spots over, leave random spots empty
    for (var q = spots.length / 2 - 1; q > 0; q--) {
      var w = Math.floor(rnd() * (q + 1)), t0;
      t0 = spots[q * 2]; spots[q * 2] = spots[w * 2]; spots[w * 2] = t0;
      t0 = spots[q * 2 + 1]; spots[q * 2 + 1] = spots[w * 2 + 1]; spots[w * 2 + 1] = t0;
    }
    for (var i0 = 0; i0 < barDots; i0++) {
      // if the grid came out a few spots short, extra dots double up on random spots
      var si = i0 < spots.length / 2 ? i0 : Math.floor(rnd() * spots.length / 2);
      tx[i0] = spots[si * 2]; ty[i0] = spots[si * 2 + 1];
      grp[i0] = 0;
    }
    // the trend line through the bar tops, a little above them, in the accent colour
    for (var j = 0; j < lineShare; j++) {
      var i = barDots + j;
      var u = j / Math.max(1, lineShare - 1) * (bars - 1);
      var a = Math.floor(u), f = u - a, bnext = Math.min(bars - 1, a + 1);
      var hTop = heights[a] * (1 - f) + heights[bnext] * f;
      tx[i] = left + (u + 0.5) * slot;
      ty[i] = base - hTop - Math.max(14, H * 0.03) + gauss() * 1.5;
      grp[i] = 1;
      sz[i] = 1.4 + rnd() * 0.9;
    }
    // shuffle which dot goes where, so the chart gathers from all over the cloud
    for (var s = N - 1; s > 0; s--) {
      var r = Math.floor(rnd() * (s + 1));
      var t;
      t = tx[s]; tx[s] = tx[r]; tx[r] = t;
      t = ty[s]; ty[s] = ty[r]; ty[r] = t;
      t = grp[s]; grp[s] = grp[r]; grp[r] = t;
      t = sz[s]; sz[s] = sz[r]; sz[r] = t;
    }
  }

  function scrollProgress() {
    // the hero is the top of the page, so page scroll is how far it has moved up
    var p = (window.scrollY || window.pageYOffset || 0) / Math.max(1, H * 0.3);
    return p < 0 ? 0 : p > 1 ? 1 : p;
  }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function draw(dt, still) {
    clock += dt;
    morphShown += (morph - morphShown) * (still ? 1 : Math.min(1, dt * 6));
    var e = ease(morphShown);
    var spin = clock * 0.045 * (1 - e);
    var cs = Math.cos(spin), sn = Math.sin(spin);
    var tilt = 0.32, ct = Math.cos(tilt), st = Math.sin(tilt);
    var fov = Math.max(W, 700) * 1.1;
    var mx = W * 0.58, my = H * 0.46; // the cloud sits a little right of centre
    var reach = Math.max(120, Math.min(W, H) * 0.28), reach2 = reach * reach;
    var pull = mouse.on && !still ? 1 : 0;
    var follow = still ? 1 : Math.min(1, dt * 5);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var dark = darkMq.matches;
    var baseAlpha = dark ? 0.7 : 0.62;

    for (var g = 0; g < 2; g++) {
      ctx.fillStyle = g ? accentColor : inkColor;
      for (var i = 0; i < N; i++) {
        if (grp[i] !== g) continue;
        // drift: each dot bobs on its own slow loop
        var p = ph[i] + clock * 0.35;
        var x = cx[i] + Math.sin(p) * 14;
        var y = cy[i] + Math.cos(p * 0.8) * 10;
        var z = cz[i] + Math.sin(p * 0.6) * 14;
        // turn the cloud, then tip it toward the viewer a little
        var x1 = x * cs + z * sn, z1 = -x * sn + z * cs;
        var y1 = y * ct - z1 * st, z2 = y * st + z1 * ct;
        var k = fov / (fov + z2);
        var px = mx + x1 * k, py = my + y1 * k;
        // gather into the chart as the page scrolls
        px += (tx[i] - px) * e; py += (ty[i] - py) * e;
        var depth = k * (1 - e) + e;

        // lean toward the cursor, easing in and out so it never snaps
        var wantX = 0, wantY = 0;
        if (pull) {
          var dx = mouse.x - px, dy = mouse.y - py, d2 = dx * dx + dy * dy;
          if (d2 < reach2) {
            var f = 1 - d2 / reach2;
            f = f * f * 0.22 * (1 - e * 0.7);
            wantX = dx * f; wantY = dy * f;
          }
        }
        ox[i] += (wantX - ox[i]) * follow;
        oy[i] += (wantY - oy[i]) * follow;
        px += ox[i]; py += oy[i];

        var a = baseAlpha * Math.min(1, Math.max(0.15, (depth - 0.6) * 1.6));
        if (g) a = Math.min(1, a * 1.5 + 0.15 * e);
        else a *= 1 + 0.6 * e;
        var s = sz[i] * Math.min(1.6, depth);
        ctx.globalAlpha = a;
        ctx.fillRect(px - s / 2, py - s / 2, s, s);
      }
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    morph = scrollProgress();
    draw(dt, false);
    raf = requestAnimationFrame(frame);
  }

  function still() {
    return reduceMq.matches || saveData;
  }
  function start() {
    if (running || still() || !visible || document.hidden) return;
    running = true; last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }
  function drawStill() {
    clock = 0; morph = morphShown = 0;
    ox.fill(0); oy.fill(0);
    draw(0, true);
  }
  function refresh() {
    stop();
    readColors();
    build();
    if (still()) drawStill(); else { morph = morphShown = scrollProgress(); draw(0, true); start(); }
  }

  // pointer, from anywhere over the hero; touch screens skip this
  function onMove(ev) {
    if (!fineMq.matches) return;
    var r = canvas.getBoundingClientRect();
    mouse.x = ev.clientX - r.left; mouse.y = ev.clientY - r.top; mouse.on = true;
  }
  hero.addEventListener('pointermove', onMove, { passive: true });
  hero.addEventListener('pointerleave', function () { mouse.on = false; }, { passive: true });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) start(); else stop();
    }).observe(hero);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else start();
  });

  var resizeTimer = 0, lastW = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      // phones change height as the address bar slides; only rebuild for real changes
      var r = hero.getBoundingClientRect();
      if (Math.abs(r.width - lastW) < 1 && Math.abs(r.height - H) < 80) return;
      lastW = r.width;
      refresh();
    }, 150);
  });
  function listen(mq, fn) { if (mq.addEventListener) mq.addEventListener('change', fn); else if (mq.addListener) mq.addListener(fn); }
  listen(reduceMq, refresh);
  listen(darkMq, function () { readColors(); if (still()) drawStill(); });

  lastW = hero.getBoundingClientRect().width;
  canvas.classList.add('is-on');
  refresh();
  // fonts change the hero's height once they load; rebuild so the chart sits on its line
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { lastW = -1; window.dispatchEvent(new Event('resize')); });
})();
