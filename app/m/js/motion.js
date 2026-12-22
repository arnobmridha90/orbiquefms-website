/* ---------------- SMALL ANIMATIONS (22 Dec 2026, from the micro-interactions reel) ----------------
   The CSS half is at the end of css/skin.css. Here:
   - selection hop: picking a filter chip or a segment morphs the dark chip across (view transitions, where the browser has them)
   - plus to cross: on Home the big + turns into x and raises the Quick actions as a short menu
   - btnDone(btn, label): a button turns green with a tick ("Sent", "Saved") for a moment
   Everything is skipped when the phone asks for reduced motion. */
(function () {
  var still = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /* selection hop: re-run the tap inside a view transition so the old and new chip morph into each other */
  var replay = false;
  document.addEventListener('click', function (e) {
    if (replay || still.matches || !document.startViewTransition) return;
    var el = e.target.closest && e.target.closest('.fchip:not(.on), .seg button:not(.on):not([aria-pressed=true])');
    if (!el || !el.parentNode.querySelector('.fchip.on, button.on, button[aria-pressed=true]')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    document.startViewTransition(function () { replay = true; try { el.click(); } finally { replay = false; } });
  }, true);

  /* plus to cross: Home's + raises its Quick actions as a menu */
  var menu = null, dim = null;
  function closeMenu() {
    if (!menu) return;
    var n = document.querySelector('.nav'); if (n) n.classList.remove('pm-open');
    var m = menu, d = dim; menu = dim = null;
    m.classList.remove('open'); d.classList.remove('open');
    setTimeout(function () { m.remove(); d.remove(); }, still.matches ? 0 : 320);
    var p = document.querySelector('.nav a[data-pm]'); if (p) { p.setAttribute('aria-expanded', 'false'); p.setAttribute('aria-label', 'Quick actions'); }
  }
  function openMenu(plus) {
    var tiles = Array.prototype.slice.call(document.querySelectorAll('.hm-quick .gtile:not(.hm-cash)'));
    if (!tiles.length) return false;
    menu = document.createElement('div'); menu.className = 'pm-menu'; menu.setAttribute('role', 'menu');
    /* the most used first, nearest the thumb: New booking, then Upload slip, Add expense, the rest */
    var rank = function (t) { var x = t.textContent.toLowerCase(); return /new booking/.test(x) ? 0 : /slip/.test(x) ? 1 : /expense/.test(x) ? 2 : /availab/.test(x) ? 3 : 4; };
    tiles.sort(function (a, b) { return rank(a) - rank(b); });
    tiles.slice(0, 4).reverse().forEach(function (t) {
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      var ic = t.querySelector('.gi'); if (ic) b.innerHTML = ic.innerHTML;
      b.appendChild(document.createTextNode(t.textContent.trim()));
      b.onclick = function () { closeMenu(); t.click(); };
      menu.appendChild(b);
    });
    dim = document.createElement('div'); dim.className = 'pm-dim'; dim.onclick = closeMenu;
    document.body.appendChild(dim); document.body.appendChild(menu);
    plus.closest('.nav').classList.add('pm-open');
    plus.setAttribute('aria-expanded', 'true'); plus.setAttribute('aria-label', 'Close quick actions');
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (menu) { menu.classList.add('open'); dim.classList.add('open'); var f = menu.lastChild; if (f) f.focus({ preventScroll: true }); } }); });
    return true;
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.nav a');
    if (!a || !a.querySelector('.plus')) return;
    if (menu) { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); return; }
    if (typeof route !== 'function' || route().name !== 'home') return;
    a.setAttribute('data-pm', '1');
    if (openMenu(a)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu) closeMenu(); });
  window.addEventListener('hashchange', closeMenu);

  /* a button turns green with a tick for a moment */
  window.btnDone = function (btn, label, ms) {
    if (!btn) return;
    var was = btn.innerHTML;
    btn.classList.add('sent');
    btn.innerHTML = (typeof I === 'function' ? I('check', 2.6) : '') + (label || 'Done');
    setTimeout(function () { if (btn.isConnected) { btn.classList.remove('sent'); btn.innerHTML = was; } }, ms || 1600);
  };
  /* when a tap on a button ends in a "sent", "copied" or "saved" message and the button is still on screen, the button says so too */
  var lastBtn = null, lastAt = 0;
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('.btn'); if (b && !b.classList.contains('sent')) { lastBtn = b; lastAt = Date.now(); } }, true);
  if (typeof say === 'function') {
    var say0 = say;
    window.say = say = function (msg) {
      var r = say0.apply(this, arguments), m = /\b(sent|copied|saved)\b/i.exec(String(msg || ''));
      if (m && lastBtn && Date.now() - lastAt < 1500 && lastBtn.isConnected && lastBtn.offsetParent && !still.matches) {
        var w = m[1].toLowerCase(); btnDone(lastBtn, w.charAt(0).toUpperCase() + w.slice(1)); lastBtn = null;
      }
      return r;
    };
  }
})();
