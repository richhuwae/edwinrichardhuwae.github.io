/* Small page touches below the hero: blocks fade up as they come into view
   (only where the browser has no scroll-driven animations; styles.css handles
   it there), project cards fade in and lift on hover, and figures in the facts
   row and on the project cards count up the first time they are seen.
   Nothing here runs for people who ask for less motion. */
(function () {
  if (!('IntersectionObserver' in window)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var root = document.documentElement;
  var scrollDriven = window.CSS && CSS.supports && CSS.supports('animation-timeline: view()');

  function reveal(list, cls) {
    if (!list.length) return;
    root.classList.add(cls);
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    list.forEach(function (el) { io.observe(el); });
  }
  var slice = Array.prototype.slice;
  // hero blocks are already in view and keep their own entrance
  if (!scrollDriven) reveal(slice.call(document.querySelectorAll('.rise')), 'js-reveal');
  reveal(slice.call(document.querySelectorAll('.card')), 'js-motion');

  // count-up: the number at the start of the text climbs to its value; the rest stays
  var nums = slice.call(document.querySelectorAll('.fact__num, .card__figure'));
  var counter = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      counter.unobserve(e.target);
      run(e.target);
    });
  }, { threshold: 0.6 });
  nums.forEach(function (el) {
    var node = el.firstChild;
    if (!node || node.nodeType !== 3) return;
    var m = /^(\d+(?:\.\d+)?)([\s\S]*)$/.exec(node.nodeValue);
    if (!m) return;
    var value = parseFloat(m[1]);
    if (value < 2 && m[1].indexOf('.') < 0) return; // "1st" reads better left alone
    el._count = { node: node, value: value, decimals: (m[1].split('.')[1] || '').length, rest: m[2], text: node.nodeValue };
    counter.observe(el);
  });
  function run(el) {
    var c = el._count, t0 = 0, dur = c.value > 20 ? 1400 : 1000;
    function step(now) {
      if (!t0) t0 = now;
      var t = Math.min(1, (now - t0) / dur);
      var k = 1 - Math.pow(1 - t, 3);
      c.node.nodeValue = t < 1 ? (c.value * k).toFixed(c.decimals) + c.rest : c.text;
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
})();
