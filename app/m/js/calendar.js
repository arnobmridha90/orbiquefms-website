/* ---------------- CALENDAR (M1 builder owns this file) ----------------
   #calendar?d=YYYY-MM-DD : one row per car, days across. Bars are bookings coloured by status, striped bars are workshop time.
   Tap a bar to open the booking, double-tap an empty day to start a booking for that car at 10:00 (Arnob 17 Dec).
   The days scroll left and right without end: more days are added as you near either edge (the oldest far side is let go
   so the page stays light). The arrows move a week, Today comes back, the date box jumps to any day.
   The car rows follow the company's car order (Car order: pick a number or drag a row), saved for everyone. */
var CAL_W = 54, CAL_ADD = 28, CAL_MAX = 168;
var calQ = '', calFrom = null, calN = 0;
VIEW_STATE.push(function () { calQ = ''; calFrom = null; calN = 0; });
function calStart(q) { var d = q && /^\d{4}-\d{2}-\d{2}$/.test(q.d || '') ? fromInputs(q.d, '00:00') : sod(new Date()); return d; }
/* a day count to a Date at the start of that day (DST-free: Malaysia has none, but stay on whole days anyway) */
function calDay(base, n) { var d = new Date(base); d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0); return d; }

/* ----- the company's car order: an ordered list of car ids. Cars not in it follow, by plate. ----- */
function carOrderIds() {
  if (window.FMS_CAR_ORDER) return FMS_CAR_ORDER.ids || [];
  return (S && S.carOrder) || [];
}
function carOrderCanEdit() {
  if (window.FMS_CAR_ORDER) return !!FMS_CAR_ORDER.canEdit;
  return ['owner', 'manager'].indexOf(me().role) >= 0;
}
function sortByCarOrder(list) {
  var pos = {}; carOrderIds().forEach(function (id, k) { pos[id] = k; });
  return list.slice().sort(function (a, b) {
    var pa = pos[a.id], pb = pos[b.id];
    if (pa != null && pb != null) return pa - pb;
    if (pa != null) return -1; if (pb != null) return 1;
    return String(a.plate).localeCompare(String(b.plate));
  });
}
function saveCarOrder(ids) {
  if (window.FMS_CAR_ORDER) return FMS_CAR_ORDER.save(ids);
  S.carOrder = ids; save(); return Promise.resolve(true);
}
VIEWS.calendar = function (r) {
  var anchor = calStart(r.q);
  if (!calFrom || r.q.d) { calFrom = calDay(anchor, -14); calN = 70; }
  var html = topbar('Car calendar', { back: '#bookings', sub: ' ' }) + '<main class="calpage">' +
    '<div class="cal-tools"><button type="button" class="iconbtn cal-nav" onclick="calMove(-7)" aria-label="Back a week">' + I('back', 2.2) + '</button>' +
    '<button type="button" class="btn sm ghost" onclick="calToday()">Today</button>' +
    '<button type="button" class="iconbtn cal-nav next" onclick="calMove(7)" aria-label="Forward a week">' + I('back', 2.2) + '</button>' +
    '<label class="search cal-search">' + I('search') + '<input id="calq" type="search" placeholder="Plate" value="' + esc(calQ) + '" autocomplete="off" autocapitalize="characters"></label></div>' +
    '<div class="cal-tools cal-tools2"><label class="cal-goto"><span>Go to</span><input class="inp" id="calgoto" type="date" aria-label="Go to a date"></label>' +
    '<button type="button" class="btn sm ghost cal-order" onclick="carOrderSheet()">' + I('list') + 'Car order</button></div>' +
    '<div class="cal-legend">' + [['Pending', 'amber'], ['Confirmed', 'grey'], ['Agreement Sent', 'red'], ['Agreement Signed', 'orange'], ['Car Delivered', 'green'], ['Car Returned', 'blue'], ['Late return', 'late'], ['Completed', 'done']].map(function (x) { return '<span><i class="tone-' + x[1] + '"></i>' + x[0] + '</span>'; }).join('') + '<span><i class="cal-ws"></i>Workshop</span></div>' +
    '<div class="cal-wrap" id="calwrap"><div class="cal-grid" id="calgrid"></div></div></main>';
  return { html: html, keepScroll: false, after: function () {
    var wrap = $('#calwrap');
    calDraw();
    calScrollTo(calDay(anchor, -1));
    var t = null, q = $('#calq');
    q.addEventListener('input', function () { calQ = q.value; clearTimeout(t); t = setTimeout(function () { var x = wrap.scrollLeft; calDraw(); wrap.scrollLeft = x; }, 150); });
    var g = $('#calgoto');
    g.addEventListener('change', function () { if (!/^\d{4}-\d{2}-\d{2}$/.test(g.value)) return; var d = fromInputs(g.value, '00:00'); calFrom = calDay(d, -14); calN = 70; calDraw(); calScrollTo(calDay(d, -1)); });
    var busy = false;
    wrap.addEventListener('scroll', function () { if (busy) return; busy = true; requestAnimationFrame(function () { busy = false; calEdges(); calLabel(); calStick(); }); }, { passive: true });
    calFit(); window.addEventListener('resize', calFit);
  } };
};
function calDraw() { var g = $('#calgrid'); if (!g) return; g.innerHTML = calGrid(calFrom, calDay(calFrom, calN), calN); calLabel(); calStick(); }
/* the grid ends above the bottom bar, so the last car row can always be scrolled into view */
function calFit() {
  var w = $('#calwrap'); if (!w || !w.isConnected) { window.removeEventListener('resize', calFit); return; }
  var nav = document.querySelector('.nav'), navH = nav ? nav.offsetHeight : 62;
  w.style.maxHeight = Math.max(240, window.innerHeight - w.getBoundingClientRect().top - window.scrollY - navH - 10) + 'px';
}
/* a long booking keeps its name in view: the label slides along the bar as the days scroll */
function calStick() {
  var w = $('#calwrap'); if (!w) return;
  var sl = w.scrollLeft;
  [].forEach.call(w.querySelectorAll('.cal-bar.long'), function (b) {
    var t = b.firstChild, left = b.parentNode.offsetLeft + b.offsetLeft, room = b.offsetWidth - t.offsetWidth - 16;
    var x = Math.max(0, Math.min(room, sl - left)); t.style.transform = x ? 'translateX(' + x + 'px)' : '';
  });
}
function calScrollTo(d) { var w = $('#calwrap'); if (!w) return; w.scrollLeft = Math.max(0, Math.round((d - calFrom) / DAY) * CAL_W); calEdges(); calLabel(); }
/* near an edge: add days there (and let the far side go once the strip is long) */
function calEdges(dx) {
  var w = $('#calwrap'); if (!w) return;
  var edge = 10 * CAL_W, x = w.scrollLeft; dx = dx || 0;
  if (x + Math.min(0, dx) < edge) {
    calFrom = calDay(calFrom, -CAL_ADD); calN += CAL_ADD; if (calN > CAL_MAX) calN = CAL_MAX;
    calDraw(); w.scrollLeft = x + CAL_ADD * CAL_W;
  } else if (x + Math.max(0, dx) + w.clientWidth > w.scrollWidth - edge) {
    calN += CAL_ADD; var cut = Math.max(0, calN - CAL_MAX);
    if (cut) { calFrom = calDay(calFrom, cut); calN -= cut; }
    calDraw(); w.scrollLeft = x - cut * CAL_W;
  }
}
/* the dates in view, under the title */
function calLabel() {
  var w = $('#calwrap'), sub = document.querySelector('.top h1 .sub'); if (!w || !sub) return;
  var carW = (w.querySelector('.cal-car') || { offsetWidth: 92 }).offsetWidth;
  var a = calDay(calFrom, Math.floor(w.scrollLeft / CAL_W)), b = calDay(calFrom, Math.max(0, Math.floor((w.scrollLeft + w.clientWidth - carW) / CAL_W) - 1));
  sub.textContent = dShort(a) + ' to ' + dShort(b) + (b.getFullYear() !== new Date().getFullYear() || a.getFullYear() !== b.getFullYear() ? ' ' + b.getFullYear() : '');
}
function calMove(n) { var w = $('#calwrap'); if (!w) return; calEdges(n * CAL_W); /* make room first: a smooth scroll stops when days are added mid-way */ try { w.scrollBy({ left: n * CAL_W, behavior: 'smooth' }); } catch (e) { w.scrollLeft += n * CAL_W; } }
function calToday() { var t = sod(new Date()); calFrom = calDay(t, -14); calN = 70; calDraw(); calScrollTo(calDay(t, -1)); }
/* '2 days', '4d 2h', '5h' */
function calLen(a, b) { var h = Math.round((new Date(b) - new Date(a)) / HOUR), d = Math.floor(h / 24), r = h % 24; return h < 24 ? h + 'h' : r ? d + 'd ' + r + 'h' : d + (d === 1 ? ' day' : ' days'); }
function calGrid(s, e, N) {
  var S0 = s.getTime(), E0 = e.getTime(), today = sod(new Date()).getTime(), term = normPlate(calQ.trim());
  var inRange = function (a, b) { return new Date(a).getTime() < E0 && (b ? new Date(b).getTime() : Infinity) > S0; };
  var head = '<div class="cal-row cal-head"><div class="cal-car">Car</div><div class="cal-track" style="width:' + N * CAL_W + 'px">';
  for (var i = 0; i < N; i++) {
    var d = calDay(s, i), wk = d.getDay() === 0 || d.getDay() === 6;
    head += '<div class="cal-day' + (d.getTime() === today ? ' today' : '') + (wk ? ' wk' : '') + '" style="left:' + i * CAL_W + 'px;width:' + CAL_W + 'px"><small>' + WD[d.getDay()] + '</small><b>' + d.getDate() + '</b>' + (d.getDate() === 1 || i === 0 ? '<em>' + MO[d.getMonth()] + '</em>' : '') + '</div>';
  }
  head += '</div></div>';
  var rows = '', n = 0;
  sortByCarOrder(S.cars).forEach(function (c) {
    var bks = S.bookings.filter(function (b) { return b.car === c.id && b.bookingStatus !== 'Cancelled' && inRange(b.start, b.end); });
    var dts = (S.downtime || []).filter(function (d) { return d.car === c.id && inRange(d.from, d.to); });
    if ((c.status === 'inactive' || c.status === 'sold') && !bks.length) return;
    if (term && normPlate(c.plate).indexOf(term) < 0 && !wordsMatch(calQ.trim(), c.make + ' ' + c.model)) return;
    n++;
    var cells = '';
    for (var i = 0; i < N; i++) {
      var d = calDay(s, i), past = d.getTime() < today, wk = d.getDay() === 0 || d.getDay() === 6, st = new Date(d); st.setHours(10, 0, 0, 0); if (d.getTime() === today && st.getTime() < Date.now()) { st = new Date(); st.setHours(st.getHours() + 1, 0, 0, 0); } /* today after 10 am: the next full hour */
      cells += '<button type="button" class="cal-cell' + (wk ? ' wk' : '') + (d.getTime() === today ? ' today' : '') + '" style="left:' + i * CAL_W + 'px;width:' + CAL_W + 'px"' +
        (past || c.status !== 'active' ? ' disabled aria-hidden="true" tabindex="-1"' : ' aria-label="New booking for ' + esc(c.plate) + ' on ' + dLong(d) + '" onclick="calCellTap(this,\'' + hashWith('new', { car: c.id, start: st.toISOString() }) + '\')"') + '></button>';
    }
    var px = function (t) { return Math.max(0, Math.min(N * CAL_W, (t - S0) / DAY * CAL_W)); };
    var bars = dts.map(function (d) {
      var a = px(new Date(d.from).getTime()), z = px(d.to ? new Date(d.to).getTime() : E0);
      return '<div class="cal-bar ws" style="left:' + a + 'px;width:' + Math.max(8, z - a - 2) + 'px" title="' + esc(d.reason || 'Workshop') + '"><span>' + esc(d.reason || 'Workshop') + '</span></div>';
    }).join('');
    /* a short bar's name may run past it only into empty space: up to the next bar on the row */
    var starts = dts.map(function (d) { return px(new Date(d.from).getTime()); }).concat(bks.map(function (b) { return px(new Date(b.start).getTime()); }));
    bars += bks.map(function (b) {
      var a = px(new Date(b.start).getTime()), z = px(new Date(b.end).getTime()), w = Math.max(10, z - a - 2), late = isLate(b), tone = late ? 'red' : BK_TONE[b.bookingStatus] || 'grey';
      var cu = cust(b.cust), len = calLen(b.start, b.end);
      /* the tap area is at least 40 px wide, centred on the bar and kept inside the row */
      var hw = Math.max(40, w), hl = Math.max(0, Math.min(N * CAL_W - hw, a - (hw - w) / 2));
      return '<button type="button" class="cal-hit" style="left:' + hl + 'px;width:' + hw + 'px" onclick="location.hash=\'#booking/' + b.id + '\'" aria-label="' + esc(b.code + ', ' + cu.name + ', ' + liveStatus(b) + ', ' + durationText(b.start, b.end)) + '">' +
        '<span class="cal-bar tone-' + tone + (w < 100 ? ' narrow' : ' long') + (late ? ' late' : '') + (b.bookingStatus === 'Completed' ? ' done' : '') + (new Date(b.start).getTime() < S0 ? ' cut-l' : '') + (new Date(b.end).getTime() > E0 ? ' cut-r' : '') + '" style="left:' + (a - hl) + 'px;width:' + w + 'px"><span' + (w < 100 ? ' style="--bw:' + Math.max(0, w - 7) + 'px;max-width:' + Math.max(w - 8, starts.reduce(function (m, x) { return x > a + 1 && x < m ? x : m; }, N * CAL_W) - a - 8) + 'px"' : '') + '>' + esc(firstName(cu.name)) + ' · ' + len + '</span></span></button>';
    }).join('');
    rows += '<div class="cal-row"><a class="cal-car" href="#car/' + c.id + '"><span class="cal-pic">' + carPic(c) + '</span><b>' + esc(c.plate) + '</b><small>' + esc(c.model) + (c.status !== 'active' ? ' · ' + (c.status === 'sold' ? 'Sold' : 'Not in use') : '') + '</small></a><div class="cal-track" style="width:' + N * CAL_W + 'px">' + cells + bars + '</div></div>';
  });
  if (!n) rows = '<div class="empty cal-empty">No car matches “' + esc(calQ) + '”.</div>';
  return head + rows;
}

/* ----- Car order sheet: each car has a number to pick (its place) and a handle to drag. Save keeps it for everyone. ----- */
function carOrderSheet() {
  var edit = carOrderCanEdit();
  var list = sortByCarOrder(S.cars.filter(function (c) { return c.status !== 'sold' || carOrderIds().indexOf(c.id) >= 0; }));
  var ids = list.map(function (c) { return c.id; });
  var rowsHtml = function () {
    return ids.map(function (id, k) {
      var c = car(id);
      return '<li class="co-row" data-id="' + esc(id) + '">' +
        (edit ? '<span class="co-grip" aria-hidden="true">' + I('grip', 3.2) + '</span>' : '') +
        '<span class="co-pic">' + carPic(c) + '</span><span class="co-t"><b>' + esc(c.plate) + '</b><small>' + esc(c.model) + (c.status !== 'active' ? ' · ' + (c.status === 'sold' ? 'Sold' : 'Not in use') : '') + '</small></span>' +
        (edit ? '<select class="co-no" aria-label="Place of ' + esc(c.plate) + '">' + ids.map(function (x, j) { return '<option value="' + j + '"' + (j === k ? ' selected' : '') + '>' + (j + 1) + '</option>'; }).join('') + '</select>' : '<span class="co-n">' + (k + 1) + '</span>') +
        '</li>';
    }).join('');
  };
  var html = sheetHead('Car order', edit ? 'Pick a number for a car, or drag it by the handle. The calendar shows the cars in this order for everyone.' : 'The calendar shows the cars in this order. Only the owner or a manager can change it.') +
    '<ol class="co-list noswipe" id="colist">' + rowsHtml() + '</ol>' +
    (edit ? '<div class="sheet-foot co-foot"><button type="button" class="btn ghost" id="coaz">A to Z by plate</button><button type="button" class="btn" id="cosave">Save order</button></div>' : '');
  sheet(html, function (sh) {
    if (!edit) return;
    var ol = sh.querySelector('#colist');
    var redraw = function () { ol.innerHTML = rowsHtml(); };
    ol.addEventListener('change', function (e) {
      var s = e.target.closest('.co-no'); if (!s) return;
      var id = s.closest('.co-row').getAttribute('data-id'), from = ids.indexOf(id), to = +s.value;
      ids.splice(from, 1); ids.splice(to, 0, id); redraw();
      var row = ol.querySelector('[data-id="' + id + '"]'); if (row) { row.classList.add('co-hit'); row.scrollIntoView({ block: 'nearest' }); }
    });
    /* drag by the handle (finger or mouse): the row follows, the others make room */
    ol.addEventListener('pointerdown', function (e) {
      var g = e.target.closest('.co-grip'); if (!g) return;
      e.preventDefault();
      var row = g.closest('.co-row'), y0 = e.clientY, startTop = row.offsetTop;
      row.classList.add('co-drag'); var pid = e.pointerId, hold = function (ev) { ev.preventDefault(); };
      var move = function (ev) { if (ev.pointerId !== pid) return;
        var dy = ev.clientY - y0; row.style.transform = 'translateY(' + dy + 'px)';
        var rr = row.getBoundingClientRect(), mid = rr.top + rr.height / 2, others = [].slice.call(ol.children).filter(function (x) { return x !== row; });
        var at = others.findIndex(function (x) { var rc = x.getBoundingClientRect(); return rc.top + rc.height / 2 > mid; }); if (at < 0) at = others.length;
        var target = others[at] || null;
        if (row.nextElementSibling !== target) {
          var before = row.offsetTop; ol.insertBefore(row, target); var after = row.offsetTop;
          startTop += 0; y0 += after - before; row.style.transform = 'translateY(' + (ev.clientY - y0) + 'px)';
        }
        /* keep scrolling the list when the row nears its top or bottom */
        var r = sh.getBoundingClientRect(); if (ev.clientY < r.top + 60) sh.scrollTop -= 8; else if (ev.clientY > r.bottom - 90) sh.scrollTop += 8;
      };
      var up = function (ev) { if (ev && ev.pointerId !== pid) return;
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('touchmove', hold, { passive: false });
        row.classList.remove('co-drag'); row.style.transform = '';
        ids = [].slice.call(ol.children).map(function (x) { return x.getAttribute('data-id'); }); redraw();
      };
      /* listen on the window: moving the row in the list drops the pointer capture on phones, which stopped the drag after one step */
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('touchmove', hold, { passive: false });
    });
    sh.querySelector('#coaz').onclick = function () { ids.sort(function (a, b) { return String(car(a).plate).localeCompare(String(car(b).plate)); }); redraw(); };
    sh.querySelector('#cosave').onclick = function () {
      var b = this; b.disabled = true;
      saveCarOrder(ids.slice()).then(function () { closeSheet(); say('Car order saved'); if (route().name === 'calendar') { var w = $('#calwrap'), x = w ? w.scrollLeft : 0; calDraw(); if (w) w.scrollLeft = x; } },
        function (err) { b.disabled = false; say('Could not save the car order: ' + ((err && err.message) || err)); });
    };
  });
}

/* Arnob 17 Dec: an empty day starts a New booking only on a double tap, like bookings in the list. The first tap marks the day. */
var _calTap = { el: null, t: 0 };
function calCellTap(el, hash) {
  var now = Date.now();
  if (_calTap.el === el && now - _calTap.t < 500) { _calTap = { el: null, t: 0 }; location.hash = hash; return; }
  [].forEach.call(document.querySelectorAll('.cal-cell.tap1'), function (x) { x.classList.remove('tap1'); });
  el.classList.add('tap1'); _calTap = { el: el, t: now };
  try { if (!sessionStorage.getItem('fms.calTapHint')) { sessionStorage.setItem('fms.calTapHint', '1'); say('Double-tap an empty day to start a booking'); } } catch (x) {}
}
