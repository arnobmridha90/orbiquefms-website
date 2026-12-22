/* ---------------- SMALL ANIMATIONS for the computer (22 Dec 2026, from the micro-interactions reel). Looks in motion.css. ----------------
   letter roll on each page's main button, square fill from the mouse's side, lift and tilt on cards,
   selection hop on quick filters, and a green "Saved"/"Sent" tick on the button that did it.
   Everything is skipped when the computer asks for reduced motion. */
(function () {
  var still = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var fine = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : { matches: true };

  /* letter roll: split the label of each page header's main button into rolling letters (text only; icons stay) */
  function roll(root) {
    (root.querySelectorAll ? root : document).querySelectorAll('.pg-h .btn.c:not([data-roll])').forEach(function (b) {
      b.setAttribute('data-roll', '1');
      var t = Array.prototype.filter.call(b.childNodes, function (n) { return n.nodeType === 3 && n.nodeValue.trim(); })[0];
      var lab = b.querySelector('span:not([class])'); var node = t || lab; if (!node) return;
      var txt = (node.nodeValue != null ? node.nodeValue : node.textContent);
      var w = document.createElement('span'); w.className = 'lroll';
      if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', txt.trim());
      w.setAttribute('aria-hidden', 'true');
      txt.split('').forEach(function (ch, i) {
        var s = document.createElement('span'); s.className = 'l'; s.style.setProperty('--i', i);
        var a = document.createElement('i'), c = document.createElement('i'); a.textContent = c.textContent = ch;
        s.appendChild(a); s.appendChild(c); w.appendChild(s);
      });
      node.parentNode.replaceChild(w, node);
    });
  }
  var mo = new MutationObserver(function () { if (!still.matches && fine.matches) roll(document); });
  function boot() { if (!document.body) return setTimeout(boot, 50); mo.observe(document.body, { childList: true, subtree: true }); if (!still.matches && fine.matches) roll(document); }
  boot();

  /* square fill starts from where the mouse came in */
  document.addEventListener('mouseover', function (e) {
    var b = e.target.closest && e.target.closest('.btn.o'); if (!b || b.contains(e.relatedTarget)) return;
    var r = b.getBoundingClientRect(); b.style.setProperty('--fx', (e.clientX - r.left) + 'px'); b.style.setProperty('--fy', (e.clientY - r.top) + 'px');
  });

  /* lift and tilt on dashboard figures and cards you can click */
  var TILT = '.vd-kpi, .card.stat, .vd-now-alert';
  var cur = null;
  document.addEventListener('pointermove', function (e) {
    if (still.matches || e.pointerType !== 'mouse') return;
    var c = e.target.closest && e.target.closest(TILT);
    if (c !== cur && cur) { cur.classList.remove('tilt-on'); cur.classList.add('tilt-off'); cur.style.removeProperty('--rx'); cur.style.removeProperty('--ry'); cur = null; }
    if (!c) return;
    cur = c; c.classList.remove('tilt-off'); c.classList.add('tilt-on');
    var r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    var k = r.width > 400 ? 3 : 6;
    c.style.setProperty('--ry', (x * k).toFixed(2) + 'deg'); c.style.setProperty('--rx', (-y * k).toFixed(2) + 'deg');
  }, { passive: true });
  document.addEventListener('pointerleave', function () { if (cur) { cur.classList.remove('tilt-on'); cur = null; } });

  /* selection hop: replay the click on a quick filter inside a view transition */
  var replay = false;
  document.addEventListener('click', function (e) {
    if (replay || still.matches || !document.startViewTransition) return;
    var el = e.target.closest && e.target.closest('.ui-fchip[aria-pressed="false"]');
    if (!el || !el.parentNode.querySelector('.ui-fchip[aria-pressed="true"]')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    document.startViewTransition(function () { replay = true; try { el.click(); } finally { replay = false; } });
  }, true);

  /* "Sent" / "Saved": when a button's click ends in such a message and the button is still on screen, it turns green with a tick */
  var lastBtn = null, lastAt = 0;
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('.btn'); if (b && !b.classList.contains('sent')) { lastBtn = b; lastAt = Date.now(); } }, true);
  function hook() {
    if (!window.UI || !UI.toast || UI.toast._m) return setTimeout(hook, 100);
    var t0 = UI.toast;
    UI.toast = function (msg, o) {
      var r = t0.apply(this, arguments), m = /\b(sent|copied|saved|recorded)\b/i.exec(String(msg || ''));
      if (m && (!o || !o.tone || o.tone === 'ok') && lastBtn && Date.now() - lastAt < 1500 && lastBtn.isConnected && lastBtn.offsetParent && !still.matches) {
        var b = lastBtn, was = b.innerHTML, w = m[1].toLowerCase(); lastBtn = null;
        b.classList.add('sent'); b.innerHTML = '<i class="tabler-check"></i>' + w.charAt(0).toUpperCase() + w.slice(1);
        setTimeout(function () { if (b.isConnected) { b.classList.remove('sent'); b.innerHTML = was; } }, 1600);
      }
      return r;
    };
    UI.toast._m = 1;
  }
  hook();
})();
