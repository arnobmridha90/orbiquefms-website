/* ---------------- DATE AND TIME PICKER (shared by the phone app and the computer app) ----------------
   One picker for every date, time and month field: a calendar of months you scroll up and down, time wheels you
   spin (hours, minutes, AM / PM), quick chips, and a box where you can just type ("16/12 3pm", "tomorrow 10am", "fri").
   On a phone it is a sheet from the bottom (day and time on two tabs); on a computer a box in the middle with both side by side.

   DTPick.open({mode: 'date' | 'time' | 'datetime' | 'month', value: Date | null, min: Date, max: Date, step: minutes (5),
     title, clearable, tab: 'day' | 'time', onPick(Date | null), onCancel()})
   DTPick.parse(text, mode, {min, max}) -> Date | null   (what the type box understands)
   DTPick.fmtDate(d) 'Wed 16 Dec 2026', DTPick.fmtTime(d) '3:00 PM'
   No other file is needed: no globals of either app are used. */
var DTPick = (function () {
  var MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MOL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAYMS = 864e5, ITEM = 44;
  var cur = null; /* the open picker */

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function sod(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function sameDay(a, b) { return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function fmtDate(d) { return d ? WD[d.getDay()] + ' ' + d.getDate() + ' ' + MO[d.getMonth()] + ' ' + d.getFullYear() : ''; }
  function fmtTime(d) { if (!d) return ''; var h = d.getHours(); return (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function fmtMonth(d) { return d ? MOL[d.getMonth()] + ' ' + d.getFullYear() : ''; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var ICON = {
    x: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    cal: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/></svg>',
    clock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
    kb: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg>',
    l: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    r: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>'
  };

  /* ---------- typing ---------- */
  var MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  var DAYS = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
  function monthOf(w) { w = String(w || '').toLowerCase(); if (w.length < 3) return -1; var k = w.slice(0, 4) === 'sept' ? 'sept' : w.slice(0, 3); return MONTHS[k] != null && (MOL[MONTHS[k]].toLowerCase().indexOf(w) === 0 || w === 'sept') ? MONTHS[k] : -1; }
  function dayOf(w) { w = String(w || '').toLowerCase(); for (var k in DAYS) if (w.indexOf(k) === 0 && WD[DAYS[k]].toLowerCase().slice(0, 3) === w.slice(0, 3)) return DAYS[k]; return -1; }
  function real(y, m, d) { var x = new Date(y, m, d); return x.getFullYear() === y && x.getMonth() === m && x.getDate() === d ? x : null; }
  /* a day with no year: this year, or next year when that is long past (or the year before when it would be after max) */
  function guessYear(m, d, o) {
    var now = new Date(), y = now.getFullYear(), x = real(y, m, d) || real(y + 1, m, d); if (!x) return null;
    if (x < new Date(sod(now).getTime() - 90 * DAYMS)) x = real(y + 1, m, d) || x;
    if (o && o.max && x > o.max) x = real(x.getFullYear() - 1, m, d) || x;
    if (o && o.min && x < sod(o.min)) x = real(x.getFullYear() + 1, m, d) || x;
    return x;
  }
  function takeTime(s, mode) {
    var m, h, mi = 0, ap = '';
    /* 3pm, 3 pm, 3:30pm, 3.30 pm, 15:30, 10a, noon, midnight */
    if ((m = s.match(/\b(noon|midday)\b/))) return { h: 12, m: 0, rest: s.replace(m[0], ' ') };
    if ((m = s.match(/\bmidnight\b/))) return { h: 0, m: 0, rest: s.replace(m[0], ' ') };
    m = s.match(/(^|[^\d\/.-])(\d{1,2})[:h](\d{2})\s*(a\.?m?\.?|p\.?m?\.?)?(?=$|[^a-z])/) || s.match(/(^|[^\d\/-])(\d{1,2})(?:\.(\d{2}))?\s*(a\.?m?\.?|p\.?m?\.?)(?=$|[^a-z])/);
    if (!m && (mode === 'time')) m = s.match(/^()(\d{1,2})(\d{2})?\s*(a\.?m?\.?|p\.?m?\.?)?$/);
    if (!m && (mode === 'time')) m = s.match(/^()(\d{1,2})[.](\d{2})$/);
    if (!m) return null;
    h = +m[2]; mi = m[3] ? +m[3] : 0; ap = (m[4] || '').charAt(0);
    if (mode === 'time' && !m[3] && /^\d{3,4}$/.test(s.trim())) { var t = s.trim(); h = +t.slice(0, t.length - 2); mi = +t.slice(-2); }
    if (mi > 59 || h > 24 || (ap && (h < 1 || h > 12))) return null;
    if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0; if (h === 24) h = 0;
    return { h: h, m: mi, rest: s.replace(m[0], m[1] || ' ') };
  }
  function takeDate(s, o) {
    s = s.replace(/[,]+/g, ' ').replace(/\s+/g, ' ').trim(); if (!s) return null;
    var now = sod(new Date()), m, x;
    if (/^(today|tdy|now|td)$/.test(s)) return now;
    if (/^(tomorrow|tmr|tmrw|tomoro|tomorow|tml|esok)$/.test(s)) return new Date(now.getTime() + DAYMS);
    if (/^(yesterday|ytd|semalam)$/.test(s)) return new Date(now.getTime() - DAYMS);
    if ((m = s.match(/^(?:in\s+|\+)\s*(\d{1,3})\s*(d|day|days|w|wk|week|weeks|m|mo|month|months)?$/))) {
      var n = +m[1], u = (m[2] || 'd').charAt(0); x = new Date(now);
      if (u === 'w') x.setDate(x.getDate() + 7 * n); else if (u === 'm') x.setMonth(x.getMonth() + n); else x.setDate(x.getDate() + n);
      return x;
    }
    if ((m = s.match(/^(next |this )?([a-z]{3,9})$/)) && dayOf(m[2]) >= 0) {
      var wd = dayOf(m[2]), add = (wd - now.getDay() + 7) % 7; if (m[1] === 'next ' && add === 0) add = 7; if (m[1] === 'next ' && add > 0 && add < 7 && false) add += 7;
      return new Date(now.getTime() + add * DAYMS);
    }
    s = s.replace(/^(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\s+/, ''); /* "Wed 16 Dec" */
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) return real(+m[1], +m[2] - 1, +m[3]);
    if ((m = s.match(/^(\d{1,2})[-\/.\s](\d{1,2})(?:[-\/.\s](\d{2}|\d{4}))?$/))) {
      if (!m[3]) return guessYear(+m[2] - 1, +m[1], o);
      var y = +m[3]; if (y < 100) y += 2000; return real(y, +m[2] - 1, +m[1]);
    }
    if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?([a-z]{3,9})\.?(?:\s+(\d{2}|\d{4}))?$/)) && monthOf(m[2]) >= 0) {
      if (!m[3]) return guessYear(monthOf(m[2]), +m[1], o); var y2 = +m[3]; if (y2 < 100) y2 += 2000; return real(y2, monthOf(m[2]), +m[1]);
    }
    if ((m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{2}|\d{4}))?$/)) && monthOf(m[1]) >= 0) {
      if (!m[3]) return guessYear(monthOf(m[1]), +m[2], o); var y3 = +m[3]; if (y3 < 100) y3 += 2000; return real(y3, monthOf(m[1]), +m[2]);
    }
    if ((m = s.match(/^(\d{8})$/))) { var t = m[1]; return real(+t.slice(4), +t.slice(2, 4) - 1, +t.slice(0, 2)); } /* 16122026 */
    if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?$/))) { /* just a day of the month: this month, or next when it has passed */
      var dd = +m[1], c1 = real(now.getFullYear(), now.getMonth(), dd);
      if (c1 && c1 >= now) return c1; var nm = new Date(now.getFullYear(), now.getMonth() + 1, 1); return real(nm.getFullYear(), nm.getMonth(), dd);
    }
    return null;
  }
  function takeMonth(s) {
    var m, now = new Date();
    if ((m = s.match(/^([a-z]{3,9})\.?\s*(\d{2}|\d{4})?$/)) && monthOf(m[1]) >= 0) { var y = m[2] ? +m[2] : now.getFullYear(); if (y < 100) y += 2000; return new Date(y, monthOf(m[1]), 1); }
    if ((m = s.match(/^(\d{1,2})[-\/.\s](\d{2}|\d{4})$/))) { var y2 = +m[2]; if (y2 < 100) y2 += 2000; return +m[1] >= 1 && +m[1] <= 12 ? new Date(y2, +m[1] - 1, 1) : null; }
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})$/))) return +m[2] >= 1 && +m[2] <= 12 ? new Date(+m[1], +m[2] - 1, 1) : null;
    return null;
  }
  /* -> Date or null. ref: the value now (a typed time keeps its day, a typed day keeps its time) */
  function parse(text, mode, o) {
    o = o || {}; var s = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (!s) return null;
    var ref = o.ref || null;
    if (mode === 'month') return takeMonth(s);
    if (mode === 'time') { var t0 = takeTime(s, 'time'); if (!t0 || t0.rest.trim()) return null; var b = ref ? new Date(ref) : new Date(2026, 0, 1); b.setHours(t0.h, t0.m, 0, 0); return b; }
    var tm = mode === 'datetime' ? takeTime(s, 'datetime') : null, rest = tm ? tm.rest : s, d;
    rest = rest.replace(/\b(at|on)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!rest) { if (!tm) return null; d = ref ? sod(ref) : sod(new Date()); }
    else { d = takeDate(rest, o); if (!d) return null; }
    if (mode === 'datetime') {
      if (tm) d.setHours(tm.h, tm.m, 0, 0); else if (ref) d.setHours(ref.getHours(), ref.getMinutes(), 0, 0); else d.setHours(10, 0, 0, 0);
    }
    return d;
  }

  /* ---------- the picker ---------- */
  function isWide() { return window.matchMedia && window.matchMedia('(min-width: 760px) and (min-height: 560px)').matches; }
  function touchy() { return window.matchMedia && window.matchMedia('(pointer: coarse)').matches; }

  function open(o) {
    o = o || {};
    if (cur) close(false);
    var mode = o.mode || 'date', step = Math.max(1, Math.min(30, o.step || 5));
    var min = o.min ? new Date(o.min) : null, max = o.max ? new Date(o.max) : null;
    if (min && isNaN(min)) min = null; if (max && isNaN(max)) max = null;
    var val = o.value ? new Date(o.value) : null; if (val && isNaN(val)) val = null;
    var had = !!val;
    if (!val) { val = new Date(); if (mode === 'datetime' || mode === 'time') { val.setMinutes(Math.ceil(val.getMinutes() / step) * step, 0, 0); } else val = sod(val); }
    if (mode === 'date') val = sod(val);
    if (mode === 'month') val = new Date(val.getFullYear(), val.getMonth(), 1);
    var st = { mode: mode, val: val, had: had, min: min, max: max, step: step, tab: o.tab === 'time' && mode === 'datetime' ? 'time' : (mode === 'time' ? 'time' : 'day'), o: o, wide: isWide() };
    var title = o.title || (mode === 'time' ? 'Pick a time' : mode === 'month' ? 'Pick a month' : mode === 'datetime' ? 'Pick a day and time' : 'Pick a day');
    var ph = mode === 'time' ? 'Type a time: 3pm, 15:30, 930am' : mode === 'month' ? 'Type a month: Dec 2026, 12/26' : mode === 'datetime' ? 'Type it: 16/12 3pm, tomorrow 10am, fri 9am' : 'Type a day: 16/12, 16 Dec 2026, tomorrow';
    var scrim = document.createElement('div'); scrim.className = 'dtp-scrim';
    var el = document.createElement('div');
    el.className = 'dtp dtp-' + mode + (st.wide ? ' wide' : ' sheet') + (mode === 'datetime' && !st.wide ? ' tabs' : '');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
    var dayChips = mode === 'date' || mode === 'datetime' ? [['Today', 0], ['Tomorrow', 1], ['In 2 days', 2], ['Next week', 7]].concat(o.chips || []) : [];
    var timeChips = mode === 'time' || mode === 'datetime' ? [['Now', 'now'], ['9 AM', 540], ['10 AM', 600], ['12 PM', 720], ['3 PM', 900], ['6 PM', 1080], ['9 PM', 1260]] : [];
    el.innerHTML =
      '<div class="dtp-grab" aria-hidden="true"></div>' +
      '<div class="dtp-h"><b class="dtp-tt">' + esc(title) + '</b><button type="button" class="dtp-x" data-dtp="cancel" aria-label="Close">' + ICON.x + '</button></div>' +
      '<div class="dtp-sum">' +
        (mode === 'date' || mode === 'datetime' ? '<button type="button" class="dtp-pill" data-dtp-tab="day">' + ICON.cal + '<span data-dtp-show="day"></span></button>' : '') +
        (mode === 'time' || mode === 'datetime' ? '<button type="button" class="dtp-pill" data-dtp-tab="time">' + ICON.clock + '<span data-dtp-show="time"></span></button>' : '') +
        (mode === 'month' ? '<span class="dtp-pill on">' + ICON.cal + '<span data-dtp-show="month"></span></span>' : '') +
      '</div>' +
      '<label class="dtp-type">' + ICON.kb + '<input type="text" inputmode="text" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="' + esc(ph) + '" aria-label="Type it"></label>' +
      '<div class="dtp-msg" aria-live="polite"></div>' +
      '<div class="dtp-body">' +
        (mode === 'date' || mode === 'datetime' ? '<div class="dtp-day">' + (dayChips.length ? '<div class="dtp-chips">' + dayChips.map(function (c, k) { return '<button type="button" class="dtp-chip" data-dtp-dc="' + k + '">' + esc(c[0]) + '</button>'; }).join('') + '</div>' : '') +
          '<div class="dtp-wd">' + WD.map(function (w) { return '<span>' + w.charAt(0) + '</span>'; }).join('') + '</div><div class="dtp-months" tabindex="-1"></div></div>' : '') +
        (mode === 'time' || mode === 'datetime' ? '<div class="dtp-time"><div class="dtp-chips">' + timeChips.map(function (c, k) { return '<button type="button" class="dtp-chip" data-dtp-tc="' + k + '">' + esc(c[0]) + '</button>'; }).join('') + '</div>' +
          '<div class="dtp-wheels"><div class="dtp-band" aria-hidden="true"></div><div class="dtp-wheel" data-w="h" aria-label="Hour"></div><b class="dtp-colon">:</b><div class="dtp-wheel" data-w="m" aria-label="Minutes"></div><div class="dtp-wheel ap" data-w="a" aria-label="AM or PM"></div></div></div>' : '') +
        (mode === 'month' ? '<div class="dtp-mon"><div class="dtp-yr"><button type="button" class="dtp-ib" data-dtp-y="-1" aria-label="Year before">' + ICON.l + '</button><b data-dtp-year></b><button type="button" class="dtp-ib" data-dtp-y="1" aria-label="Next year">' + ICON.r + '</button></div><div class="dtp-mgrid"></div></div>' : '') +
      '</div>' +
      '<div class="dtp-f">' + (o.clearable ? '<button type="button" class="dtp-btn t" data-dtp="clear">Clear</button>' : '') + '<span class="dtp-sp"></span><button type="button" class="dtp-btn o" data-dtp="cancel">Cancel</button><button type="button" class="dtp-btn c" data-dtp="done">Done</button></div>';
    document.body.appendChild(scrim); document.body.appendChild(el);
    cur = { el: el, scrim: scrim, st: st, prevFocus: document.activeElement };
    requestAnimationFrame(function () { scrim.classList.add('in'); el.classList.add('in'); });

    var typeInp = el.querySelector('.dtp-type input'), msg = el.querySelector('.dtp-msg');
    var monthsEl = el.querySelector('.dtp-months'), range = null;

    /* ----- the summary pills ----- */
    function paintSum() {
      var d = st.val, s;
      if ((s = el.querySelector('[data-dtp-show="day"]'))) s.textContent = fmtDate(d);
      if ((s = el.querySelector('[data-dtp-show="time"]'))) s.textContent = fmtTime(d);
      if ((s = el.querySelector('[data-dtp-show="month"]'))) s.textContent = fmtMonth(d);
      [].forEach.call(el.querySelectorAll('[data-dtp-tab]'), function (b) { b.classList.toggle('on', mode !== 'datetime' || st.wide || b.getAttribute('data-dtp-tab') === st.tab); });
      el.classList.toggle('show-time', st.tab === 'time');
    }
    function outOfRange(d) {
      if (!d) return '';
      if (mode === 'month') { if (min && (d.getFullYear() * 12 + d.getMonth()) < (min.getFullYear() * 12 + min.getMonth())) return 'Too early: the first allowed month is ' + fmtMonth(min) + '.'; if (max && (d.getFullYear() * 12 + d.getMonth()) > (max.getFullYear() * 12 + max.getMonth())) return 'Too late: the last allowed month is ' + fmtMonth(max) + '.'; return ''; }
      if (mode === 'time') return '';
      if (mode === 'date') { if (min && d < sod(min)) return 'Too early: the first allowed day is ' + fmtDate(min) + '.'; if (max && d > sod(max)) return 'Too late: the last allowed day is ' + fmtDate(max) + '.'; return ''; }
      if (min && d < min) return 'Too early: the earliest is ' + fmtDate(min) + ', ' + fmtTime(min) + '.';
      if (max && d > max) return 'Too late: the latest is ' + fmtDate(max) + ', ' + fmtTime(max) + '.';
      return '';
    }
    function dayOff(d) { return (min && d < sod(min)) || (max && d > sod(max)); }

    /* ----- calendar: months in one long list, more added as you scroll ----- */
    function idx(d) { return d.getFullYear() * 12 + d.getMonth(); }
    function monthHtml(i) {
      var y = Math.floor(i / 12), m = i % 12, first = new Date(y, m, 1), lead = first.getDay(), n = new Date(y, m + 1, 0).getDate(), today = sod(new Date());
      var h = '<div class="dtp-month" data-i="' + i + '"><div class="dtp-mt">' + MOL[m] + ' <span>' + y + '</span></div><div class="dtp-grid">';
      for (var k = 0; k < lead; k++) h += '<span></span>';
      for (var dd = 1; dd <= n; dd++) {
        var x = new Date(y, m, dd), off = dayOff(x);
        h += '<button type="button" class="dtp-d' + (sameDay(x, today) ? ' today' : '') + (sameDay(x, st.val) ? ' on' : '') + (x.getDay() === 0 || x.getDay() === 6 ? ' we' : '') + '" data-d="' + y + '-' + (m + 1) + '-' + dd + '"' + (off ? ' disabled' : '') + ' aria-label="' + fmtDate(x) + '">' + dd + '</button>';
      }
      return h + '</div></div>';
    }
    var lo = 1900 * 12, hi = 2100 * 12;
    if (min) lo = Math.max(lo, idx(min)); if (max) hi = Math.min(hi, idx(max));
    function buildMonths() {
      if (!monthsEl) return;
      var c = idx(st.val); c = Math.max(lo, Math.min(hi, c));
      range = { a: Math.max(lo, c - 3), b: Math.min(hi, c + 9) };
      var h = ''; for (var i = range.a; i <= range.b; i++) h += monthHtml(i);
      monthsEl.innerHTML = h;
      jumpTo(c, false);
    }
    function jumpTo(i, smooth) {
      if (!monthsEl) return;
      if (i < range.a || i > range.b) { range.a = Math.max(lo, Math.min(range.a, i - 2)); range.b = Math.min(hi, Math.max(range.b, i + 3)); var h = ''; for (var k = range.a; k <= range.b; k++) h += monthHtml(k); monthsEl.innerHTML = h; }
      var m = monthsEl.querySelector('[data-i="' + i + '"]'); if (!m) return;
      var top = m.offsetTop - monthsEl.offsetTop;
      if (smooth && monthsEl.scrollTo) monthsEl.scrollTo({ top: top, behavior: 'smooth' }); else monthsEl.scrollTop = top;
    }
    function grow() {
      if (!monthsEl || !range) return;
      var t = monthsEl.scrollTop;
      if (t < 260 && range.a > lo) {
        var add = Math.min(6, range.a - lo), h = ''; for (var i = range.a - add; i < range.a; i++) h += monthHtml(i);
        var before = monthsEl.scrollHeight; monthsEl.insertAdjacentHTML('afterbegin', h); range.a -= add; monthsEl.scrollTop = t + (monthsEl.scrollHeight - before);
      }
      if (monthsEl.scrollHeight - t - monthsEl.clientHeight < 300 && range.b < hi) {
        var add2 = Math.min(6, hi - range.b), h2 = ''; for (var j = range.b + 1; j <= range.b + add2; j++) h2 += monthHtml(j);
        monthsEl.insertAdjacentHTML('beforeend', h2); range.b += add2;
      }
    }
    function markDay() {
      if (!monthsEl) return;
      [].forEach.call(monthsEl.querySelectorAll('.dtp-d.on'), function (b) { b.classList.remove('on'); });
      var b = monthsEl.querySelector('[data-d="' + st.val.getFullYear() + '-' + (st.val.getMonth() + 1) + '-' + st.val.getDate() + '"]'); if (b) b.classList.add('on');
    }
    if (monthsEl) {
      var gt = null; monthsEl.addEventListener('scroll', function () { if (!gt) gt = setTimeout(function () { gt = null; grow(); }, 40); }, { passive: true });
      monthsEl.addEventListener('click', function (ev) {
        var b = ev.target.closest('.dtp-d'); if (!b || b.disabled) return;
        var p = b.getAttribute('data-d').split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
        if (mode === 'datetime') d.setHours(st.val.getHours(), st.val.getMinutes(), 0, 0);
        setVal(d, 'day');
        if (mode === 'date' && !o.stay) { setTimeout(function () { done(); }, 160); return; }
        if (mode === 'datetime' && !st.wide) setTimeout(function () { st.tab = 'time'; paintSum(); syncWheels(true); }, 180);
      });
    }

    /* ----- time wheels ----- */
    var wheels = {};
    function wheelItems(w) {
      if (w === 'h') return [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (h) { return [h, String(h)]; });
      if (w === 'a') return [['AM', 'AM'], ['PM', 'PM']];
      var list = []; for (var mm = 0; mm < 60; mm += step) list.push(mm);
      var vm = st.val.getMinutes(); if (list.indexOf(vm) < 0) { list.push(vm); list.sort(function (a, b) { return a - b; }); }
      return list.map(function (mm) { return [mm, pad(mm)]; });
    }
    function fillWheel(w) {
      var box = wheels[w]; if (!box) return;
      var items = wheelItems(w);
      box._items = items;
      box.innerHTML = '<div class="dtp-pad"></div>' + items.map(function (it, k) { return '<button type="button" class="dtp-wi" data-k="' + k + '" tabindex="-1">' + it[1] + '</button>'; }).join('') + '<div class="dtp-pad"></div>';
    }
    function wheelPos(w) {
      var v = st.val, h = v.getHours();
      if (w === 'h') return [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].indexOf(h % 12 || 12);
      if (w === 'a') return h < 12 ? 0 : 1;
      var items = wheels.m._items, k = -1; items.forEach(function (it, j) { if (it[0] === v.getMinutes()) k = j; }); return k;
    }
    var syncing = 0;
    function syncWheels(force) {
      ['h', 'm', 'a'].forEach(function (w) {
        var box = wheels[w]; if (!box) return;
        if (w === 'm' && wheelPos('m') < 0) fillWheel('m');
        var k = wheelPos(w); if (k < 0) return;
        [].forEach.call(box.querySelectorAll('.dtp-wi'), function (b) { b.classList.toggle('on', +b.getAttribute('data-k') === k); });
        if (force || Math.round(box.scrollTop / ITEM) !== k) { syncing++; box.scrollTop = k * ITEM; setTimeout(function () { syncing--; }, 120); }
      });
    }
    function fromWheel(w, k) {
      var items = wheels[w]._items; if (!items[k]) return;
      var d = new Date(st.val), h = d.getHours(), pm = h >= 12;
      if (w === 'h') { var h12 = items[k][0] % 12; d.setHours(h12 + (pm ? 12 : 0)); }
      else if (w === 'm') d.setMinutes(items[k][0]);
      else { var wantPm = items[k][0] === 'PM'; if (wantPm !== pm) d.setHours(h + (wantPm ? 12 : -12)); }
      setVal(d, 'wheel');
    }
    [].forEach.call(el.querySelectorAll('.dtp-wheel'), function (box) {
      var w = box.getAttribute('data-w'); wheels[w] = box; fillWheel(w);
      var t = null;
      box.addEventListener('scroll', function () {
        if (syncing) return; clearTimeout(t);
        t = setTimeout(function () { var k = Math.max(0, Math.min(box._items.length - 1, Math.round(box.scrollTop / ITEM))); fromWheel(w, k); }, 110);
      }, { passive: true });
      box.addEventListener('click', function (ev) { var b = ev.target.closest('.dtp-wi'); if (!b) return; var k = +b.getAttribute('data-k'); fromWheel(w, k); syncWheels(true); if (box.scrollTo) { syncing++; box.scrollTo({ top: k * ITEM, behavior: 'smooth' }); setTimeout(function () { syncing--; }, 400); } });
      /* a mouse wheel moves one step at a time */
      box.addEventListener('wheel', function (ev) { if (Math.abs(ev.deltaY) < 1) return; ev.preventDefault(); var k = Math.max(0, Math.min(box._items.length - 1, wheelPos(w) + (ev.deltaY > 0 ? 1 : -1))); fromWheel(w, k); syncWheels(true); }, { passive: false });
    });

    /* ----- month grid ----- */
    var mgrid = el.querySelector('.dtp-mgrid'), yearShown = st.val.getFullYear();
    function paintMonths() {
      if (!mgrid) return;
      el.querySelector('[data-dtp-year]').textContent = yearShown;
      mgrid.innerHTML = MO.map(function (m, k) {
        var x = new Date(yearShown, k, 1), off = (min && idx(x) < idx(min)) || (max && idx(x) > idx(max));
        return '<button type="button" class="dtp-mo' + (yearShown === st.val.getFullYear() && k === st.val.getMonth() ? ' on' : '') + '" data-mo="' + k + '"' + (off ? ' disabled' : '') + '>' + m + '</button>';
      }).join('');
    }
    if (mgrid) {
      el.querySelector('.dtp-yr').addEventListener('click', function (ev) { var b = ev.target.closest('[data-dtp-y]'); if (b) { yearShown += +b.getAttribute('data-dtp-y'); paintMonths(); } });
      mgrid.addEventListener('click', function (ev) { var b = ev.target.closest('[data-mo]'); if (!b || b.disabled) return; setVal(new Date(yearShown, +b.getAttribute('data-mo'), 1), 'month'); setTimeout(done, 140); });
    }

    /* ----- one way in for every change ----- */
    function setVal(d, from) {
      if (!d || isNaN(d)) return;
      var prevMonth = idx(st.val);
      st.val = d; st.had = true;
      paintSum();
      if (from !== 'day') { if (monthsEl && (idx(d) !== prevMonth || from === 'type' || from === 'chip')) jumpTo(Math.max(lo, Math.min(hi, idx(d))), true); }
      markDay();
      if (from !== 'wheel') syncWheels(false); else syncWheels(false);
      if (mgrid) { yearShown = d.getFullYear(); paintMonths(); }
      var bad = outOfRange(d); msg.textContent = bad; msg.className = 'dtp-msg' + (bad ? ' bad' : '');
    }

    /* ----- typing ----- */
    typeInp.addEventListener('input', function () {
      var t = typeInp.value.trim();
      if (!t) { msg.textContent = ''; msg.className = 'dtp-msg'; return; }
      var d = parse(t, mode, { ref: st.val, min: min, max: max });
      if (!d) { msg.textContent = 'Not sure what that is yet. Try ' + (mode === 'time' ? '3pm or 15:30' : mode === 'month' ? 'Dec 2026' : mode === 'datetime' ? '16/12 3pm' : '16/12 or 16 Dec') + '.'; msg.className = 'dtp-msg hint'; return; }
      setVal(d, 'type');
      if (!outOfRange(d)) { msg.textContent = 'Got it: ' + (mode === 'time' ? fmtTime(d) : mode === 'month' ? fmtMonth(d) : mode === 'datetime' ? fmtDate(d) + ', ' + fmtTime(d) : fmtDate(d)) + '. Press Enter or Done.'; msg.className = 'dtp-msg ok'; }
    });
    typeInp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); done(); } });

    /* ----- buttons ----- */
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-dtp],[data-dtp-tab],[data-dtp-dc],[data-dtp-tc]'); if (!b) return;
      var a = b.getAttribute('data-dtp');
      if (a === 'cancel') { close(true); return; }
      if (a === 'done') { done(); return; }
      if (a === 'clear') { var cb = o.onPick; close(false); if (cb) cb(null); return; }
      if (b.hasAttribute('data-dtp-tab')) { var tb = b.getAttribute('data-dtp-tab'); if (mode === 'datetime' && !st.wide) { st.tab = tb; paintSum(); if (tb === 'time') syncWheels(true); else jumpTo(idx(st.val), false); } return; }
      if (b.hasAttribute('data-dtp-dc')) {
        var c = dayChips[+b.getAttribute('data-dtp-dc')], d = c[1] instanceof Date ? new Date(c[1]) : new Date(sod(new Date()).getTime() + c[1] * DAYMS);
        if (mode === 'datetime') d.setHours(st.val.getHours(), st.val.getMinutes(), 0, 0);
        setVal(d, 'chip');
        if (mode === 'date') setTimeout(done, 160); else if (!st.wide) setTimeout(function () { st.tab = 'time'; paintSum(); syncWheels(true); }, 180);
        return;
      }
      if (b.hasAttribute('data-dtp-tc')) {
        var tc = timeChips[+b.getAttribute('data-dtp-tc')], d2 = new Date(st.val);
        if (tc[1] === 'now') { var n = new Date(); if (mode === 'datetime') d2 = new Date(n); d2.setHours(n.getHours(), mode === 'datetime' ? Math.ceil(n.getMinutes() / step) * step : n.getMinutes(), 0, 0); }
        else d2.setHours(Math.floor(tc[1] / 60), tc[1] % 60, 0, 0);
        setVal(d2, 'chip'); syncWheels(true);
      }
    });
    scrim.addEventListener('click', function () { close(true); });
    el.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); close(true); } });
    /* swipe the sheet down by its handle to close it */
    var grab = el.querySelector('.dtp-grab'), y0 = null;
    [grab, el.querySelector('.dtp-h')].forEach(function (g) {
      g.addEventListener('touchstart', function (ev) { y0 = ev.touches[0].clientY; }, { passive: true });
      g.addEventListener('touchmove', function (ev) { if (y0 == null) return; var dy = ev.touches[0].clientY - y0; if (dy > 0 && !st.wide) el.style.transform = 'translateY(' + dy + 'px)'; }, { passive: true });
      g.addEventListener('touchend', function (ev) { if (y0 == null) return; var dy = (ev.changedTouches[0].clientY - y0); y0 = null; el.style.transform = ''; if (dy > 90 && !st.wide) close(true); });
    });

    function done() {
      var bad = outOfRange(st.val);
      if (bad) { msg.textContent = bad; msg.className = 'dtp-msg bad'; return; }
      var d = new Date(st.val), cb = o.onPick;
      if (mode === 'date') d = sod(d);
      close(false);
      if (cb) cb(d);
    }

    paintSum(); buildMonths(); syncWheels(true); paintMonths();
    if (!st.wide && mode === 'datetime') { /* the day tab first; the wheels get their place when the time tab opens */ }
    /* a computer: the cursor goes straight into the type box. A phone: no keyboard until they tap it */
    if (!touchy()) setTimeout(function () { try { typeInp.focus({ preventScroll: true }); } catch (e) { typeInp.focus(); } }, 60);
    else setTimeout(function () { try { el.querySelector('.dtp-x').focus({ preventScroll: true }); } catch (e) {} }, 60);
    /* the wheels need to be on screen to scroll: once more after the sheet slid in */
    setTimeout(function () { syncWheels(true); if (monthsEl) jumpTo(Math.max(lo, Math.min(hi, idx(st.val))), false); }, 30);
    return { close: function () { close(false); } };
  }

  function close(cancelled) {
    if (!cur) return;
    var c = cur; cur = null;
    c.el.classList.remove('in'); c.scrim.classList.remove('in');
    setTimeout(function () { c.el.remove(); c.scrim.remove(); }, 200);
    try { if (c.prevFocus && c.prevFocus.focus && document.contains(c.prevFocus)) c.prevFocus.focus({ preventScroll: true }); } catch (e) {}
    if (cancelled && c.st.o.onCancel) c.st.o.onCancel();
  }

  /* ---------- plain inputs: <input type="date|time|datetime-local|month"> open this picker instead of the phone's own ----------
     DTPick.bindInput(input, {title}) - the value stays in the input ('YYYY-MM-DD', 'HH:MM', 'YYYY-MM-DDTHH:MM', 'YYYY-MM'),
     and it fires 'input' and 'change' after a pick, so the code around it works as before. */
  function inputToDate(type, v) {
    if (!v) return null; var p;
    if (type === 'date') { p = v.split('-'); return p.length === 3 ? new Date(+p[0], +p[1] - 1, +p[2]) : null; }
    if (type === 'month') { p = v.split('-'); return p.length === 2 ? new Date(+p[0], +p[1] - 1, 1) : null; }
    if (type === 'time') { p = v.split(':'); var d = new Date(2026, 0, 1); d.setHours(+p[0] || 0, +p[1] || 0, 0, 0); return d; }
    if (type === 'datetime-local') { var q = v.split('T'), a = inputToDate('date', q[0]); if (a && q[1]) { var t = q[1].split(':'); a.setHours(+t[0] || 0, +t[1] || 0, 0, 0); } return a; }
    return null;
  }
  function dateToInput(type, d) {
    if (!d) return '';
    var ds = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), ts = pad(d.getHours()) + ':' + pad(d.getMinutes());
    return type === 'date' ? ds : type === 'month' ? ds.slice(0, 7) : type === 'time' ? ts : ds + 'T' + ts;
  }
  var MODE_OF = { date: 'date', time: 'time', 'datetime-local': 'datetime', month: 'month' };
  function openFor(inp, extra) {
    if (!inp || inp.disabled || inp.readOnly) return;
    var type = inp.type, mode = MODE_OF[type]; if (!mode) return;
    var lab = inp.getAttribute('aria-label') || '', f = inp.closest && inp.closest('.field,label'), sp = f && f.querySelector('span');
    if (!lab && sp && sp !== inp) lab = sp.textContent.trim();
    var step = +inp.getAttribute('step'); step = type === 'time' || type === 'datetime-local' ? (step && step >= 60 ? step / 60 : 5) : 5;
    open(Object.assign({
      mode: mode, value: inputToDate(type, inp.value), min: inputToDate(type, inp.getAttribute('min')), max: inputToDate(type, inp.getAttribute('max')), step: step,
      title: lab && lab.length < 40 ? lab : null, clearable: !inp.required && !!inp.value && !inp.hasAttribute('data-noclear'),
      onPick: function (d) {
        var v = dateToInput(type, d); if (v === inp.value) return;
        inp.value = v;
        inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, extra || {}));
  }

  return { open: open, close: function () { close(false); }, parse: parse, fmtDate: fmtDate, fmtTime: fmtTime, openFor: openFor, inputToDate: inputToDate, dateToInput: dateToInput, isOpen: function () { return !!cur; } };
})();
