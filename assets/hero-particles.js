/* Hero background: a slow 3D cloud of data points.
   The dots sit in three depth layers (far: small and dim, near: larger and
   soft), drift and turn slowly, and the layers shift at different speeds with
   the cursor. As the page scrolls, the scattered "raw data" settles into a bar
   chart with a trend line across its tops, and the chart then holds still.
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
  var cx, cy, cz, tx, ty, ph, sz, grp, lay, ox, oy;
  var sprites = [null, null];
  var par = { x: 0, y: 0 }; // eased cursor position for parallax, -1 to 1
  var inkColor = '#111513', accentColor = '#1B6E42';
  var mouse = { x: -1e4, y: -1e4, on: false };
  var running = false, visible = true, raf = 0, last = 0, clock = 0;
  var morph = 0, morphShown = 0;

  function readColors() {
    var s = getComputedStyle(document.documentElement);
    inkColor = (s.getPropertyValue('--ink') || '').trim() || inkColor;
    accentColor = (s.getPropertyValue('--accent') || '').trim() || accentColor;
    sprites = [makeSprite(inkColor), makeSprite(accentColor)];
  }

  // a soft round dot, drawn once, for the near layer's slightly out-of-focus look
  function makeSprite(color) {
    var c = document.createElement('canvas'), n = 32;
    c.width = c.height = n;
    var g = c.getContext('2d');
    g.fillStyle = color;
    g.beginPath(); g.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'destination-in';
    var r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(0.45, 'rgba(0,0,0,.75)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, n, n);
    return c;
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
    ph = new Float32Array(N); sz = new Float32Array(N); grp = new Uint8Array(N); lay = new Uint8Array(N);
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
    // depth layers: most dots far away, a few close to the viewer
    for (var L = 0; L < N; L++) {
      var v = rnd();
      lay[L] = grp[L] ? (v < 0.5 ? 0 : 1) : v < 0.56 ? 0 : v < 0.88 ? 1 : 2;
    }
  }

  function scrollProgress() {
    // the hero is the top of the page, so page scroll is how far it has moved up
    var p = (window.scrollY || window.pageYOffset || 0) / Math.max(1, H * 0.3);
    return p < 0 ? 0 : p > 1 ? 1 : p;
  }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  // per layer: size, brightness, how far it shifts with the cursor
  var LAYER_SIZE = [0.75, 1.15, 3.4], LAYER_ALPHA = [0.55, 0.9, 0.38], LAYER_SHIFT = [5, 13, 30];

  function draw(dt, still) {
    clock += dt;
    morphShown += (morph - morphShown) * (still ? 1 : Math.min(1, dt * 4));
    var e = ease(morphShown);
    var calm = 1 - e; // all movement fades out as the chart forms, so it holds still
    var spin = clock * 0.022 * calm;
    var cs = Math.cos(spin), sn = Math.sin(spin);
    var tilt = 0.32, ct = Math.cos(tilt), st = Math.sin(tilt);
    var fov = Math.max(W, 700) * 1.1;
    var mx = W * 0.58, my = H * 0.46; // the cloud sits a little right of centre
    var reach = Math.max(120, Math.min(W, H) * 0.26), reach2 = reach * reach;
    var pull = mouse.on && !still ? calm : 0;
    var follow = still ? 1 : Math.min(1, dt * 3);

    // parallax: ease toward the cursor's place in the hero
    var wantPX = 0, wantPY = 0;
    if (mouse.on && !still) { wantPX = (mouse.x / W) * 2 - 1; wantPY = (mouse.y / H) * 2 - 1; }
    par.x += (wantPX - par.x) * (still ? 1 : Math.min(1, dt * 1.6));
    par.y += (wantPY - par.y) * (still ? 1 : Math.min(1, dt * 1.6));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var dark = darkMq.matches;
    var baseAlpha = dark ? 0.72 : 0.62;
    var ex = W * 0.62, ey = H * 0.72, textEdge = W * 0.62;

    for (var g = 0; g < 2; g++) {
      ctx.fillStyle = g ? accentColor : inkColor;
      var sprite = sprites[g];
      for (var i = 0; i < N; i++) {
        if (grp[i] !== g) continue;
        var L = lay[i];
        // drift: each dot bobs on its own slow loop
        var p = ph[i] + clock * 0.18;
        var amp = calm;
        var x = cx[i] + Math.sin(p) * 10 * amp;
        var y = cy[i] + Math.cos(p * 0.8) * 7 * amp;
        var z = cz[i] + Math.sin(p * 0.6) * 10 * amp;
        // turn the cloud, then tip it toward the viewer a little
        var x1 = x * cs + z * sn, z1 = -x * sn + z * cs;
        var y1 = y * ct - z1 * st, z2 = y * st + z1 * ct;
        var k = fov / (fov + z2);
        var shift = LAYER_SHIFT[L] * calm;
        var px = mx + x1 * k - par.x * shift, py = my + y1 * k - par.y * shift * 0.6;
        // settle into the chart as the page scrolls
        px += (tx[i] - px) * e; py += (ty[i] - py) * e;
        var depth = k * calm + e;

        // lean a little toward the cursor, easing in and out so it never snaps
        var wantX = 0, wantY = 0;
        if (pull) {
          var dx = mouse.x - px, dy = mouse.y - py, d2 = dx * dx + dy * dy;
          if (d2 < reach2) {
            var f = 1 - d2 / reach2;
            f = f * f * 0.16 * pull;
            wantX = dx * f; wantY = dy * f;
          }
        }
        ox[i] += (wantX - ox[i]) * follow;
        oy[i] += (wantY - oy[i]) * follow;
        px += ox[i]; py += oy[i];

        // the cloud fades toward the screen's edges and stays quiet behind the headline;
        // once the chart forms, every bar shows in full
        var qx = (px - ex) / (W * 0.62), qy = (py - H * 0.48) / ey;
        var edge = 1.2 - (qx * qx + qy * qy) * 0.95;
        edge = edge < 0.1 ? 0.1 : edge > 1 ? 1 : edge;
        var behind = (textEdge - px) / (W * 0.3);
        behind = behind < 0 ? 0 : behind > 1 ? 1 : behind;
        var fade = (edge * (1 - 0.35 * behind)) * calm + e;

        var a = baseAlpha * Math.min(1, Math.max(0.2, (depth - 0.55) * 1.5)) * fade;
        a *= LAYER_ALPHA[L] * calm + e;
        if (g) a = Math.min(1, a * 1.4 + 0.2 * e);
        else a *= 1 + 0.6 * e;
        var size = (sz[i] * LAYER_SIZE[L] * Math.min(1.5, depth)) * calm + sz[i] * 1.05 * e;
        ctx.globalAlpha = a;
        if (L === 2 && e < 0.5) {
          var d = size * 2.2;
          ctx.drawImage(sprite, px - d / 2, py - d / 2, d, d);
        } else {
          ctx.fillRect(px - size / 2, py - size / 2, size, size);
        }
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
    clock = 0; morph = morphShown = 0; par.x = par.y = 0;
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
