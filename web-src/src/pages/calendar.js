/* ===================================================================
   Page: Calendar (#page=calendar)   Owner: builder 3
   A fleet timeline: one row per car, bookings as coloured bars across days, workshop time as striped bars.
   Address: #page=calendar&view=timeline|month|week|day|list&date=2026-10-19&q=plate
   Cars that are Not in use or Sold are left off unless a booking in the dates is on them. Double-clicking an empty day on a car's
   row starts a New Booking for that car and day at 10:00 AM. A plate box filters the rows. The list opens at today.
   Timeline scrolls left and right without end: days are added as you near either edge (the far side is let go once the
   strip is long). The car rows follow the company's car order (Car order: pick a number or drag a row), saved for everyone.
   =================================================================== */
var CL_VIEWS = [['timeline', 'Timeline'], ['month', 'Month'], ['week', 'Week'], ['day', 'Day'], ['list', 'List']];
/* bar colour from booking status + payment status (red, yellow, green, blue, grey) */
var CL_TONES = { red: ['Deposit or extension due', 'error'], yellow: ['Signed, deposit or full payment in', 'warning'], green: ['Out with the renter, paid', 'success'], blue: ['Returned, refund pending', 'info'], grey: ['Other', 'grey'] };
function clTone(x) {
  var s = x.status, p = x.pay;
  if ((s === 'Agreement Sent' || s === 'Agreement Signed') && p === 'Deposit due') return 'red';
  if (s === 'Car Delivered' && p === 'Extension due') return 'red';
  if (s === 'Agreement Signed' && (p === 'Deposit Received' || p === 'Full Payment Received')) return 'yellow';
  if (s === 'Car Delivered' && (p === 'Full Payment Received' || p === 'Extension paid')) return 'green';
  if (s === 'Car Returned' && p === 'Refund Pending') return 'blue';
  return 'grey';
}
/* the same car: by id, not by object (after a refresh a booking could hold a fresh copy of its car) */
function clSame(a, b) { return a === b || !!(a && b && a.id != null && a.id === b.id); }
function clDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function clAdd(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function clDays(x) { var h = Math.round((x.end - x.start) / 36e5), dd = Math.floor(h / 24), r = h % 24; return [dd ? plural(dd, 'day') : '', r ? plural(r, 'hour') : ''].filter(Boolean).join(' ') || '0 hours'; }
/* the range a view shows around an anchor day */
function clRange(view, a) {
  if (view === 'timeline') { var s = clAdd(a, -4); return { from: s, to: clAdd(s, 42), n: 42, unit: 'day', step: 42, label: UI.fmt.date(s).replace(/ \d{4}$/, '') + ' to ' + UI.fmt.date(clAdd(s, 41)) }; }
  if (view === 'month' || view === 'list') { var m = new Date(a.getFullYear(), a.getMonth(), 1), e = new Date(a.getFullYear(), a.getMonth() + 1, 1); return { from: m, to: e, n: Math.round((e - m) / DAY), unit: 'day', month: true, label: MONTHS[m.getMonth()] + ' ' + m.getFullYear() }; }
  if (view === 'week') { var w = clAdd(a, -((a.getDay() + 6) % 7)); return { from: w, to: clAdd(w, 7), n: 7, unit: 'day', step: 7, label: w.getDate() + ' ' + MON[w.getMonth()] + ' to ' + UI.fmt.date(clAdd(w, 6)) }; }
  return { from: a, to: clAdd(a, 1), n: 24, unit: 'hour', step: 1, label: a.getDate() + ' ' + MONTHS[a.getMonth()] + ' ' + a.getFullYear() };
}
/* ----- the company's car order: ordered car ids; cars not in it follow by plate. The real app sets FMS_CAR_ORDER
   (cloud-web.js: blob 'carOrder', changed by the owner or a manager); the demo keeps it in this browser. ----- */
function clOrderIds() {
  if (window.FMS_CAR_ORDER) return FMS_CAR_ORDER.ids || [];
  try { return JSON.parse(localStorage.getItem('fms.web.carOrder') || '[]'); } catch (e) { return []; }
}
function clOrderCanEdit() { return window.FMS_CAR_ORDER ? !!FMS_CAR_ORDER.canEdit : true; }
function clOrderSave(ids) {
  if (window.FMS_CAR_ORDER) return FMS_CAR_ORDER.save(ids);
  try { localStorage.setItem('fms.web.carOrder', JSON.stringify(ids)); } catch (e) {}
  return Promise.resolve(true);
}
function clSortCars(list) {
  var pos = {}; clOrderIds().forEach(function (id, k) { pos[id] = k; });
  return list.slice().sort(function (a, b) {
    var pa = pos[a.id], pb = pos[b.id];
    if (pa != null && pb != null) return pa - pb;
    if (pa != null) return -1; if (pb != null) return 1;
    return String(a.plate).localeCompare(String(b.plate));
  });
}
/* booking names stay readable: a bar too short for its text shows the name only, as a white label just after the bar, so
   the coloured bar alone shows the booked time (a same-colour pill made bookings look a day longer, Arnob 21 Dec); a long bar that starts before the dates in view slides its name into view (clStick, on scroll) */
function clFitLabels(wrap) {
  if (!wrap) return;
  [].forEach.call(wrap.querySelectorAll('.cl-track'), function (t) {
    var bars = [].slice.call(t.querySelectorAll('.cl-ev'));
    bars.forEach(function (b) {
      if (!(b.scrollWidth > b.clientWidth + 1 && b.clientWidth < 170)) return;
      /* the pill may only run into empty space: stop it before the next bar in the same lane (or the row's end) */
      var L = b.offsetLeft, R = L + b.offsetWidth, T = b.offsetTop, B = T + b.offsetHeight, stop = t.scrollWidth;
      bars.forEach(function (o) {
        if (o === b) return;
        var oT = o.offsetTop, oB = oT + o.offsetHeight;
        if (oB <= T || oT >= B) return;
        if (o.offsetLeft >= R - 1 && o.offsetLeft < stop) stop = o.offsetLeft;
      });
      var et = b.querySelector('.cl-et');
      var room = stop - R - 4 - 3;
      if (room < 28) return;
      b.classList.add('narrow');
      if (et) et.style.maxWidth = room + 'px';
      var nm = b.querySelector('.cl-et b');
      if (nm && !b.title) b.title = nm.textContent;
    });
  });
}
function clStick(wrap) {
  if (!wrap) return;
  var sl = wrap.scrollLeft;
  [].forEach.call(wrap.querySelectorAll('.cl-ev'), function (b) {
    if (b.classList.contains('narrow')) return;
    var x = Math.max(0, Math.min(b.offsetWidth - 140, sl - b.offsetLeft));
    b.style.paddingLeft = x > 0 ? (8 + x) + 'px' : '';
  });
}
var CL_TW = 48, CL_ADD = 28, CL_MAX = 196;
function clHour(h) { return (h % 12 || 12) + ' ' + (h < 12 ? 'AM' : 'PM'); }

PAGES['calendar'] = {
  title: 'Calendar',
  render: function (root, ctx) {
    var st = ctx.state, p = ctx.params, d = ctx.data, money = ctx.can('calendar.see_amounts');
    st.view = p.view && CL_VIEWS.some(function (v) { return v[0] === p.view; }) ? p.view : st.view || 'timeline';
    st.date = p.date && UI.parseDate(p.date) && !isNaN(UI.parseDate(p.date)) ? clDay(UI.parseDate(p.date)) : st.date || clDay(NOW());
    var today = clDay(NOW());
    if (p.q != null) st.q = p.q;
    st.q = st.q || '';

    root.innerHTML = '<div class="pg-h"><div><h1>Calendar</h1><p>Every car, every booking, day by day.</p></div><div class="acts">' +
      UI.btn('Car order', { kind: 'o', icon: 'arrows-sort', attrs: { 'data-cl': 'order' } }) +
      UI.btn('Check availability', { kind: 'o', icon: 'calendar-search', attrs: { 'data-cl': 'avail' } }) +
      (ctx.can('bookings.create') ? UI.btn('New Booking', { icon: 'plus', attrs: { 'data-cl': 'new' } }) : '') + '</div></div>' +
      '<div class="card cl-card"><div class="cl-bar"><div class="cl-nav">' + UI.iconBtn('chevron-left', 'Previous', { attrs: { 'data-cl': 'prev' } }) + UI.iconBtn('chevron-right', 'Next', { attrs: { 'data-cl': 'next' } }) +
      UI.btn('Today', { kind: 'tonal', size: 'sm', attrs: { 'data-cl': 'today' } }) + '<h2 class="cl-label" id="cl-label"></h2></div>' +
      '<div class="cl-right"><div class="cl-q">' + UI.input({ key: 'clq', icon: 'search', placeholder: 'Find a plate', value: st.q, type: 'search', attrs: { 'aria-label': 'Find a car by its plate', autocomplete: 'off' } }) + '</div><span class="cl-count" id="cl-count"></span><div class="cl-views" role="tablist" aria-label="View">' + CL_VIEWS.map(function (v) { return '<button type="button" role="tab" data-view="' + v[0] + '" aria-selected="' + (st.view === v[0]) + '">' + v[1] + '</button>'; }).join('') + '</div></div></div>' +
      '<div class="cl-legend">' + Object.keys(CL_TONES).map(function (k) { return '<span><i class="cl-sw ' + k + '"></i>' + CL_TONES[k][0] + '</span>'; }).join('') + '<span><i class="cl-sw shop"></i>Workshop</span>' + (ctx.can('bookings.create') ? '<span class="cl-hint">' + i('hand-click') + 'Double-click an empty day on a car to book it</span>' : '') + '</div>' +
      '<div id="cl-body"></div></div>';
    var body = root.querySelector('#cl-body');

    /* the timeline's strip of days: st.tlFrom + st.tlN days, set around the chosen date and grown while scrolling */
    if (!st.tlFrom || p.date) { st.tlFrom = clAdd(st.date, -21); st.tlN = 84; }
    function curRange() {
      if (st.view !== 'timeline') return clRange(st.view, st.date);
      var to = clAdd(st.tlFrom, st.tlN);
      return { from: st.tlFrom, to: to, n: st.tlN, unit: 'day', step: 7, label: UI.fmt.date(st.tlFrom) };
    }
    function tlLabel(wrap) {
      if (st.view !== 'timeline' || !wrap) return;
      var left = (wrap.querySelector('.cl-corner') || { offsetWidth: 208 }).offsetWidth;
      var a = clAdd(st.tlFrom, Math.floor(wrap.scrollLeft / CL_TW)), b = clAdd(st.tlFrom, Math.max(0, Math.floor((wrap.scrollLeft + wrap.clientWidth - left) / CL_TW) - 1));
      root.querySelector('#cl-label').textContent = UI.fmt.date(a).replace(a.getFullYear() === b.getFullYear() ? / \d{4}$/ : /$^/, '') + ' to ' + UI.fmt.date(b);
      st.date = clAdd(a, 2);
    }
    /* near either edge: more days there; the far side goes once the strip is long */
    function tlEdges(wrap, dx) {
      var x = wrap.scrollLeft, y = wrap.scrollTop, edge = 10 * CL_TW; dx = dx || 0;
      if (x + Math.min(0, dx) < edge) {
        st.tlFrom = clAdd(st.tlFrom, -CL_ADD); st.tlN = Math.min(CL_MAX, st.tlN + CL_ADD);
        draw({ x: x + CL_ADD * CL_TW, y: y });
      } else if (x + Math.max(0, dx) + wrap.clientWidth > wrap.scrollWidth - edge) {
        st.tlN += CL_ADD; var cut = Math.max(0, st.tlN - CL_MAX);
        if (cut) { st.tlFrom = clAdd(st.tlFrom, cut); st.tlN -= cut; }
        draw({ x: x - cut * CL_TW, y: y });
      }
    }
    function inRange(r) {
      var bks = d.bookings.filter(function (x) { return x.status !== 'Cancelled' && x.start < r.to && x.end > r.from; });
      var shop = d.downtime.filter(function (w) { return w.from < r.to && (w.to || NOW()) > r.from; });
      return { bks: bks, shop: shop };
    }
    /* the plate box: spaces and dashes do not matter ('vkp4418' finds VKP 4418); model words work too */
    function carMatch(c) { var q = (st.q || '').trim(); if (!q) return true; var np = normPlate(q); return (np.length && normPlate(c.plate).indexOf(np) >= 0) || UI.wordsMatch(c.plate + ' ' + carName(c) + ' ' + c.color, q); }
    /* cars on the calendar: active ones, plus a Not in use or Sold car only when a booking in these dates is on it */
    function shownCars(ev) { return clSortCars(d.cars).filter(function (c) { return (!c.fleet || c.fleet === 'Active' || ev.bks.some(function (x) { return clSame(x.car, c); })) && carMatch(c); }); }
    function draw(keep) {
      var r = curRange(), ev = inRange(r), cars = shownCars(ev);
      if (st.q) { ev = { bks: ev.bks.filter(function (x) { return cars.some(function (c) { return clSame(x.car, c); }); }), shop: ev.shop.filter(function (w) { return cars.some(function (c) { return c.id === w.car; }); }) }; }
      root.querySelector('#cl-label').textContent = r.label;
      root.querySelector('#cl-count').textContent = plural(cars.length, 'car') + ' · ' + plural(ev.bks.length, 'booking');
      root.querySelectorAll('[data-view]').forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-view') === st.view)); });
      if (st.view === 'list') {
        body.innerHTML = listHtml(r, ev);
        /* the list opens at today */
        var td = body.querySelector('.cl-lday.td'), ls = body.querySelector('.cl-list'); if (td && ls) ls.scrollTop = Math.max(0, td.offsetTop);
        return;
      }
      body.innerHTML = gridHtml(r, ev, cars);
      var wrap = body.querySelector('.cl-wrap');
      clFitLabels(wrap);
      if (st.view === 'timeline' && wrap) {
        if (keep) { wrap.scrollLeft = keep.x; wrap.scrollTop = keep.y; }
        else wrap.scrollLeft = Math.max(0, Math.round((st.date - st.tlFrom) / DAY) - 2) * CL_TW;
        var busy = false;
        wrap.addEventListener('scroll', function () { if (busy) return; busy = true; requestAnimationFrame(function () { busy = false; if (!wrap.isConnected) return; tlLabel(wrap); clStick(wrap); tlEdges(wrap); }); }, { passive: true });
        tlLabel(wrap); clStick(wrap);
        if (!keep) tlEdges(wrap);
        return;
      }
      /* scroll so today (or 8 AM on the day view) is in sight */
      var tx = st.view === 'day' ? 8 / 24 : (today - r.from) / (r.to - r.from);
      var tr = wrap && wrap.querySelector('.cl-track'); if (tr && tx > 0 && tx < 1) { wrap.scrollLeft = Math.max(0, tr.offsetWidth * tx - (st.view === 'day' ? 0 : 120)); }
    }
    function gridHtml(r, ev, cars) {
      var colW = { timeline: CL_TW, month: 46, week: 120, day: 64 }[st.view], span = r.to - r.from, pct = function (t) { return Math.max(0, Math.min(100, (t - r.from) / span * 100)); };
      var cells = [], head = '';
      for (var k = 0; k < r.n; k++) {
        if (r.unit === 'day') {
          var dt = clAdd(r.from, k), we = dt.getDay() === 0 || dt.getDay() === 6, td = +dt === +today;
          cells.push(td ? 'td' : we ? 'we' : '');
          head += '<div class="cl-hd' + (td ? ' td' : we ? ' we' : '') + '">' + (dt.getDate() === 1 || k === 0 ? '<em>' + MON[dt.getMonth()] + '</em>' : '<em></em>') + '<span>' + WD[dt.getDay()] + '</span><b>' + dt.getDate() + '</b></div>';
        } else {
          var nowH = +r.from === +today ? NOW().getHours() : -1;
          cells.push(k === nowH ? 'td' : '');
          head += '<div class="cl-hd hr' + (k === nowH ? ' td' : '') + '"><b>' + clHour(k) + '</b></div>';
        }
      }
      var bg = '<div class="cl-bg">' + cells.map(function (c) { return '<i class="' + c + '"></i>'; }).join('') + '</div>';
      var nowP = NOW() > r.from && NOW() < r.to ? '<span class="cl-now" style="left:' + pct(NOW()) + '%" aria-hidden="true"></span>' : '';
      var minW = r.n * colW;
      /* bookings that fall inside a workshop period of their car: both bars get a red outline and a warning icon */
      var clash = {}; workshopClashes(d).forEach(function (z) { clash[z.b.code] = z.w; clash[z.w.id] = z.b; });
      var clashI = function (key, what) { return clash[key] ? i('alert-triangle', 'cl-cx') : ''; };
      var rows = cars.map(function (c) {
        var items = ev.bks.filter(function (x) { return clSame(x.car, c); }).map(function (x) { return { s: x.start, e: x.end, b: x }; })
          .concat(ev.shop.filter(function (w) { return w.car === c.id; }).map(function (w) { return { s: w.from, e: w.to || new Date(Math.max(+NOW(), +r.to)), w: w }; }))
          .sort(function (a, b) { return a.s - b.s; });
        var lanes = [];
        items.forEach(function (it) { var l = 0; while (lanes[l] && lanes[l] > it.s) l++; lanes[l] = it.e; it.lane = l; });
        var nl = Math.max(1, lanes.length);
        var bars = items.map(function (it) {
          var L = pct(it.s), R = pct(it.e), cut = it.s < r.from, cutR = it.e > r.to;
          var style = 'left:' + L + '%;width:calc(' + Math.max(R - L, 0) + '% - 3px);top:' + (8 + it.lane * 30) + 'px';
          if (it.w) return '<button type="button" class="cl-ev shop' + (it.w.back ? ' past' : '') + (cut ? ' cl' : '') + (cutR ? ' cr' : '') + (clash[it.w.id] ? ' clash' : '') + '" style="' + style + '" data-shop="' + it.w.id + '" title="Workshop: ' + esc(it.w.reason) + (clash[it.w.id] ? '. Clashes with booking ' + clash[it.w.id].code : '') + '"><span class="cl-et">' + clashI(it.w.id) + '<b>Workshop · ' + esc(it.w.reason === 'Accident' ? 'Accident repair' : it.w.reason) + '</b><span class="cl-ex">' + (it.w.note ? ' · ' + esc(it.w.note) : '') + '</span></span></button>';
          var x = it.b;
          return '<button type="button" class="cl-ev ' + clTone(x) + (cut ? ' cl' : '') + (cutR ? ' cr' : '') + (clash[x.code] ? ' clash' : '') + '" style="' + style + '" data-bk="' + x.code + '"' + (clash[x.code] ? ' title="Clashes with workshop time (' + esc(clash[x.code].reason.toLowerCase()) + ')"' : '') + ' aria-label="' + esc(x.code + ', ' + x.cust.name + ', ' + x.status + (clash[x.code] ? ', clashes with workshop time' : '')) + '"><span class="cl-et">' + clashI(x.code) + '<b>' + esc(x.cust.name) + '</b><span class="cl-ex"> • ' + tm(x.start) + ' - ' + tm(x.end) + ' • ' + clDays(x) + '</span></span></button>';
        }).join('');
        return '<div class="cl-car" data-car="' + c.id + '" role="button" tabindex="0" title="Open ' + esc(c.plate) + (clOrderCanEdit() ? '. Drag up or down to change the car order' : '') + '">' + carsThumb(c, 'cl-ph') + '<div class="cl-ci"><b>' + esc(c.plate) + '</b><span>' + esc(carName(c)) + '</span><small>' + esc(c.color) + (c.fleet && c.fleet !== 'Active' ? ' · ' + esc(c.fleet) : '') + '</small></div></div>' +
          '<div class="cl-track' + (ctx.can('bookings.create') && (!c.fleet || c.fleet === 'Active') ? ' book' : '') + '" style="height:' + (16 + nl * 30) + 'px" data-row="' + c.id + '">' + bg + nowP + bars + '</div>';
      }).join('');
      return '<div class="cl-wrap"><div class="cl-grid" style="grid-template-columns:var(--cl-left) minmax(' + minW + 'px,1fr);min-width:calc(var(--cl-left) + ' + minW + 'px)">' +
        '<div class="cl-corner">Cars (' + cars.length + ')</div><div class="cl-head" style="grid-template-columns:repeat(' + r.n + ',minmax(0,1fr))">' + head + '</div>' + rows + '</div></div>' +
        (cars.length ? '' : st.q ? UI.empty({ icon: 'car-off', title: 'No car matches "' + st.q + '"', text: 'Try the numbers of the plate, or clear the box.' }) : UI.empty({ icon: 'car-off', title: 'No cars yet', text: 'Add a car on the Cars page to see it here.' }));
    }
    function listHtml(r, ev) {
      /* an agenda: each booking shows on its pick-up day and on its return day (a booking that only passes through the
         range shows once at the top as Continues) */
      var inR = function (t) { return t >= r.from && t < r.to; }, bi = [];
      ev.bks.forEach(function (x) { var a = inR(x.start), z = inR(x.end); if (a) bi.push({ at: x.start, b: x, kind: 'out' }); if (z) bi.push({ at: x.end, b: x, kind: 'back' }); if (!a && !z) bi.push({ at: x.start, b: x, kind: 'on' }); });
      var items = bi.concat(ev.shop.map(function (w) { return { at: w.from, w: w }; })).sort(function (a, b) { return a.at - b.at; });
      if (!items.length) return UI.empty({ icon: 'calendar-off', title: 'No events to display', text: 'No bookings or workshop time in ' + r.label + '.' });
      var groups = {}, order = [];
      items.forEach(function (it) { var k = UI.isoDate(it.at < r.from ? r.from : it.at); if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(it); });
      /* a Today heading even on a day with nothing, so the list always opens at today */
      var tk = UI.isoDate(today); if (today >= r.from && today < r.to && !groups[tk]) { groups[tk] = []; order.push(tk); order.sort(); }
      return '<div class="cl-list">' + order.map(function (k) {
        var dt = UI.parseDate(k);
        return '<div class="cl-lday' + (+dt === +today ? ' td' : '') + '"><span>' + (+dt === +today ? 'Today, ' : '') + WDL[dt.getDay()] + '</span><b>' + UI.fmt.date(dt) + '</b></div>' + groups[k].map(function (it) {
          if (it.w) { var c = carById(it.w.car); return '<button type="button" class="cl-li" data-shop="' + it.w.id + '"><span class="cl-lt">' + (it.at < r.from ? 'Continues' : tm(it.w.from)) + '</span><i class="cl-sw shop"></i><span class="cl-lx"><b>Workshop · ' + esc(it.w.reason) + '</b><span>' + (c ? esc(c.plate) + ' · ' + esc(carName(c)) : '') + ' · until ' + (it.w.to ? UI.fmt.dateTime(it.w.to) : 'no date set') + '</span></span></button>'; }
          var x = it.b;
          var back = it.kind === 'back';
          return '<button type="button" class="cl-li" data-bk="' + x.code + '"><span class="cl-lt">' + (it.kind === 'on' ? 'Continues' : '<b>' + tm(it.at) + '</b>' + UI.chip(back ? 'Return' : 'Pick-up', back ? 'grey' : 'info', { icon: back ? 'arrow-back-up' : 'key' })) + '</span><i class="cl-sw ' + clTone(x) + '"></i><span class="cl-lx"><b>' + esc(x.cust.name) + ' · ' + esc(x.car.plate) + '</b><span>' + x.code + ' · ' + clDays(x) + (back ? ', out since ' + UI.fmt.dateTime(x.start) : ', until ' + UI.fmt.dateTime(x.end)) + '</span></span><span class="cl-lc">' + UI.status('booking', x.status) + UI.status('payment', x.pay) + '</span></button>';
        }).join('') + (groups[k].length ? '' : '<div class="cl-lnone">No pick-ups, returns or workshop time today.</div>');
      }).join('') + '</div>';
    }
    function pointAnchor(ev, el) {
      var rc = el.getBoundingClientRect(), x = ev.clientX || rc.left + 10, y = ev.clientY || rc.bottom;
      return { getBoundingClientRect: function () { return { left: x, right: x, top: y - 4, bottom: y + 4 }; }, contains: function (t) { return el.contains(t); } };
    }
    function bookingCard(x) {
      var paid = DB.received(x.code) || x.received || 0, mrow = function (l, v, strong) { return '<div class="cl-tr' + (strong ? ' st' : '') + '"><span>' + l + '</span><b>' + v + '</b></div>'; };
      return '<div class="cl-tip"><div class="cl-tip-h"><b>' + esc(x.cust.name) + '</b>' + UI.phone(x.cust.phone, { wa: true }) + '</div>' +
        '<div class="cl-tip-s"><div><b>' + clDays(x) + '</b></div><div>' + UI.fmt.dateTime(x.start) + '</div><div>' + UI.fmt.dateTime(x.end) + '</div><div class="faint">' + esc(x.car.plate) + ' · ' + esc(carName(x.car)) + '</div></div>' +
        (money ? '<div class="cl-tip-s"><div class="faint">Daily: ' + UI.fmt.money(x.rate || x.car.rate) + ' · Hourly: ' + UI.fmt.money(x.hourly || x.car.hourly) + '</div>' + mrow('Total Rent', UI.money(x.rent), true) + mrow('Security Deposit', UI.money(x.dep)) + (x.disc ? mrow('Discount', '- ' + UI.money(x.disc)) : '') + mrow('Total Amount Paid', UI.money(paid), true) + '</div>' : '<div class="cl-tip-s faint">Amounts are hidden for your role.</div>') +
        (function () { var z = workshopClashes(d).filter(function (q) { return q.b === x; })[0]; return z ? '<div class="cl-tip-s">' + UI.alert('This booking clashes with workshop time (' + z.w.reason.toLowerCase() + ', ' + UI.fmt.dt(z.w.from) + (z.w.to ? ' to ' + UI.fmt.dt(z.w.to) : ', no return date') + '). Move the booking to another car or change the workshop dates.', 'bad') + '</div>' : ''; })() +
        '<div class="cl-tip-s"><div class="cl-tr"><span>Booking Status</span>' + UI.status('booking', x.status) + '</div><div class="cl-tr"><span>Payment Status</span>' + UI.status('payment', x.pay || 'None') + '</div><div class="cl-tr"><span>Booking ID</span><b class="mono">' + x.code + '</b></div></div>' +
        '<div class="cl-tip-a">' + UI.btn('Open booking', { size: 'sm', icon: 'external-link', attrs: { 'data-tip': 'open', 'data-v': x.code } }) + '</div></div>';
    }
    function shopCard(w) {
      var c = carById(w.car);
      return '<div class="cl-tip"><div class="cl-tip-h"><b>Workshop · ' + esc(w.reason === 'Accident' ? 'Accident repair' : w.reason) + '</b><span class="faint">' + (c ? esc(c.plate) + ' · ' + esc(carName(c)) : '') + '</span></div>' +
        '<div class="cl-tip-s"><div>' + UI.fmt.dateTime(w.from) + '</div><div>' + (w.to ? UI.fmt.dateTime(w.to) : 'No return date yet') + '</div>' + (w.note ? '<div class="faint">' + esc(w.note) + '</div>' : '') + '</div>' +
        '<div class="cl-tip-s">' + (w.back ? '<div>The car is back from the workshop.</div>' : '<div><b>This car cannot be booked for these dates.</b></div>') + '</div>' +
        (ctx.can('maintenance.view') ? '<div class="cl-tip-a">' + UI.btn('Open in Maintenance', { size: 'sm', kind: 'o', icon: 'tool', attrs: { 'data-tip': 'health', 'data-v': w.car } }) + '</div>' : '') + '</div>';
    }
    /* Car order: each car has a place number to pick and a handle to drag; Save keeps it for everyone */
    function carOrderDialog() {
      var edit = clOrderCanEdit();
      var ids = clSortCars(d.cars.filter(function (c) { return c.fleet !== 'Sold' || clOrderIds().indexOf(c.id) >= 0; })).map(function (c) { return c.id; });
      var rows = function () {
        return '<ol class="cl-ol">' + ids.map(function (id, k) {
          var c = carById(id);
          return '<li class="cl-or" data-id="' + esc(id) + '">' + (edit ? '<span class="cl-grip" title="Drag to move">' + i('grip-vertical') + '</span>' : '') +
            carsThumb(c, 'cl-ph') + '<span class="cl-ci"><b>' + esc(c.plate) + '</b><span>' + esc(carName(c)) + (c.fleet && c.fleet !== 'Active' ? ' · ' + esc(c.fleet) : '') + '</span></span>' +
            (edit ? '<select class="cl-ono" aria-label="Place of ' + esc(c.plate) + '">' + ids.map(function (x, j) { return '<option value="' + j + '"' + (j === k ? ' selected' : '') + '>' + (j + 1) + '</option>'; }).join('') + '</select>' : '<b class="cl-onum">' + (k + 1) + '</b>') + '</li>';
        }).join('') + '</ol>';
      };
      var dl = UI.dialog({ title: 'Car order', text: edit ? 'Pick a number for a car, or drag it by the handle. The calendar shows the cars in this order for everyone.' : 'The calendar shows the cars in this order. Only the owner or a manager can change it.', width: 'md', body: rows(),
        buttons: edit ? [{ label: 'A to Z by plate', kind: 'g', close: false, onClick: function (dl2) { ids.sort(function (a, b) { return String(carById(a).plate).localeCompare(String(carById(b).plate)); }); dl2.body.innerHTML = rows(); return false; } },
          { label: 'Cancel', kind: 'g' },
          { label: 'Save order', icon: 'check', onClick: function () {
            return clOrderSave(ids.slice()).then(function () { UI.toast('Car order saved', { tone: 'success' }); draw(); return true; }, function (err) { UI.toast('Could not save the car order: ' + ((err && err.message) || err), { tone: 'warn' }); return false; });
          } }] : [{ label: 'Close', kind: 'g' }] });
      if (!edit) return;
      var bd = dl.body;
      bd.addEventListener('change', function (e) {
        var sl = e.target.closest('.cl-ono'); if (!sl) return;
        var id = sl.closest('.cl-or').getAttribute('data-id'); ids.splice(ids.indexOf(id), 1); ids.splice(+sl.value, 0, id); bd.innerHTML = rows();
        var row = bd.querySelector('[data-id="' + id + '"]'); if (row) { row.classList.add('hit'); row.scrollIntoView({ block: 'nearest' }); }
      });
      bd.addEventListener('pointerdown', function (e) {
        var g = e.target.closest('.cl-grip'); if (!g) return;
        e.preventDefault();
        var row = g.closest('.cl-or'), ol = row.parentNode, y0 = e.clientY;
        row.classList.add('drag'); var pid = e.pointerId, hold = function (ev) { ev.preventDefault(); };
        var move = function (ev) { if (ev.pointerId !== pid) return;
          row.style.transform = 'translateY(' + (ev.clientY - y0) + 'px)';
          var mid = row.getBoundingClientRect().top + row.offsetHeight / 2, others = [].slice.call(ol.children).filter(function (x) { return x !== row; });
          var at = others.findIndex(function (x) { var rc = x.getBoundingClientRect(); return rc.top + rc.height / 2 > mid; }); if (at < 0) at = others.length;
          var target = others[at] || null;
          if (row.nextElementSibling !== target) { var before = row.offsetTop; ol.insertBefore(row, target); y0 += row.offsetTop - before; row.style.transform = 'translateY(' + (ev.clientY - y0) + 'px)'; }
          var br = bd.getBoundingClientRect(); if (ev.clientY < br.top + 40) bd.scrollTop -= 10; else if (ev.clientY > br.bottom - 40) bd.scrollTop += 10;
        };
        var up = function (ev) { if (ev && ev.pointerId !== pid) return;
          window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('touchmove', hold, { passive: false });
          ids = [].slice.call(ol.children).map(function (x) { return x.getAttribute('data-id'); }); var sc = bd.scrollTop; bd.innerHTML = rows(); bd.scrollTop = sc;
        };
        /* listen on the window: moving the row in the list drops the pointer capture on phones, which stopped the drag after one step */
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('touchmove', hold, { passive: false });
      });
    }
    var tipPop = null;
    function tip(ev, el, html) {
      tipPop = UI.popover(pointAnchor(ev, el), html, { width: 300, align: 'start', cls: 'cl-pop' });
      UI.on(tipPop.el, 'click', '[data-tip]', function (e2, b) { var v = b.getAttribute('data-v'); tipPop.close(); if (b.getAttribute('data-tip') === 'open') ctx.api.openBooking(v); else ctx.api.carHealth(v); });
    }
    UI.on(body, 'click', '[data-bk]', function (ev, el) { var x = findBooking(el.getAttribute('data-bk')); if (x) tip(ev, el, bookingCard(x)); });
    UI.on(body, 'click', '[data-shop]', function (ev, el) { var w = byId(d.downtime, el.getAttribute('data-shop')); if (w) tip(ev, el, shopCard(w)); });
    /* an empty day (or hour) on a car's row starts a New Booking for that car, at 10:00 AM that day */
    /* Arnob 17 Dec: only a double click (or double tap) on an empty day starts a booking, like bookings open */
    var clTap = { k: null, t: 0 };
    UI.on(body, 'click', '.cl-track', function (ev, el) {
      if (ev.target.closest('.cl-ev') || !ctx.can('bookings.create')) return;
      var c = carById(el.getAttribute('data-row')); if (!c) return;
      if (c.fleet && c.fleet !== 'Active') { UI.toast(c.plate + ' is marked ' + c.fleet + ', so it cannot be booked.', { tone: 'warn' }); return; }
      var r = curRange(), rc = el.getBoundingClientRect(), fr = Math.max(0, Math.min(.9999, (ev.clientX - rc.left) / rc.width)), at = new Date(+r.from + fr * (r.to - r.from)), s;
      if (r.unit === 'hour') { s = new Date(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), 0); } else { s = clDay(at); s.setHours(10, 0, 0, 0); }
      /* never start a booking in the past: a past day says so; today starts at the next full hour */
      var now = NOW(), nextH = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0);
      if ((r.unit === 'hour' ? new Date(s.getTime() + 36e5) : new Date(clDay(s).getTime() + DAY)) <= now) { UI.toast((r.unit === 'hour' ? 'That time' : 'That day') + ' has passed, so a booking cannot start then. Use New Booking for a late entry.', { tone: 'warn' }); return; }
      var tapKey = c.id + '|' + s.getTime(), tNow = Date.now();
      if (!(clTap.k === tapKey && tNow - clTap.t < 500)) {
        clTap = { k: tapKey, t: tNow };
        try { if (!sessionStorage.getItem('fms.web.calTapHint')) { sessionStorage.setItem('fms.web.calTapHint', '1'); UI.toast('Double-click an empty day to start a booking.'); } } catch (x) {}
        return;
      }
      clTap = { k: null, t: 0 };
      if (s < nextH) s = nextH;
      var e = new Date(s.getTime() + DAY), bz = busy(c, s, e);
      if (!bz.free) { UI.toast(c.plate + ' is not free then: ' + (bz.kind === 'booking' ? 'booked on ' + bz.booking.code + ' until ' + UI.fmt.dt(bz.booking.end) : bz.reason) + '.', { tone: 'warn', ms: 5000 }); return; }
      ctx.api.newBooking({ car: c.id, start: s, end: e });
    });
    UI.on(root, 'input', '[data-key="clq"]', UI.debounce(function (ev, el) { st.q = el.value; ctx.setParams({ q: st.q || null }, true); draw(); }, 180));
    var openCar = function (el) { ctx.api.openCar(el.getAttribute('data-car')); };
    var dragged = 0;
    UI.on(body, 'click', '.cl-car', function (ev, el) { if (Date.now() - dragged < 400) return; openCar(el); });
    /* drag a car up or down by its name on the calendar to change the car order (saved for everyone; owner or manager) */
    body.addEventListener('pointerdown', function (e) {
      var cell = e.target.closest('.cl-car'); if (!cell || e.button > 0 || !clOrderCanEdit()) return; if (e.pointerType === 'mouse') e.preventDefault();
      var wrap = body.querySelector('.cl-wrap'), y0 = e.clientY, on = false, pid = e.pointerId, line = null, target = null, after = false;
      var cells = function () { return [].slice.call(body.querySelectorAll('.cl-car')); };
      var move = function (ev) {
        if (ev.pointerId !== pid) return;
        if (!on) { if (Math.abs(ev.clientY - y0) < 6) return; on = true; cell.classList.add('cl-dragging'); document.body.classList.add('cl-nosel'); line = document.createElement('div'); line.className = 'cl-dropline'; body.querySelector('.cl-grid').appendChild(line); }
        ev.preventDefault();
        var list = cells(); target = null;
        for (var k = 0; k < list.length; k++) { var rc = list[k].getBoundingClientRect(); if (ev.clientY < rc.top + rc.height / 2) { target = list[k]; after = false; break; } }
        if (!target) { target = list[list.length - 1]; after = true; }
        var gr = body.querySelector('.cl-grid').getBoundingClientRect(), tr = target.getBoundingClientRect();
        line.style.top = ((after ? tr.bottom : tr.top) - gr.top - 1) + 'px';
        var wr = wrap.getBoundingClientRect(); if (ev.clientY < wr.top + 70) wrap.scrollTop -= 12; else if (ev.clientY > wr.bottom - 40) wrap.scrollTop += 12;
      };
      var hold = function (ev) { if (on) ev.preventDefault(); };
      var up = function (ev) {
        if (ev.pointerId !== pid) return;
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('touchmove', hold, { passive: false });
        document.body.classList.remove('cl-nosel'); cell.classList.remove('cl-dragging'); if (line) line.remove();
        if (!on || ev.type === 'pointercancel' || !target) return;
        dragged = Date.now();
        var id = cell.getAttribute('data-car'), to = target.getAttribute('data-car'); if (id === to) return;
        var ids = clSortCars(d.cars).map(function (c) { return c.id; }); ids.splice(ids.indexOf(id), 1);
        var at = ids.indexOf(to); ids.splice(after ? at + 1 : at, 0, id);
        var w0 = body.querySelector('.cl-wrap'), keep = w0 ? { x: w0.scrollLeft, y: w0.scrollTop } : null;
        clOrderSave(ids).then(function () { draw(keep); UI.toast('Car order saved', { tone: 'success' }); }, function (err) { UI.toast('Could not save the car order: ' + ((err && err.message) || err), { tone: 'warn' }); });
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('touchmove', hold, { passive: false });
    });
    UI.on(body, 'keydown', '.cl-car', function (ev, el) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openCar(el); } });
    UI.on(root, 'click', '[data-view]', function (ev, el) { st.view = el.getAttribute('data-view'); if (st.view === 'timeline') { st.tlFrom = clAdd(st.date, -21); st.tlN = 84; } ctx.setParams({ view: st.view }); draw(); });
    UI.on(root, 'click', '[data-cl]', function (ev, el) {
      var a = el.getAttribute('data-cl'), r = clRange(st.view, st.date);
      if (a === 'order') { carOrderDialog(); return; }
      if (st.view === 'timeline' && (a === 'prev' || a === 'next')) {
        var w = body.querySelector('.cl-wrap'); if (w) { tlEdges(w, (a === 'prev' ? -7 : 7) * CL_TW); w = body.querySelector('.cl-wrap'); } if (w) { try { w.scrollBy({ left: (a === 'prev' ? -7 : 7) * CL_TW, behavior: 'smooth' }); } catch (e) { w.scrollLeft += (a === 'prev' ? -7 : 7) * CL_TW; } }
        return;
      }
      if (a === 'today') { st.date = clDay(NOW()); st.tlFrom = clAdd(st.date, -21); st.tlN = 84; }
      else if (a === 'prev' || a === 'next') {
        var dir = a === 'prev' ? -1 : 1;
        st.date = r.month ? new Date(st.date.getFullYear(), st.date.getMonth() + dir, 1) : clAdd(st.date, dir * r.step);
      } else if (a === 'new') { ctx.api.newBooking({}); return; }
      else if (a === 'avail') { ctx.go('availability', {}); return; }
      ctx.setParams({ date: UI.isoDate(st.date) }); draw();
    });
    if (!st.loaded) { st.loaded = true; body.innerHTML = '<div class="cl-load">' + i('loader-2') + ' Loading scheduler…</div>'; setTimeout(function () { if (root.isConnected) draw(); }, 120); } else draw();
  },
  search: [{ label: 'Calendar: this week', icon: 'calendar-week', run: function () { go('calendar', { view: 'week' }); } }, { label: 'Calendar: today by the hour', icon: 'clock', run: function () { go('calendar', { view: 'day' }); } }]
};
