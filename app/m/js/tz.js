/* Company time zone (Orbique FMS).
   Every date and time in the app is the COMPANY's wall clock, wherever the phone or computer is. A company in
   Malaysia (UTC+8) whose staff opens the app in India still picks, sees and prints 12:00 as 12:00 Malaysia time.

   How: this file loads before everything else and makes the browser's "local time" the company's time zone.
   Times are still stored as moments (2026-12-17T04:00:00.000Z), so nothing saved changes meaning; only how a
   moment is turned into a day and an hour (and back) follows the company. Everything built on Date (pickers,
   lists, calendar, schedules, tasks, reminders, invoices, agreements, reports) follows without its own code.

   fmsTz.set('Asia/Kuala_Lumpur') switches (the app redraws after); fmsTz.set(null) goes back to the device's zone.
   The zone is kept on the device (localStorage fms.tz) so the next start uses it before the data arrives. */
(function (w) {
  'use strict';
  var ND = w.Date;
  if (!ND || ND.__fmsTz) return;
  var NP = ND.prototype, NDTF = w.Intl && w.Intl.DateTimeFormat;
  var nat = {};
  ['getTime', 'setTime', 'getTimezoneOffset', 'toString', 'toDateString', 'toTimeString', 'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString',
    'getUTCFullYear', 'getUTCMonth', 'getUTCDate', 'getUTCDay', 'getUTCHours', 'getUTCMinutes', 'getUTCSeconds', 'getUTCMilliseconds'].forEach(function (k) { nat[k] = NP[k]; });
  var DEVICE = (function () { try { return new NDTF().resolvedOptions().timeZone || null; } catch (e) { return null; } })();
  var TZ = null, fmt = null, cache = {}, cacheN = 0;

  function valid(tz) { if (!tz || typeof tz !== 'string' || !NDTF) return false; try { new NDTF('en-US', { timeZone: tz }); return true; } catch (e) { return false; } }

  /* minutes east of UTC in the company zone at moment ms */
  function off(ms) {
    if (!TZ) return -nat.getTimezoneOffset.call(new ND(ms));
    var key = Math.floor(ms / 36e5); if (cache[key] != null) return cache[key];
    var p = {}, s = Math.floor(ms / 1000) * 1000;
    fmt.formatToParts(new ND(s)).forEach(function (x) { p[x.type] = x.value; });
    var y = +p.year; if (p.era === 'BC' || p.era === 'B') y = 1 - y;
    var t = new ND(0); t.setUTCFullYear(y, +p.month - 1, +p.day); t.setUTCHours(+p.hour % 24, +p.minute, +p.second, 0);
    var o = Math.round((nat.getTime.call(t) - s) / 6e4);
    if (++cacheN > 20000) { cache = {}; cacheN = 0; }
    cache[key] = o; return o;
  }
  /* a wall-clock time written as if it were UTC -> the real moment in the company zone */
  function fromWall(wms) {
    if (isNaN(wms)) return NaN;
    var o1 = off(wms), g = wms - o1 * 6e4, o2 = off(g);
    if (o2 !== o1) { var g2 = wms - o2 * 6e4; if (off(g2) === o2) return g2; }
    return g;
  }
  var scratch = new ND(0);
  function shifted(d) { var t = nat.getTime.call(d); if (isNaN(t)) return null; NP.setTime.call(scratch, t + off(t) * 6e4); return scratch; }

  /* getters: the company's day, month, hour... */
  [['getFullYear', 'getUTCFullYear'], ['getMonth', 'getUTCMonth'], ['getDate', 'getUTCDate'], ['getDay', 'getUTCDay'], ['getHours', 'getUTCHours'],
    ['getMinutes', 'getUTCMinutes'], ['getSeconds', 'getUTCSeconds'], ['getMilliseconds', 'getUTCMilliseconds']].forEach(function (g) {
    var u = nat[g[1]];
    NP[g[0]] = function () { var s = shifted(this); return s ? u.call(s) : NaN; };
  });
  NP.getYear = function () { var y = this.getFullYear(); return isNaN(y) ? NaN : y - 1900; };
  NP.getTimezoneOffset = function () { var t = nat.getTime.call(this); return isNaN(t) ? NaN : -off(t); };

  /* setters: change the company's wall clock, then find the moment */
  [['setFullYear', 'setUTCFullYear'], ['setMonth', 'setUTCMonth'], ['setDate', 'setUTCDate'], ['setHours', 'setUTCHours'],
    ['setMinutes', 'setUTCMinutes'], ['setSeconds', 'setUTCSeconds'], ['setMilliseconds', 'setUTCMilliseconds']].forEach(function (g) {
    var u = NP[g[1]];
    NP[g[0]] = function () {
      var t = nat.getTime.call(this);
      if (isNaN(t)) { if (g[0] !== 'setFullYear') return NaN; t = fromWall(0); }
      var s = new ND(t + off(t) * 6e4); u.apply(s, arguments);
      return NP.setTime.call(this, fromWall(nat.getTime.call(s)));
    };
  });
  NP.setYear = function (y) { y = +y; return this.setFullYear(y >= 0 && y <= 99 && y === Math.floor(y) ? 1900 + y : y); };

  /* text */
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  function gmt(o) { var a = Math.abs(o); return 'GMT' + (o < 0 ? '-' : '+') + p2(Math.floor(a / 60)) + p2(a % 60); }
  function dPart(s) { var y = nat.getUTCFullYear.call(s); return DAYS[nat.getUTCDay.call(s)] + ' ' + MONS[nat.getUTCMonth.call(s)] + ' ' + p2(nat.getUTCDate.call(s)) + ' ' + (y < 0 ? '-' + ('00000' + -y).slice(-6) : ('000' + y).slice(-4)); }
  function tPart(s, o) { return p2(nat.getUTCHours.call(s)) + ':' + p2(nat.getUTCMinutes.call(s)) + ':' + p2(nat.getUTCSeconds.call(s)) + ' ' + gmt(o); }
  NP.toString = function () { if (!TZ) return nat.toString.call(this); var t = nat.getTime.call(this); if (isNaN(t)) return 'Invalid Date'; var o = off(t), s = new ND(t + o * 6e4); return dPart(s) + ' ' + tPart(s, o); };
  NP.toDateString = function () { if (!TZ) return nat.toDateString.call(this); var t = nat.getTime.call(this); if (isNaN(t)) return 'Invalid Date'; return dPart(new ND(t + off(t) * 6e4)); };
  NP.toTimeString = function () { if (!TZ) return nat.toTimeString.call(this); var t = nat.getTime.call(this); if (isNaN(t)) return 'Invalid Date'; var o = off(t); return tPart(new ND(t + o * 6e4), o); };
  function withTz(o) { if (!TZ) return o; o = o == null ? {} : Object(o); if (o.timeZone) return o; var c = {}; for (var k in o) c[k] = o[k]; c.timeZone = TZ; return c; }
  NP.toLocaleString = function (l, o) { return nat.toLocaleString.call(this, l, withTz(o)); };
  NP.toLocaleDateString = function (l, o) { return nat.toLocaleDateString.call(this, l, withTz(o)); };
  NP.toLocaleTimeString = function (l, o) { return nat.toLocaleTimeString.call(this, l, withTz(o)); };
  if (NDTF) {
    var DTF = function (l, o) { return new NDTF(l, withTz(o)); };
    DTF.prototype = NDTF.prototype; DTF.supportedLocalesOf = NDTF.supportedLocalesOf;
    try { w.Intl.DateTimeFormat = DTF; } catch (e) { }
  }

  /* reading text: a time written without a zone ("2026-12-17T12:00", "Dec 17 2026 12:00") is company time;
     one with a zone (Z, +08:00, GMT) is that exact moment; a bare date "2026-12-17" stays midnight UTC as browsers do */
  var nativeParse = ND.parse;
  function parse(str) {
    var s = String(str).trim(), r = nativeParse(s);
    if (isNaN(r) || !TZ) return r;
    if (/^[+-]?\d{4,6}(-\d\d(-\d\d)?)?$/.test(s)) return r;
    if (/(Z|[+-]\d\d:?\d\d)(\s*\(.*\))?$/i.test(s) && /\d:\d\d/.test(s) || /\b(GMT|UTC|UT)\b/i.test(s)) return r;
    return fromWall(r - nat.getTimezoneOffset.call(new ND(r)) * 6e4);
  }

  /* new Date(...): numbers and wall-clock text are company time */
  function FD(a, b, c, d, e, f, g) {
    var n = arguments.length;
    if (!(this instanceof FD)) return new ND().toString();
    if (n === 0) return new ND();
    if (n === 1) return typeof a === 'string' ? new ND(parse(a)) : a instanceof ND ? new ND(nat.getTime.call(a)) : new ND(typeof a === 'object' && a !== null ? (function () { var v = a.valueOf(); return typeof v === 'string' ? parse(v) : v; })() : a);
    if (!TZ) return new ND(a, b, n > 2 ? c : 1, n > 3 ? d : 0, n > 4 ? e : 0, n > 5 ? f : 0, n > 6 ? g : 0);
    var y = +a; if (y === Math.floor(y) && y >= 0 && y <= 99) y += 1900;
    var wms = ND.UTC(y, +b, n > 2 ? +c : 1, n > 3 ? +d : 0, n > 4 ? +e : 0, n > 5 ? +f : 0, n > 6 ? +g : 0);
    if (Math.abs(wms) > 8.64e15) return new ND(NaN);
    return new ND(fromWall(wms));
  }
  FD.prototype = NP; FD.now = ND.now; FD.UTC = ND.UTC; FD.parse = function (s) { return parse(s); }; FD.__fmsTz = true;
  try { Object.defineProperty(NP, 'constructor', { value: FD, writable: true, configurable: true }); } catch (e) { }
  w.Date = FD;

  /* ---------- the zone, and helpers for pickers and documents ---------- */
  function set(tz) {
    tz = valid(tz) ? tz : null;
    if (tz === TZ) return false;
    TZ = tz; cache = {}; cacheN = 0;
    fmt = TZ ? new NDTF('en-US', { timeZone: TZ, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }) : null;
    try { if (TZ) w.localStorage.setItem('fms.tz', TZ); else w.localStorage.removeItem('fms.tz'); } catch (e) { }
    return true;
  }
  function offText(min) { var a = Math.abs(min), h = Math.floor(a / 60), m = a % 60; return 'UTC' + (min < 0 ? '−' : '+') + h + (m ? ':' + p2(m) : ''); }
  function offIn(tz, ms) {
    if (!valid(tz)) return 0;
    var keep = TZ, kf = fmt, kc = cache, kn = cacheN; TZ = tz; fmt = new NDTF('en-US', { timeZone: tz, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); cache = {};
    var o = off(ms == null ? ND.now() : ms); TZ = keep; fmt = kf; cache = kc; cacheN = kn; return o;
  }
  function city(tz) { return String(tz || '').split('/').pop().replace(/_/g, ' '); }
  function countries() { return (w.FMS_TZDATA || []).map(function (r) { return { code: r[0], name: r[1], zones: r[2] }; }); }
  /* browsers name some zones by an older name (Asia/Calcutta for Asia/Kolkata): compare the browser's own name for both */
  var canonCache = {};
  function canon(tz) { if (!tz) return ''; if (canonCache[tz] == null) { try { canonCache[tz] = new NDTF('en-US', { timeZone: tz }).resolvedOptions().timeZone || tz; } catch (e) { canonCache[tz] = tz; } } return canonCache[tz]; }
  function countryOf(tz) { var k = canon(tz), c = (w.FMS_TZDATA || []).filter(function (r) { return r[2].indexOf(tz) >= 0 || r[2].some(function (z) { return canon(z) === k; }); })[0]; return c ? c[0] : ''; }
  function zones(code) {
    var all = [];
    if (code) { var c = (w.FMS_TZDATA || []).filter(function (r) { return r[0] === code; })[0]; if (c) all = c[2].slice(); }
    if (!all.length) { try { all = w.Intl.supportedValuesOf('timeZone'); } catch (e) { all = []; (w.FMS_TZDATA || []).forEach(function (r) { all = all.concat(r[2]); }); } }
    var now = ND.now();
    return all.map(function (z) { var o = offIn(z, now); return { id: z, off: o, label: city(z) + ' (' + offText(o) + ')' }; }).sort(function (a, b) { return a.off - b.off || (a.label < b.label ? -1 : 1); });
  }
  function label(tz) { tz = tz || TZ || DEVICE; if (!tz) return ''; return city(tz) + ' (' + offText(offIn(tz)) + ')'; }
  function wall(v) { var d = v instanceof ND ? v : new ND(v == null ? ND.now() : typeof v === 'string' ? parse(v) : v), t = nat.getTime.call(d); if (isNaN(t)) return null; var o = off(t), s = new ND(t + o * 6e4); return { y: nat.getUTCFullYear.call(s), mo: nat.getUTCMonth.call(s), d: nat.getUTCDate.call(s), h: nat.getUTCHours.call(s), mi: nat.getUTCMinutes.call(s), s: nat.getUTCSeconds.call(s), off: o }; }
  /* "2026-12-17T12:00:00+08:00": the company's wall clock with its zone (for saved stamps and documents) */
  function iso(v) { var p = wall(v); if (!p) return null; var a = Math.abs(p.off); return ('000' + p.y).slice(-4) + '-' + p2(p.mo + 1) + '-' + p2(p.d) + 'T' + p2(p.h) + ':' + p2(p.mi) + ':' + p2(p.s) + (p.off < 0 ? '-' : '+') + p2(Math.floor(a / 60)) + ':' + p2(a % 60); }

  w.fmsTz = {
    set: set, get: function () { return TZ; }, device: function () { return DEVICE; }, current: function () { return TZ || DEVICE; },
    valid: valid, label: label, offText: offText, offsetIn: offIn, zones: zones, countries: countries, countryOf: countryOf,
    countryName: function (code) { var c = (w.FMS_TZDATA || []).filter(function (r) { return r[0] === code; })[0]; return c ? c[1] : code || ''; },
    wall: wall, iso: iso, parse: parse,
    /* <option>s for the Location and Time zone pickers (Settings and company setup, phone and computer) */
    countryOptions: function (sel) { return '<option value="">Choose a country</option>' + countries().map(function (c) { return '<option value="' + c.code + '"' + (c.code === sel ? ' selected' : '') + '>' + c.name.replace(/&/g, '&amp;') + '</option>'; }).join(''); },
    zoneOptions: function (code, sel) { var z = zones(code); if (sel) { var hit = z.filter(function (x) { return canon(x.id) === canon(sel); })[0]; if (hit) sel = hit.id; else if (valid(sel)) z.unshift({ id: sel, label: label(sel) }); } return (z.length > 1 && !sel ? '<option value="">Choose a time zone</option>' : '') + z.map(function (x) { return '<option value="' + x.id + '"' + (x.id === sel ? ' selected' : '') + '>' + x.label + '</option>'; }).join(''); },
    /* a company that never chose: the device's zone and its country are suggested */
    suggest: function () { var tz = DEVICE || 'Asia/Kuala_Lumpur', cc = countryOf(tz), m = cc ? zones(cc).filter(function (x) { return canon(x.id) === canon(tz); })[0] : null; return { tz: m ? m.id : tz, country: cc }; }
  };
  try { set(w.localStorage.getItem('fms.tz')); } catch (e) { }
})(window);
